// Extract still frames from a video as bounded, scaled images. Each frame is verified after writing.
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { ok, fail, run as exec, missing, inputFile } from '../lib/run.mjs';
import { ffprobeJson, summarize, SAFE_INPUT } from '../lib/media-ffprobe.mjs';
import { probeImageFile, scaleFilter } from '../lib/media-img.mjs';

export const meta = {
  id: 'media.frames',
  summary: 'Extract frames from a video at given seconds (at) or every N seconds (every) into a new folder, scaled to max_side, verified',
  input: {
    path: { type: 'string', description: 'Video file' },
    output_dir: { type: 'string', description: 'REQUIRED folder for frames (created; must be empty unless overwrite=true)' },
    at: { type: 'string', description: 'Comma list of seconds, e.g. "0,5.5,12"' },
    every: { type: 'number', description: 'Alternative to at: one frame every N seconds starting at 0' },
    max_frames: { type: 'number', description: 'Default 12, hard cap 60' },
    max_side: { type: 'number', description: 'Longest side in px (default 1280); never upscales' },
    format: { type: 'string', description: 'jpeg (default) or png' },
    overwrite: { type: 'boolean', description: 'Allow a non-empty output_dir (same-named frames are replaced)' },
  },
  needs: [{ bin: 'ffmpeg', hint: 'apt install ffmpeg', license: 'LGPL/GPL build-dependent, subprocess' }, { bin: 'ffprobe', hint: 'apt install ffmpeg' }],
};

export async function run({ path: inPath, output_dir, at, every, max_frames = 12, max_side = 1280, format = 'jpeg', overwrite = false }) {
  const f = inputFile(inPath);
  if (f.error) return f.error;
  if (typeof output_dir !== 'string' || !output_dir) return fail('bad_input', 'output_dir is required');
  if (!['jpeg', 'png'].includes(format)) return fail('bad_input', 'format must be jpeg or png');
  if ((at === undefined || at === '') === (every === undefined)) return fail('bad_input', 'give exactly one of at or every');
  if (!(max_side >= 16 && max_side <= 16384)) return fail('bad_input', 'max_side must be 16..16384');
  if (!(max_frames >= 1)) return fail('bad_input', 'max_frames must be >= 1');
  const cap = Math.min(Math.floor(max_frames), 60);
  const warnings = [];
  let truncated = false;

  const p = await ffprobeJson(f.path);
  if (p.err) return p.err;
  const info = summarize(p.json).data;
  if (!info.has_video) return fail('bad_input', 'file has no video stream');

  let times;
  if (at !== undefined && at !== '') {
    times = String(at).split(',').map((s) => s.trim());
    if (times.some((s) => !/^\d+(\.\d+)?$/.test(s))) return fail('bad_input', 'at must be comma-separated non-negative seconds, e.g. "0,5.5"');
    times = times.map(Number);
  } else {
    if (!(every > 0)) return fail('bad_input', 'every must be > 0 seconds');
    if (!info.duration) return fail('unsupported', 'duration unknown; use at= instead of every=');
    times = [];
    for (let t = 0; t < info.duration && times.length <= cap; t += every) times.push(Math.round(t * 1000) / 1000);
  }
  if (times.length > cap) { times = times.slice(0, cap); truncated = true; warnings.push(`limited to ${cap} frames; narrow the range or raise max_frames (hard cap 60) to see more`); }

  const dir = path.resolve(output_dir);
  if (existsSync(dir)) {
    if (!statSync(dir).isDirectory()) return fail('bad_input', 'output_dir exists and is not a directory');
    if (readdirSync(dir).length && !overwrite) return fail('bad_input', 'output_dir is not empty; pass overwrite=true or choose another folder');
  }
  mkdirSync(dir, { recursive: true });

  const ext = format === 'jpeg' ? 'jpg' : 'png';
  const frames = [], skipped = [];
  for (const [i, t] of times.entries()) {
    const file = path.join(dir, `frame_${String(i + 1).padStart(4, '0')}_t${t.toFixed(3)}.${ext}`);
    if (existsSync(file)) unlinkSync(file);
    // -ss BEFORE -i: demuxer seeks to the nearest earlier keyframe, then ffmpeg decodes and discards up to t. That is
    // fast (no decode of the whole prefix) and, when re-encoding as here, frame-accurate. After -i it would decode from 0.
    const args = ['-hide_banner', '-loglevel', 'error', ...SAFE_INPUT, '-n', '-ss', t.toFixed(3), '-i', f.path, '-map', '0:v:0', '-frames:v', '1', '-an', '-sn', '-vf', scaleFilter(max_side),
      ...(format === 'jpeg' ? ['-c:v', 'mjpeg', '-pix_fmt', 'yuvj420p', '-q:v', '3'] : ['-c:v', 'png']), '-f', 'image2', '-update', '1', file];
    const r = await exec('ffmpeg', args, { timeout: 60_000 });
    if (r.missing) return missing('ffmpeg', 'apt install ffmpeg');
    const st = existsSync(file) ? statSync(file) : null;
    if (!st || st.size === 0) { skipped.push({ time: t, reason: info.duration && t >= info.duration ? 'time is past the end of the video' : `ffmpeg wrote no frame${r.stderr ? `: ${r.stderr.trim().slice(0, 120)}` : ''}` }); if (st) unlinkSync(file); continue; }
    const im = probeImageFile(file);
    if (im.error) { skipped.push({ time: t, reason: `output failed verification: ${im.message}` }); unlinkSync(file); continue; }
    frames.push({ time: t, file, width: im.width, height: im.height, bytes: im.bytes });
  }
  if (!frames.length) return fail('tool_failed', `no frames extracted (${skipped.map((s) => `${s.time}s: ${s.reason}`).join('; ')})`);
  if (skipped.length) warnings.push(`${skipped.length} requested time(s) produced no frame (see skipped)`);
  return ok({ video: { duration: info.duration }, count: frames.length, frames, skipped }, { warnings, truncated });
}
