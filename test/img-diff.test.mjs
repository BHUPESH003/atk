import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, copyFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { call } from '../src/registry.mjs';
import { parseSsim, parsePsnr } from '../src/tools/img-diff.mjs';
import { has, ff } from './media-fixtures.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'atk-diff-'));
const P = (n) => path.join(dir, n);

test('parse ffmpeg ssim/psnr stderr (canned, incl. inf and noise lines)', () => {
  const s = '[Parsed_ssim_0 @ 0x55d] SSIM Y:0.912345 (10.57) U:0.950000 (13.01) V:0.960000 (13.98) All:0.925000 (11.25)\nframe=1 fps=0';
  assert.deepEqual(parseSsim(s), { y: 0.912345, u: 0.95, v: 0.96, all: 0.925 });
  assert.deepEqual(parsePsnr('[Parsed_psnr_0 @ 0x1] PSNR y:38.5 u:40.1 v:41.2 average:39.0 min:39.0 max:39.0'), { y: 38.5, u: 40.1, v: 41.2, average: 39 });
  assert.equal(parsePsnr('PSNR y:inf u:inf v:inf average:inf min:inf max:inf').average, Infinity);
  assert.equal(parseSsim('garbage'), null); assert.equal(parsePsnr(''), null);
});

test('real ffmpeg: identical, different, scaled, diff image', { skip: !has('ffmpeg') && 'ffmpeg missing' }, async () => {
  ff(['-f', 'lavfi', '-i', 'testsrc=size=160x120:duration=1:rate=1', '-frames:v', '1', P('a.png')]);
  copyFileSync(P('a.png'), P('a2.png'));
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=160x120:duration=1:rate=1', '-frames:v', '1', P('b.png')]);
  ff(['-i', P('a.png'), '-vf', 'scale=80:60', P('half.png')]);
  let r = await call('img.diff', { a: P('a.png'), b: P('a2.png') });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.identical, true); assert.equal(r.data.similar, true); assert.equal(r.data.ssim.all, 1); assert.equal(r.data.psnr.infinite, true); assert.equal(r.data.psnr.average, null);
  r = await call('img.diff', { a: P('a.png'), b: P('b.png'), diff_image: P('d.png') });
  assert.equal(r.data.identical, false); assert.equal(r.data.similar, false); assert.ok(r.data.ssim.all < 0.98); assert.ok(r.data.psnr.average > 0);
  assert.equal(existsSync(P('d.png')), true); assert.equal(r.data.diff_image, P('d.png'));
  r = await call('img.diff', { a: P('a.png'), b: P('half.png'), threshold: 0.5 });
  assert.equal(r.ok, true); assert.ok(r.warnings.some((w) => /dimensions differ/.test(w))); assert.deepEqual([r.data.b.width, r.data.b.height], [80, 60]);
  assert.equal(r.data.similar, true);
  assert.equal((await call('img.diff', { a: P('a.png'), b: P('b.png'), diff_image: P('d.png') })).error.code, 'bad_input'); // no overwrite
});

test('bad input and missing dependency', { skip: !has('ffmpeg') && 'ffmpeg missing' }, async () => {
  assert.equal((await call('img.diff', { a: '/no/such', b: '/no/such' })).error.code, 'not_found');
  ff(['-f', 'lavfi', '-i', 'testsrc=size=32x32:duration=1:rate=1', '-frames:v', '1', P('c.png')]);
  assert.equal((await call('img.diff', { a: P('c.png'), b: P('c.png'), threshold: 2 })).error.code, 'bad_input');
  assert.equal((await call('img.diff', { a: P('c.png'), b: P('c.png'), diff_image: P('x.gif') })).error.code, 'bad_input');
  const old = process.env.PATH; process.env.PATH = '/nonexistent';
  try { assert.equal((await call('img.diff', { a: P('c.png'), b: P('c.png') })).error.code, 'missing_dependency'); } finally { process.env.PATH = old; }
});
