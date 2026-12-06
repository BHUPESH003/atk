// Header-only image facts + "will this break an LLM request?" verdict. Pure Node, reads at most 256 KB.
import { ok, fail, inputFile } from '../lib/run.mjs';
import { probeImageFile, orientedDims } from '../lib/media-img.mjs';

export const meta = {
  id: 'img.info',
  summary: 'Image format, pixel size, bytes, EXIF orientation and whether it fits Claude vision limits (2000 px, 5 MB); estimates tokens',
  input: { path: { type: 'string', description: 'Image file (PNG, JPEG, GIF, WebP, BMP)' } },
};

const LIMIT_PX = 2000, LIMIT_BYTES = 5_000_000; // ponytail: 5 MB read as decimal (stricter than 5 MiB)

export async function run({ path }) {
  const f = inputFile(path, { maxBytes: 2 * 1024 ** 3 });
  if (f.error) return f.error;
  let i;
  try { i = probeImageFile(f.path); } catch (e) { return fail('bad_input', `cannot read file: ${e.message}`); }
  if (i.error) return fail(i.error, i.message);
  const o = orientedDims(i);
  const fits = Math.max(o.width, o.height) <= LIMIT_PX && i.bytes < LIMIT_BYTES;
  const warnings = [];
  if (i.format === 'gif' || i.animated) warnings.push('animated images are sent as a single frame by most pipelines; frame count not read');
  if (i.orientation >= 5) warnings.push(`EXIF orientation ${i.orientation} swaps axes: displayed size is ${o.width}x${o.height}`);
  const recommend = !fits
    ? `run img.fit with max_side=1568${i.bytes >= LIMIT_BYTES ? ' (file is over 5 MB)' : ''}`
    : Math.max(o.width, o.height) > 1568 ? 'within limits; optionally img.fit max_side=1568 (Claude downscales longer edges itself, so larger only costs upload bytes)' : 'ok as is';
  return ok({
    ...i, oriented_width: o.width, oriented_height: o.height,
    fits_claude_limits: fits, est_tokens: Math.ceil((o.width * o.height) / 750), est_tokens_note: 'estimate: width*height/750 per Anthropic vision docs; images with a long edge over ~1568 px are downscaled first, so real cost is capped',
    recommend, limits: { max_side_px: LIMIT_PX, max_bytes: LIMIT_BYTES },
  }, { warnings });
}
