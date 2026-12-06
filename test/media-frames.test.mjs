import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { call } from '../src/registry.mjs';
import { has, ff } from './media-fixtures.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'atk-frames-'));
const P = (n) => path.join(dir, n);
const ok = has('ffmpeg') && has('ffprobe');
const skip = !ok && 'ffmpeg/ffprobe missing';

test('frames at given times, scaled and verified', { skip }, async () => {
  ff(['-f', 'lavfi', '-i', 'testsrc=size=1920x1080:rate=10:duration=6', '-pix_fmt', 'yuv420p', P('v.mp4')]);
  const r = await call('media.frames', { path: P('v.mp4'), output_dir: P('out'), at: '0,2.5,5', max_side: 640 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.count, 3);
  for (const f of r.data.frames) { assert.deepEqual([f.width, f.height], [640, 360]); assert.ok(f.bytes > 0); }
  assert.deepEqual(r.data.frames.map((f) => f.time), [0, 2.5, 5]);
  // different times give different pictures (testsrc draws a running counter)
  assert.notEqual(r.data.frames[0].bytes + ':' + r.data.frames[1].bytes, r.data.frames[1].bytes + ':' + r.data.frames[2].bytes);
  assert.equal(readdirSync(P('out')).length, 3);
});

test('every + max_frames truncation, png, past-end time skipped, audio-only refused', { skip }, async () => {
  let r = await call('media.frames', { path: P('v.mp4'), output_dir: P('out2'), every: 1, max_frames: 4, format: 'png', max_side: 200 });
  assert.equal(r.data.count, 4); assert.equal(r.truncated, true); assert.match(r.data.frames[0].file, /\.png$/); assert.equal(r.data.frames[0].width, 200);
  r = await call('media.frames', { path: P('v.mp4'), output_dir: P('out3'), at: '1,99', max_side: 100 });
  assert.equal(r.data.count, 1); assert.equal(r.data.skipped.length, 1); assert.match(r.data.skipped[0].reason, /past the end/); assert.ok(r.warnings.length);
  ff(['-f', 'lavfi', '-i', 'sine=duration=1', P('a.wav')]);
  assert.equal((await call('media.frames', { path: P('a.wav'), output_dir: P('out4'), at: '0' })).error.code, 'bad_input');
  r = await call('media.frames', { path: P('v.mp4'), output_dir: P('out5'), every: 0.1, max_frames: 500, max_side: 64 });
  assert.equal(r.data.count, 60); assert.equal(r.truncated, true); // hard cap
});

test('bad input: non-empty dir, args, missing file, non-media; overwrite allowed', { skip }, async () => {
  mkdirSync(P('full')); writeFileSync(P('full/x'), '1');
  assert.equal((await call('media.frames', { path: P('v.mp4'), output_dir: P('full'), at: '0' })).error.code, 'bad_input');
  assert.equal((await call('media.frames', { path: P('v.mp4'), output_dir: P('full'), at: '0', overwrite: true, max_side: 64 })).ok, true);
  assert.equal((await call('media.frames', { path: P('v.mp4'), output_dir: P('o6') })).error.code, 'bad_input');
  assert.equal((await call('media.frames', { path: P('v.mp4'), output_dir: P('o6'), at: '1', every: 1 })).error.code, 'bad_input');
  assert.equal((await call('media.frames', { path: P('v.mp4'), output_dir: P('o6'), at: '-1' })).error.code, 'bad_input');
  assert.equal((await call('media.frames', { path: P('v.mp4'), at: '1' })).error.code, 'bad_input');
  assert.equal((await call('media.frames', { path: '/no/such', output_dir: P('o7'), at: '1' })).error.code, 'not_found');
  writeFileSync(P('t.txt'), 'text file');
  assert.equal((await call('media.frames', { path: P('t.txt'), output_dir: P('o8'), at: '1' })).error.code, 'unsupported');
});

test('missing dependency', async () => {
  const old = process.env.PATH; process.env.PATH = '/nonexistent';
  try { assert.equal((await call('media.frames', { path: import.meta.filename, output_dir: P('o9'), at: '1' })).error.code, 'missing_dependency'); } finally { process.env.PATH = old; }
});
