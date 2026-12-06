// Cut a time range out of a media file with a code-built whitelist of ffmpeg args, then VERIFY with ffprobe.
import { existsSync, realpathSync, unlinkSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { ok, fail, run as exec, missing, inputFile } from '../lib/run.mjs';
import { ffprobeJson, summarize, verifyTrim, TRIM_TOL, SAFE_INPUT } from '../lib/media-ffprobe.mjs';

export const meta = {
  id: 'media.trim',
  summary: 'Cut a time range from a video/audio file into a new file (reencode = frame-accurate, copy = fast keyframe cut) and verify the result with ffprobe',
  input: {
    path: { type: 'string', description: 'Input media file' },
    output: { type: 'string', description: 'REQUIRED new output file (must not exist); extension picks the container' },
    start: { type: 'string', description: 'Start: seconds (12.5) or HH:MM:SS(.ms); default 0' },
    end: { type: 'string', description: 'End time (same formats); give end OR duration' },
    duration: { type: 'string', description: 'Length to keep (same formats); give end OR duration' },
    mode: { type: 'string', description: 'reencode (default, frame-accurate) | copy (no re-encode; cut snaps to keyframes, may be inexact)' },
  },
  needs: [{ bin: 'ffmpeg', hint: 'apt install ffmpeg', license: 'LGPL/GPL build-dependent, subprocess' }, { bin: 'ffprobe', hint: 'apt install ffmpeg' }],
};

const OUT_EXT = new Set(['.mp4', '.mkv', '.mov', '.webm', '.mp3', '.m4a', '.wav', '.flac', '.ogg', '.opus', '.aac']);

// Strict time parse: "12", "12.5", "MM:SS(.ms)", "HH:MM:SS(.ms)". Returns seconds or null.
export function parseTime(s) {
  if (typeof s === 'number') return Number.isFinite(s) && s >= 0 ? s : null;
  if (typeof s !== 'string') return null;
  let m;
  if ((m = /^(\d+(?:\.\d+)?)$/.exec(s))) return Number(m[1]);
  if ((m = /^(?:(\d+):)?([0-5]?\d):([0-5]?\d(?:\.\d+)?)$/.exec(s))) return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return null;
}

export async function run({ path: inPath, output, start = '0', end, duration, mode = 'reencode' }) {
  const f = inputFile(inPath);
  if (f.error) return f.error;
  if (typeof output !== 'string' || !output) return fail('bad_input', 'output is required (a new file path)');
  if (!['reencode', 'copy'].includes(mode)) return fail('bad_input', 'mode must be reencode or copy');
  if ((end === undefined || end === '') === (duration === undefined || duration === '')) return fail('bad_input', 'give exactly one of end or duration');
  const s = parseTime(start);
  if (s === null) return fail('bad_input', `invalid start ${JSON.stringify(start)}; use seconds or HH:MM:SS(.ms)`);
  let len;
  if (end !== undefined && end !== '') {
    const e = parseTime(end);
    if (e === null) return fail('bad_input', `invalid end ${JSON.stringify(end)}; use seconds or HH:MM:SS(.ms)`);
    if (e <= s) return fail('bad_input', `end (${e}s) must be greater than start (${s}s)`);
    len = e - s;
  } else {
    len = parseTime(duration);
    if (len === null || len <= 0) return fail('bad_input', `invalid duration ${JSON.stringify(duration)}; must be > 0`);
  }
  const out = path.resolve(output);
  if (!OUT_EXT.has(path.extname(out).toLowerCase())) return fail('bad_input', `output extension must be one of ${[...OUT_EXT].join(' ')}`);
  if (existsSync(out)) return fail('bad_input', `output already exists (never overwritten): ${output}`);
  if (out === f.path || (existsSync(path.dirname(out)) && path.join(realpathSync(path.dirname(out)), path.basename(out)) === realpathSync(f.path))) return fail('bad_input', 'output must differ from input');

  const p = await ffprobeJson(f.path);
  if (p.err) return p.err;
  const inSum = summarize(p.json).data;
  if (!inSum.has_video && !inSum.has_audio) return fail('unsupported', 'no audio or video stream found');
  const warnings = [];
  if (inSum.duration) {
    if (s >= inSum.duration) return fail('bad_input', `start (${s}s) is at or beyond the media duration (${inSum.duration}s)`);
    if (s + len > inSum.duration) { warnings.push(`range runs past the end; clipped to ${inSum.duration}s`); len = inSum.duration - s; }
  } else warnings.push('input duration unknown; start/end could not be range-checked');
  if (mode === 'copy') warnings.push('copy mode: the cut snaps to the preceding keyframe, so the start may be earlier than requested and the length inexact');

  mkdirSync(path.dirname(out), { recursive: true });
  // Whitelisted, code-assembled args only. -ss before -i = fast seek (accurate when re-encoding); -t as output option = length kept.
  const args = ['-hide_banner', '-loglevel', 'error', ...SAFE_INPUT, '-n', '-ss', s.toFixed(3), '-i', f.path, '-t', len.toFixed(3), '-map', '0:v?', '-map', '0:a?',
    ...(mode === 'copy' ? ['-c', 'copy', '-avoid_negative_ts', 'make_zero'] : []), out];
  const r = await exec('ffmpeg', args, { timeout: 600_000 });
  if (r.missing) return missing('ffmpeg', 'apt install ffmpeg');
  if (r.killedBy === 'timeout') { if (existsSync(out)) unlinkSync(out); return fail('timeout', 'ffmpeg timed out after 600s'); }
  if (r.code !== 0 || !existsSync(out)) { if (existsSync(out)) unlinkSync(out); return fail('tool_failed', `ffmpeg failed: ${(r.stderr || r.error || '').trim().slice(0, 400)}`); }

  const q = await ffprobeJson(out);
  const tolerance = TRIM_TOL[mode](len);
  const outSum = q.err ? null : summarize(q.json).data;
  const v = outSum ? verifyTrim(inSum, outSum, len, tolerance) : { ok: false, problems: ['output is not readable by ffprobe'], measured: null, expected: len, tolerance };
  if (!v.ok) {
    unlinkSync(out);
    return fail('tool_failed', `verification failed, output removed: ${v.problems.join('; ')}`, { measured_duration: v.measured, expected_duration: v.expected, tolerance_s: tolerance });
  }
  return ok({
    output: out, mode, start: s, requested_duration: len, measured_duration: v.measured, tolerance_s: tolerance, verified: true,
    has_video: outSum.has_video, has_audio: outSum.has_audio, bytes: outSum.size,
  }, { warnings });
}
