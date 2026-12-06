import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { call } from '../src/registry.mjs';
import { has, ff, makeJpeg } from './media-fixtures.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'atk-info-'));
const w = (n, b) => { const f = path.join(dir, n); writeFileSync(f, b); return f; };
const crc = (b) => zlib.crc32(b) >>> 0;
const chunk = (type, data) => { const h = Buffer.alloc(4); h.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([h, td, c]); };
const ihdr = (wd, ht, depth, ct, il) => { const b = Buffer.alloc(13); b.writeUInt32BE(wd, 0); b.writeUInt32BE(ht, 4); b[8] = depth; b[9] = ct; b[12] = il; return chunk('IHDR', b); };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('PNG header: dims, depth, colour type, interlace, alpha (hand-built bytes)', async () => {
  let r = await call('img.info', { path: w('a.png', Buffer.concat([PNG, ihdr(300, 200, 16, 6, 1)])) });
  assert.equal(r.ok, true);
  assert.deepEqual([r.data.format, r.data.width, r.data.height, r.data.bit_depth, r.data.color_type, r.data.interlaced, r.data.has_alpha], ['png', 300, 200, 16, 'rgba', true, true]);
  assert.equal(r.data.fits_claude_limits, true); assert.equal(r.data.est_tokens, Math.ceil(300 * 200 / 750)); assert.equal(r.data.recommend, 'ok as is');
  r = await call('img.info', { path: w('p.png', Buffer.concat([PNG, ihdr(10, 10, 8, 3, 0), chunk('tRNS', Buffer.from([0])), chunk('IDAT', Buffer.alloc(1))])) });
  assert.equal(r.data.has_alpha, true);
  r = await call('img.info', { path: w('rgb.png', Buffer.concat([PNG, ihdr(3000, 10, 8, 2, 0)])) });
  assert.equal(r.data.has_alpha, false); assert.equal(r.data.fits_claude_limits, false); assert.match(r.data.recommend, /img\.fit/);
});

test('GIF, WebP (VP8X/VP8L/VP8), BMP headers', async () => {
  const gif = Buffer.alloc(13); gif.write('GIF89a'); gif.writeUInt16LE(40, 6); gif.writeUInt16LE(30, 8);
  assert.deepEqual([(await call('img.info', { path: w('a.gif', gif) })).data].map((d) => [d.format, d.width, d.height])[0], ['gif', 40, 30]);
  const x = Buffer.alloc(30); x.write('RIFF'); x.write('WEBP', 8); x.write('VP8X', 12); x[20] = 0x12; x.writeUIntLE(499, 24, 3); x.writeUIntLE(299, 27, 3);
  let d = (await call('img.info', { path: w('x.webp', x) })).data;
  assert.deepEqual([d.width, d.height, d.has_alpha, d.animated], [500, 300, true, true]);
  const l = Buffer.alloc(30); l.write('RIFF'); l.write('WEBP', 8); l.write('VP8L', 12); l[20] = 0x2f; l.writeUInt32LE(99 | (49 << 14) | (1 << 28), 21);
  d = (await call('img.info', { path: w('l.webp', l) })).data; assert.deepEqual([d.width, d.height, d.has_alpha], [100, 50, true]);
  const v = Buffer.alloc(30); v.write('RIFF'); v.write('WEBP', 8); v.write('VP8 ', 12); v[23] = 0x9d; v[24] = 1; v[25] = 0x2a; v.writeUInt16LE(640, 26); v.writeUInt16LE(480, 28);
  d = (await call('img.info', { path: w('v.webp', v) })).data; assert.deepEqual([d.width, d.height], [640, 480]);
  const bmp = Buffer.alloc(54); bmp.write('BM'); bmp.writeUInt32LE(40, 14); bmp.writeInt32LE(20, 18); bmp.writeInt32LE(-10, 22);
  d = (await call('img.info', { path: w('a.bmp', bmp) })).data; assert.deepEqual([d.format, d.width, d.height], ['bmp', 20, 10]);
});

test('bad input: truncated, corrupt, non-image, missing, empty, directory', async () => {
  assert.equal((await call('img.info', { path: w('t.png', Buffer.concat([PNG, Buffer.from('xx')])) })).error.code, 'bad_input');
  assert.equal((await call('img.info', { path: w('t.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00])) })).error.code, 'bad_input');
  assert.equal((await call('img.info', { path: w('c.jpg', Buffer.from([0xff, 0xd8, 0x00, 0x00, 0x00, 0x00])) })).error.code, 'bad_input');
  assert.equal((await call('img.info', { path: w('n.txt', Buffer.from('just some text here')) })).error.code, 'unsupported');
  assert.equal((await call('img.info', { path: w('e.png', Buffer.alloc(0)) })).error.code, 'bad_input');
  assert.equal((await call('img.info', { path: dir })).error.code, 'bad_input');
  assert.equal((await call('img.info', { path: '/no/such' })).error.code, 'not_found');
});

test('real JPEG (ffmpeg) incl. EXIF orientation swaps oriented dims', { skip: !has('ffmpeg') && 'ffmpeg missing' }, async () => {
  const f = path.join(dir, 'r.jpg'); makeJpeg(f, { size: '200x100', exif: { orientation: 6 } });
  const r = await call('img.info', { path: f });
  assert.deepEqual([r.data.format, r.data.width, r.data.height, r.data.orientation, r.data.oriented_width, r.data.oriented_height, r.data.has_exif, r.data.has_jfif, r.data.progressive, r.data.components], ['jpeg', 200, 100, 6, 100, 200, true, true, false, 3]);
  const big = path.join(dir, 'big.jpg'); ff(['-f', 'lavfi', '-i', 'testsrc=size=2400x1200:duration=1:rate=1', '-frames:v', '1', big]);
  const b = await call('img.info', { path: big });
  assert.equal(b.data.fits_claude_limits, false);
});
