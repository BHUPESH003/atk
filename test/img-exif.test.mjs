import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { call } from '../src/registry.mjs';
import { has, makeJpeg, buildTiff } from './media-fixtures.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'atk-exif-'));

test('img.exif parses a hand-built APP1 spliced into a JPEG (canned bytes, no backend needed for parsing)', { skip: !has('ffmpeg') && 'ffmpeg missing (needed only to make the base JPEG)' }, async () => {
  const f = path.join(dir, 'a.jpg');
  makeJpeg(f, { exif: { orientation: 6 } });
  const r = await call('img.exif', { path: f });
  assert.equal(r.ok, true, JSON.stringify(r));
  const d = r.data;
  assert.equal(d.make, 'TestCam'); assert.equal(d.model, 'Model X'); assert.equal(d.software, 'atk-test');
  assert.equal(d.orientation, 6); assert.equal(d.date_time_original, '2024:05:17 10:30:00');
  assert.equal(d.exposure_time, '1/250'); assert.equal(d.f_number, 2.8); assert.equal(d.iso, 400); assert.equal(d.focal_length_mm, 50);
  assert.equal(d.thumbnail_present, true);
  assert.equal(d.contains_location, true);
  assert.ok(Math.abs(d.gps.latitude - (48 + 51 / 60 + 30 / 3600)) < 1e-4);
  assert.ok(Math.abs(d.gps.longitude - -(2 + 21 / 60)) < 1e-4);
  assert.equal(d.gps.altitude_m, 35);
  assert.ok(r.warnings.some((w) => /PRIVACY/.test(w)));
});

test('img.exif: no GPS / no EXIF / absent cases', { skip: !has('ffmpeg') && 'ffmpeg missing' }, async () => {
  const f = path.join(dir, 'b.jpg'); makeJpeg(f, { exif: { gps: false, thumbnail: false } });
  const r = await call('img.exif', { path: f });
  assert.equal(r.data.contains_location, false); assert.equal(r.data.gps, undefined); assert.equal(r.data.thumbnail_present, false);
  const g = path.join(dir, 'c.jpg'); makeJpeg(g);
  assert.equal((await call('img.exif', { path: g })).data.has_exif, false);
});

test('img.exif: truncated EXIF, non-JPEG, missing file, never crashes on garbage TIFF', async () => {
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from([0xff, 0xe1, 0x00, 0x10]), Buffer.from('Exif\0\0MM\0*\xff\xff\xff\xff', 'latin1')]);
  const f = path.join(dir, 'g.jpg'); writeFileSync(f, jpg);
  const r = await call('img.exif', { path: f });
  assert.equal(r.ok, true); assert.equal(r.data.contains_location, false);
  const t = path.join(dir, 't.txt'); writeFileSync(t, 'hello world');
  assert.equal((await call('img.exif', { path: t })).error.code, 'unsupported');
  assert.equal((await call('img.exif', { path: path.join(dir, 'nope') })).error.code, 'not_found');
  assert.equal((await call('img.exif', {})).error.code, 'bad_input');
});

test('img.exif reads at most 128 KB', async () => {
  // EXIF placed after 200 KB of APP2 padding must not be found
  const segs = [0, 1, 2].map(() => Buffer.concat([Buffer.from([0xff, 0xe2, 0xfd, 0xe8]), Buffer.alloc(0xfde6)]));
  const tiff = buildTiff();
  const body = Buffer.concat([Buffer.from('Exif\0\0'), tiff]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, body.length + 2 >> 8, (body.length + 2) & 255]), body]);
  const f = path.join(dir, 'late.jpg');
  writeFileSync(f, Buffer.concat([Buffer.from([0xff, 0xd8]), ...segs, app1, Buffer.from([0xff, 0xd9])]));
  assert.equal((await call('img.exif', { path: f })).data.has_exif, false);
});
