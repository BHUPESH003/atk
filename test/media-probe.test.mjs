import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { call } from '../src/registry.mjs';
import { summarize } from '../src/lib/media-ffprobe.mjs';
import { has, ff } from './media-fixtures.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'atk-probe-'));
const P = (n) => path.join(dir, n);

test('summarize canned ffprobe JSON: trimmed fields, VFR warning, cover art, stream cap', () => {
  const j = {
    format: { format_name: 'matroska,webm', duration: '12.5', bit_rate: '1000', size: '5000' },
    streams: [
      { index: 0, codec_type: 'video', codec_name: 'h264', width: 1280, height: 720, r_frame_rate: '30/1', avg_frame_rate: '24/1' },
      { index: 1, codec_type: 'audio', codec_name: 'aac', sample_rate: '48000', channels: 2, tags: { language: 'eng', title: 'Main' } },
      { index: 2, codec_type: 'video', codec_name: 'mjpeg', width: 5, height: 5, disposition: { attached_pic: 1 } },
    ],
    chapters: [{}, {}],
  };
  const { data, warnings } = summarize(j);
  assert.equal(data.container, 'matroska,webm'); assert.equal(data.duration, 12.5); assert.equal(data.chapters, 2);
  assert.deepEqual([data.has_video, data.has_audio, data.has_cover_art], [true, true, true]);
  assert.equal(data.streams[1].language, 'eng'); assert.equal(data.streams[1].sample_rate, 48000);
  assert.ok(warnings.some((w) => /variable frame rate/.test(w)));
  const s = summarize({ format: { format_name: 'x' }, streams: Array.from({ length: 60 }, (_, i) => ({ index: i, codec_type: 'data' })) });
  assert.equal(s.data.streams.length, 50); assert.equal(s.truncated, true); assert.ok(s.warnings.some((w) => /duration missing/.test(w)));
  assert.equal(summarize({ format: {}, streams: [] }).data.has_video, false);
});

test('real ffprobe: video+audio, audio-only', { skip: !has('ffmpeg') && 'ffmpeg missing' }, async () => {
  ff(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-shortest', '-pix_fmt', 'yuv420p', P('va.mp4')]);
  ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.5', P('a.wav')]);
  let r = await call('media.probe', { path: P('va.mp4') });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.has_video, true); assert.equal(r.data.has_audio, true);
  assert.ok(Math.abs(r.data.duration - 2) < 0.2);
  const v = r.data.streams.find((s) => s.type === 'video'), a = r.data.streams.find((s) => s.type === 'audio');
  assert.deepEqual([v.width, v.height, v.fps, v.codec], [320, 240, 25, 'h264']); assert.equal(a.channels, 1); assert.equal(a.sample_rate, 44100);
  r = await call('media.probe', { path: P('a.wav') });
  assert.deepEqual([r.data.has_video, r.data.has_audio], [false, true]);
});

test('bad input: not media, missing file, missing ffprobe', { skip: !has('ffprobe') && 'ffprobe missing' }, async () => {
  writeFileSync(P('t.txt'), 'not media at all');
  assert.equal((await call('media.probe', { path: P('t.txt') })).error.code, 'unsupported');
  assert.equal((await call('media.probe', { path: '/no/such.mp4' })).error.code, 'not_found');
  assert.equal((await call('media.probe', {})).error.code, 'bad_input');
  const old = process.env.PATH; process.env.PATH = '/nonexistent';
  try { assert.equal((await call('media.probe', { path: P('t.txt') })).error.code, 'missing_dependency'); } finally { process.env.PATH = old; }
});
