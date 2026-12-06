// Downscale/recompress an image so it fits LLM vision limits. Backends: vips -> magick -> ffmpeg. Output is verified
// by re-reading its header; never overwrites; strips metadata (GPS) unless keep_metadata.
import { existsSync, mkdirSync, realpathSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { ok, fail, run as exec, which, inputFile } from '../lib/run.mjs';
import { probeImageFile, orientedDims, scaleFilter } from '../lib/media-img.mjs';

export const meta = {
  id: 'img.fit',
  summary: 'Resize/recompress an image to max side and max bytes (default 1568 px, 4.5 MB) so it does not break LLM image requests; strips EXIF/GPS; verifies output',
  input: {
    path: { type: 'string', description: 'Input image' },
    output: { type: 'string', description: 'REQUIRED new output path (must not exist; input is never overwritten)' },
    max_side: { type: 'number', description: 'Longest allowed side in px (default 1568); never upscales' },
    max_bytes: { type: 'number', description: 'Max output bytes (default 4500000)' },
    format: { type: 'string', description: 'auto|jpeg|png|webp (default auto: keep input format unless needed to meet max_bytes)' },
    quality: { type: 'number', description: 'Starting quality 1-100 (default 85); lowered up to 3 more times to meet max_bytes' },
    keep_metadata: { type: 'boolean', description: 'Keep EXIF/metadata (default false = strip, incl. GPS)' },
  },
  needs: [
    { bin: 'vips', hint: 'apt install libvips-tools', license: 'LGPL-2.1, subprocess', optional: true },
    { bin: 'magick', hint: 'apt install imagemagick', license: 'ImageMagick licence (permissive), subprocess', optional: true },
    { bin: 'ffmpeg', hint: 'apt install ffmpeg', license: 'LGPL/GPL build-dependent, subprocess', optional: true },
  ],
};

const EXT = { jpeg: 'jpg', png: 'png', webp: 'webp' };
const FMT = new Set(['auto', 'jpeg', 'png', 'webp']);

// Engine command builders. src/dst are absolute paths (never start with '-').
export const engines = {
  vips: (src, dst, o) => ['vips', ['thumbnail', src, `${dst}${o.fmt === 'png' ? `[compression=9${o.keep ? '' : ',strip'}]` : `[Q=${o.q}${o.keep ? '' : ',strip'}]`}`, String(o.max), '--height', String(o.max), '--size', 'down']], // thumbnail autorotates (EXIF) by default
  magick: (src, dst, o) => ['magick', [src, '-auto-orient', '-resize', `${o.max}x${o.max}>`, ...(o.keep ? [] : ['-strip']), ...(o.fmt === 'png' ? [] : ['-quality', String(o.q)]), `${o.fmt}:${dst}`]],
  ffmpeg: (src, dst, o) => ['ffmpeg', ['-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file', '-n', '-i', src, '-frames:v', '1', '-vf', scaleFilter(o.max),
    ...(o.keep ? [] : ['-map_metadata', '-1']),
    ...(o.fmt === 'jpeg' ? ['-c:v', 'mjpeg', '-pix_fmt', 'yuvj420p', '-q:v', String(Math.min(31, Math.max(2, Math.round(2 + ((100 - o.q) * 29) / 100))))]
      : o.fmt === 'webp' ? ['-c:v', 'libwebp', '-quality', String(o.q)] : ['-c:v', 'png', '-compression_level', '9']),
    '-f', 'image2', '-update', '1', dst]],
};

export async function run({ path: inPath, output, max_side = 1568, max_bytes = 4_500_000, format = 'auto', quality = 85, keep_metadata = false }) {
  const f = inputFile(inPath, { maxBytes: 2 * 1024 ** 3 });
  if (f.error) return f.error;
  if (typeof output !== 'string' || !output) return fail('bad_input', 'output is required (a new file path)');
  if (!FMT.has(format)) return fail('bad_input', `format must be one of ${[...FMT].join('|')}`);
  if (!(max_side >= 16 && max_side <= 16384)) return fail('bad_input', 'max_side must be 16..16384');
  if (!(max_bytes >= 1000)) return fail('bad_input', 'max_bytes must be >= 1000');
  if (!(quality >= 1 && quality <= 100)) return fail('bad_input', 'quality must be 1..100');
  const out = path.resolve(output);
  if (existsSync(out)) return fail('bad_input', `output already exists (never overwritten): ${output}`);
  if (out === f.path || (existsSync(path.dirname(out)) && path.join(realpathSync(path.dirname(out)), path.basename(out)) === realpathSync(f.path))) return fail('bad_input', 'output must differ from input');

  const before = probeImageFile(f.path);
  if (before.error) return fail(before.error, before.message);
  const ob = orientedDims(before);

  const order = ['vips', 'magick', 'ffmpeg'].filter((b) => which(b) && !(b === 'magick' && /[[\]]/.test(f.path)));
  if (!order.length) return fail('missing_dependency', 'none of vips, magick, ffmpeg found on PATH', { hint: 'apt install libvips-tools (or imagemagick, or ffmpeg)' });
  const engine = order[0];

  const warnings = [];
  const inFmt = before.format === 'jpeg' || before.format === 'png' || before.format === 'webp' ? before.format : 'png';
  let fmt0 = format === 'auto' ? inFmt : format;
  if (before.format === 'gif' || before.animated) warnings.push('animated input: only the first frame is written');
  // attempts: [{fmt,q}] (max 4). Lossless PNG cannot shrink via quality, so auto mode falls back to a lossy format.
  const lossy = before.has_alpha ? 'webp' : 'jpeg';
  const attempts = fmt0 === 'png'
    ? [{ fmt: 'png', q: quality }, ...(format === 'auto' ? [quality, quality - 20, quality - 40].map((q) => ({ fmt: lossy, q: Math.max(q, 10) })) : [])]
    : [0, 15, 30, 45].map((d) => ({ fmt: fmt0, q: Math.max(quality - d, 10) }));
  mkdirSync(path.dirname(out), { recursive: true });

  let after, last, used = 0;
  for (const a of attempts) {
    used++;
    if (existsSync(out)) unlinkSync(out);
    const [bin, args] = engines[engine](f.path, out, { fmt: a.fmt, q: a.q, max: max_side, keep: keep_metadata });
    const r = await exec(bin, args, { timeout: 120_000 });
    if (r.killedBy === 'timeout') return fail('timeout', `${engine} timed out`);
    if (r.error || r.code !== 0 || !existsSync(out)) { last = r.error ?? r.stderr.trim().slice(0, 300); if (existsSync(out)) unlinkSync(out); break; }
    after = { ...probeImageFile(out), fmt: a.fmt, quality: a.q };
    if (after.error) { last = `output failed verification: ${after.message}`; unlinkSync(out); after = null; break; }
    if (after.bytes <= max_bytes) break;
  }
  if (!after) return fail('tool_failed', `${engine} failed: ${last || 'no output produced'}`);
  const oa = orientedDims(after);
  if (Math.max(after.width, after.height) > max_side) { unlinkSync(out); return fail('tool_failed', `verification failed: output is ${after.width}x${after.height}, larger than max_side ${max_side}`); }
  if (after.bytes > max_bytes) warnings.push(`output is ${after.bytes} bytes, still over max_bytes ${max_bytes} after ${used} attempt(s); retry with a smaller max_side`);
  // Orientation check: if input had a 90-degree EXIF orientation and the output axes were not swapped, the engine ignored it and we stripped the tag.
  if (before.orientation >= 5 && (after.width > after.height) === (before.width > before.height) && before.width !== before.height) {
    warnings.push(`input has EXIF orientation ${before.orientation} but the output was not rotated by ${engine}; image may display sideways`);
  }
  if (before.has_alpha && after.fmt === 'jpeg') warnings.push('alpha channel dropped (JPEG output)');
  if (EXT[after.fmt] !== path.extname(out).slice(1).toLowerCase().replace('jpeg', 'jpg')) warnings.push(`output extension does not match written format ${after.fmt}`);
  if (keep_metadata && engine === 'ffmpeg') warnings.push('ffmpeg engine does not reliably copy EXIF into the output; use vips or magick to preserve it');
  const tok = (d) => Math.ceil((d.width * d.height) / 750);
  return ok({
    engine, output: out, format: after.fmt, quality: after.fmt === 'png' ? null : after.quality, attempts_used: used,
    before: { width: before.width, height: before.height, bytes: before.bytes, format: before.format, est_tokens: tok(ob) },
    after: { width: after.width, height: after.height, bytes: after.bytes, format: after.format, est_tokens: tok(oa) },
    metadata_stripped: !keep_metadata, verified: true, est_tokens_note: 'estimate: width*height/750; measures size, not model accuracy',
  }, { warnings });
}
