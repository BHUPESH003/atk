import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { call } from '../src/registry.mjs';
import { parseTime } from '../src/tools/media-trim.mjs';
import { verifyTrim } from '../src/lib/media-ffprobe.mjs';
import { has, ff } from './media-fixtures.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'atk-trim-'));
const P = (n) => path.join(dir, n);
const skip = !(has('ffmpeg') && has('ffprobe')) && 'ffmpeg/ffprobe missing';

test('parseTime is strict (canned)', () => {
  assert.equal(parseTime('12.5'), 12.5); assert.equal(parseTime('01:02:03.5'), 3723.5); assert.equal(parseTime('2:30'), 150); assert.equal(parseTime(7), 7);
  for (const bad of ['', '-1', '1e3', '1:99', 'abc', '1::2', '12s', '$(x)', ' 1', null, NaN, -2]) assert.equal(parseTime(bad), null, String(bad));
});

test('verifyTrim catches wrong duration and missing streams (canned)', () => {
  const i = { has_video: true, has_audio: true };
  assert.equal(verifyTrim(i, { duration: 5.1, has_video: true, has_audio: true }, 5, 0.25).ok, true);
  const bad = verifyTrim(i, { duration: 8, has_video: true, has_audio: false }, 5, 0.25);
  assert.equal(bad.ok, false); assert.equal(bad.problems.length, 2); assert.equal(bad.measured, 8);
  assert.equal(verifyTrim(i, { duration: null, has_video: true, has_audio: true }, 5, 1).ok, false);
});

test('reencode video+audio: verified duration and streams', { skip }, async () => {
  ff(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25:duration=10', '-f', 'lavfi', '-i', 'sine=duration=10', '-pix_fmt', 'yuv420p', '-g', '25', P('va.mp4')]);
  const r = await call('media.trim', { path: P('va.mp4'), output: P('cut.mp4'), start: '2', end: '00:00:06.5' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.verified, true); assert.equal(r.data.has_video, true); assert.equal(r.data.has_audio, true);
  assert.ok(Math.abs(r.data.measured_duration - 4.5) <= 0.25, String(r.data.measured_duration));
  const p = await call('media.probe', { path: P('cut.mp4') });
  assert.ok(Math.abs(p.data.duration - 4.5) < 0.3);
  const d = await call('media.trim', { path: P('va.mp4'), output: P('cut_d.mkv'), start: '1', duration: '3' });
  assert.ok(Math.abs(d.data.measured_duration - 3) <= 0.25);
});

test('copy mode (wider tolerance + warning) and audio-only', { skip }, async () => {
  let r = await call('media.trim', { path: P('va.mp4'), output: P('copy.mp4'), start: '3', duration: '4', mode: 'copy' });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(r.warnings.some((w) => /keyframe/.test(w))); assert.equal(r.data.tolerance_s, 2);
  ff(['-f', 'lavfi', '-i', 'sine=duration=6', P('a.wav')]);
  r = await call('media.trim', { path: P('a.wav'), output: P('a_cut.wav'), start: '1', end: '3' });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual([r.data.has_video, r.data.has_audio], [false, true]); assert.ok(Math.abs(r.data.measured_duration - 2) <= 0.25);
  r = await call('media.trim', { path: P('a.wav'), output: P('a_cut.mp3'), start: '0', end: '2' });
  assert.equal(r.ok, true, JSON.stringify(r));
});

test('bad ranges and arguments; end beyond duration is clipped with a warning', { skip }, async () => {
  const c = (o) => call('media.trim', { path: P('va.mp4'), output: P('x' + Math.random() + '.mp4'), ...o });
  assert.equal((await c({ start: '5', end: '5' })).error.code, 'bad_input');
  assert.equal((await c({ start: '6', end: '2' })).error.code, 'bad_input');
  assert.equal((await c({ start: '10', end: '12' })).error.code, 'bad_input');
  assert.equal((await c({ start: '99', duration: '1' })).error.code, 'bad_input');
  assert.equal((await c({ start: '1' })).error.code, 'bad_input');
  assert.equal((await c({ start: '1', end: '3', duration: '2' })).error.code, 'bad_input');
  assert.equal((await c({ start: 'abc', end: '3' })).error.code, 'bad_input');
  assert.equal((await c({ start: '1', end: '3', mode: 'fast' })).error.code, 'bad_input');
  assert.equal((await call('media.trim', { path: P('va.mp4'), start: '0', end: '2' })).error.code, 'bad_input');
  assert.equal((await call('media.trim', { path: P('va.mp4'), output: P('va.mp4'), start: '0', end: '2' })).error.code, 'bad_input');
  assert.equal((await call('media.trim', { path: P('va.mp4'), output: P('cut.mp4'), start: '0', end: '2' })).error.code, 'bad_input'); // exists
  assert.equal((await call('media.trim', { path: P('va.mp4'), output: P('x.exe'), start: '0', end: '2' })).error.code, 'bad_input');
  writeFileSync(P('t.txt'), 'nope');
  assert.equal((await call('media.trim', { path: P('t.txt'), output: P('t.mp4'), start: '0', end: '2' })).error.code, 'unsupported');
  const r = await call('media.trim', { path: P('va.mp4'), output: P('clip.mp4'), start: '8', end: '20' });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(r.warnings.some((w) => /clipped/.test(w))); assert.ok(Math.abs(r.data.measured_duration - 2) <= 0.25);
});

test('missing dependency', async () => {
  writeFileSync(P('m.mp4'), 'x');
  const old = process.env.PATH; process.env.PATH = '/nonexistent';
  try { assert.equal((await call('media.trim', { path: P('m.mp4'), output: P('mo.mp4'), start: '0', end: '1' })).error.code, 'missing_dependency'); } finally { process.env.PATH = old; }
  assert.equal(existsSync(P('mo.mp4')), false);
});
