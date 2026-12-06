import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { call } from '../src/registry.mjs';
import { engines } from '../src/tools/img-fit.mjs';
import { has, ff, makeJpeg } from './media-fixtures.mjs';
import { parseExif } from '../src/lib/media-img.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'atk-fit-'));
const P = (n) => path.join(dir, n);
const ffOk = has('ffmpeg');

test('engine command builders (canned): vips/magick/ffmpeg args, no shell, no overwrite', () => {
  const [vb, va] = engines.vips('/i.jpg', '/o.jpg', { fmt: 'jpeg', q: 80, max: 1568, keep: false });
  assert.equal(vb, 'vips'); assert.deepEqual(va, ['thumbnail', '/i.jpg', '/o.jpg[Q=80,strip]', '1568', '--height', '1568', '--size', 'down']);
  const [mb, ma] = engines.magick('/i.png', '/o.jpg', { fmt: 'jpeg', q: 80, max: 1000, keep: false });
  assert.equal(mb, 'magick'); assert.deepEqual(ma, ['/i.png', '-auto-orient', '-resize', '1000x1000>', '-strip', '-quality', '80', 'jpeg:/o.jpg']);
  const [fb, fa] = engines.ffmpeg('/i.png', '/o.png', { fmt: 'png', q: 80, max: 500, keep: false });
  assert.equal(fb, 'ffmpeg'); assert.ok(fa.includes('-n') && fa.includes('-map_metadata') && fa.some((a) => a.startsWith("scale='min(iw,500)'")));
});

test('bad input: missing output, existing output, output == input, bad params, non-image, missing file', { skip: !ffOk && 'ffmpeg missing' }, async () => {
  const src = P('s.jpg'); makeJpeg(src);
  assert.equal((await call('img.fit', { path: src })).error.code, 'bad_input');
  assert.equal((await call('img.fit', { path: src, output: src })).error.code, 'bad_input');
  writeFileSync(P('exists.jpg'), 'x');
  assert.equal((await call('img.fit', { path: src, output: P('exists.jpg') })).error.code, 'bad_input');
  assert.equal((await call('img.fit', { path: src, output: P('o.jpg'), format: 'tiff' })).error.code, 'bad_input');
  assert.equal((await call('img.fit', { path: src, output: P('o.jpg'), quality: 0 })).error.code, 'bad_input');
  writeFileSync(P('x.txt'), 'hello there text');
  assert.equal((await call('img.fit', { path: P('x.txt'), output: P('o2.jpg') })).error.code, 'unsupported');
  assert.equal((await call('img.fit', { path: '/no/such', output: P('o3.jpg') })).error.code, 'not_found');
  assert.equal(existsSync(P('s.jpg')), true);
});

test('missing dependency when none of vips/magick/ffmpeg are on PATH', { skip: !ffOk && 'ffmpeg missing' }, async () => {
  const src = P('m.jpg'); makeJpeg(src);
  const old = process.env.PATH; process.env.PATH = '/nonexistent';
  try { assert.equal((await call('img.fit', { path: src, output: P('mo.jpg') })).error.code, 'missing_dependency'); } finally { process.env.PATH = old; }
});

test('ffmpeg engine: 4000x3000 -> 1568 px, verified, GPS stripped, measured numbers', { skip: !ffOk && 'ffmpeg missing' }, async () => {
  const src = P('big.jpg'); makeJpeg(src, { size: '4000x3000', exif: { orientation: 1 } });
  assert.equal(parseExif(readFileSync(src)).gps !== undefined, true); // fixture really has GPS
  const r = await call('img.fit', { path: src, output: P('big_fit.jpg') });
  assert.equal(r.ok, true, JSON.stringify(r));
  const d = r.data;
  console.log('MEASURED img.fit', JSON.stringify({ engine: d.engine, before: d.before, after: d.after }));
  assert.deepEqual([d.after.width, d.after.height], [1568, 1176]);
  assert.ok(d.after.bytes < d.before.bytes && d.after.bytes <= 4_500_000);
  assert.ok(d.after.est_tokens < d.before.est_tokens);
  assert.equal(d.metadata_stripped, true);
  assert.equal(parseExif(readFileSync(P('big_fit.jpg'))).has_exif, false);
  assert.equal(statSync(P('big_fit.jpg')).size, d.after.bytes);
});

test('never upscales; max_bytes triggers quality ladder; png auto falls back to jpeg; explicit png warns', { skip: !ffOk && 'ffmpeg missing' }, async () => {
  const src = P('small.png'); ff(['-f', 'lavfi', '-i', 'testsrc=size=800x600:duration=1:rate=1', '-frames:v', '1', src]);
  let r = await call('img.fit', { path: src, output: P('small_o.png'), max_side: 1568 });
  assert.deepEqual([r.data.after.width, r.data.after.height, r.data.format], [800, 600, 'png']);
  r = await call('img.fit', { path: src, output: P('tiny.png'), max_bytes: 8_000 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.format, 'jpeg'); assert.ok(r.data.attempts_used >= 2);
  assert.ok(r.data.after.bytes <= 8_000 || r.warnings.some((w) => /still over/.test(w)));
  r = await call('img.fit', { path: src, output: P('tiny2.png'), max_bytes: 1000, format: 'png' });
  assert.equal(r.ok, true); assert.ok(r.warnings.some((w) => /still over/.test(w)));
  r = await call('img.fit', { path: src, output: P('w.webp'), format: 'webp', max_side: 400 });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual([r.data.after.format, r.data.after.width], ['webp', 400]);
});

test('EXIF orientation 6 with ffmpeg engine: reported honestly (rotated, or warning)', { skip: !ffOk && 'ffmpeg missing' }, async () => {
  const src = P('rot.jpg'); makeJpeg(src, { size: '400x200', exif: { orientation: 6, gps: false } });
  const r = await call('img.fit', { path: src, output: P('rot_o.jpg'), max_side: 100 });
  assert.equal(r.ok, true, JSON.stringify(r));
  const rotated = r.data.after.height > r.data.after.width;
  console.log('ORIENTATION ffmpeg rotated:', rotated, JSON.stringify(r.warnings));
  assert.equal(rotated, !r.warnings.some((w) => /not rotated/.test(w)));
});
