// ffprobe wrapper + trimmed summary + trim verification, shared by media.* tools.
import { run, fail, missing } from './run.mjs';

// -protocol_whitelist file: a hostile .m3u8/concat/sdp file must not make ffmpeg open network or other protocols.
export const SAFE_INPUT = ['-protocol_whitelist', 'file'];

const num = (v) => (v === undefined || v === null || v === 'N/A' || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const rate = (r) => {
  if (!r || r === '0/0') return null;
  const [n, d] = r.split('/').map(Number);
  return d ? Math.round((n / d) * 1000) / 1000 : Number.isFinite(n) ? n : null;
};

// Pure: raw ffprobe JSON -> summary. Unit-tested against canned JSON.
export function summarize(j, maxStreams = 50) {
  const f = j.format ?? {};
  const all = j.streams ?? [];
  const warnings = [];
  const streams = all.slice(0, maxStreams).map((s) => {
    const o = { index: s.index, type: s.codec_type, codec: s.codec_name };
    if (s.codec_type === 'video') {
      Object.assign(o, { width: s.width, height: s.height, fps: rate(s.avg_frame_rate) ?? rate(s.r_frame_rate) });
      if (s.disposition?.attached_pic) o.attached_pic = true;
      else if (s.r_frame_rate && s.avg_frame_rate && rate(s.r_frame_rate) && rate(s.avg_frame_rate) &&
        Math.abs(rate(s.r_frame_rate) - rate(s.avg_frame_rate)) / rate(s.r_frame_rate) > 0.01) {
        warnings.push(`stream ${s.index}: variable frame rate (r=${s.r_frame_rate}, avg=${s.avg_frame_rate}); frame-based seeking may drift`);
      }
    } else if (s.codec_type === 'audio') {
      Object.assign(o, { sample_rate: num(s.sample_rate), channels: s.channels, channel_layout: s.channel_layout });
    }
    if (num(s.duration) !== null) o.duration = num(s.duration);
    if (s.tags?.language) o.language = s.tags.language;
    if (s.tags?.title) o.title = s.tags.title;
    for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null) delete o[k];
    return o;
  });
  const real = (t) => all.some((s) => s.codec_type === t && !s.disposition?.attached_pic);
  const duration = (num(f.duration) ?? all.reduce((m, s) => Math.max(m, num(s.duration) ?? 0), 0)) || null;
  if (num(f.duration) === null) warnings.push(duration ? 'container reports no duration; using longest stream duration' : 'duration missing (container and streams); length unknown');
  if (!all.length) warnings.push('no streams found');
  const data = {
    container: f.format_name, container_long_name: f.format_long_name, duration, bit_rate: num(f.bit_rate), size: num(f.size),
    has_video: real('video'), has_audio: real('audio'), has_cover_art: all.some((s) => s.disposition?.attached_pic),
    stream_count: all.length, streams, chapters: (j.chapters ?? []).length,
  };
  return { data, warnings, truncated: all.length > maxStreams };
}

// Returns {json} | {err: fail()}.
export async function ffprobeJson(abs) {
  const r = await run('ffprobe', ['-v', 'error', ...SAFE_INPUT, '-print_format', 'json', '-show_format', '-show_streams', '-show_chapters', '-i', abs], { timeout: 30_000, maxBytes: 5_000_000 });
  if (r.missing) return { err: missing('ffprobe', 'apt install ffmpeg') };
  if (r.error) return { err: fail('tool_failed', r.error) };
  if (r.killedBy === 'timeout') return { err: fail('timeout', 'ffprobe timed out after 30s') };
  if (r.code !== 0) return { err: fail('unsupported', `ffprobe could not read this file as media: ${r.stderr.trim().slice(0, 300)}`) };
  try { return { json: JSON.parse(r.stdout) }; } catch { return { err: fail('tool_failed', 'ffprobe returned invalid JSON') }; }
}

export const TRIM_TOL = { reencode: () => 0.25, copy: (req) => Math.max(2, req * 0.1) };

// Pure: compare input/output summaries to the request. Returns {ok, problems[], measured, expected, tolerance}.
export function verifyTrim(inSum, outSum, expected, tolerance) {
  const problems = [];
  const measured = outSum.duration;
  if (measured === null) problems.push('output has no readable duration');
  else if (Math.abs(measured - expected) > tolerance) problems.push(`duration ${measured.toFixed(3)}s differs from expected ${expected.toFixed(3)}s by more than ${tolerance}s`);
  if (inSum.has_video && !outSum.has_video) problems.push('input had video but output has none');
  if (inSum.has_audio && !outSum.has_audio) problems.push('input had audio but output has none');
  return { ok: problems.length === 0, problems, measured, expected, tolerance };
}
