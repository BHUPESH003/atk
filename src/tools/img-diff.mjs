// Compare two images with ffmpeg ssim/psnr. Optional difference image.
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { ok, fail, run as exec, missing, inputFile } from '../lib/run.mjs';
import { probeImageFile } from '../lib/media-img.mjs';

export const meta = {
  id: 'img.diff',
  summary: 'Compare two images: SSIM (all/Y/U/V), PSNR, identical bytes, similar flag, optional difference image',
  input: {
    a: { type: 'string', description: 'Reference image' },
    b: { type: 'string', description: 'Image to compare (scaled to a\'s size if dimensions differ)' },
    threshold: { type: 'number', description: 'SSIM (All) at or above which images are "similar" (default 0.98)' },
    diff_image: { type: 'string', description: 'Optional NEW output path (.png/.jpg) for a difference image' },
  },
  needs: [{ bin: 'ffmpeg', hint: 'apt install ffmpeg', license: 'LGPL/GPL build-dependent, subprocess' }],
};

// Canned-testable parsers for ffmpeg stderr. "inf" PSNR (identical) -> Infinity -> reported as null + psnr_infinite.
export function parseSsim(stderr) {
  const m = [...stderr.matchAll(/SSIM Y:([\d.]+) \([^)]*\) U:([\d.]+) \([^)]*\) V:([\d.]+) \([^)]*\) All:([\d.]+)/g)].pop();
  return m ? { y: +m[1], u: +m[2], v: +m[3], all: +m[4] } : null;
}
export function parsePsnr(stderr) {
  const m = [...stderr.matchAll(/PSNR y:(\S+) u:(\S+) v:(\S+) average:(\S+) min:(\S+) max:(\S+)/g)].pop();
  if (!m) return null;
  const n = (s) => (s === 'inf' ? Infinity : Number(s));
  return { y: n(m[1]), u: n(m[2]), v: n(m[3]), average: n(m[4]) };
}

const jsonNum = (v) => (v === Infinity ? null : v);
const SAFE = ['-hide_banner', '-nostats', '-protocol_whitelist', 'file'];
const OUT_EXT = new Set(['.png', '.jpg', '.jpeg']);

export async function run({ a, b, threshold = 0.98, diff_image }) {
  const fa = inputFile(a, { maxBytes: 100 * 1024 ** 2 }), fb = inputFile(b, { maxBytes: 100 * 1024 ** 2 });
  if (fa.error) return fa.error;
  if (fb.error) return fb.error;
  if (!(threshold >= 0 && threshold <= 1)) return fail('bad_input', 'threshold must be 0..1');
  let out;
  if (diff_image) {
    out = path.resolve(diff_image);
    if (!OUT_EXT.has(path.extname(out).toLowerCase())) return fail('bad_input', 'diff_image must end in .png, .jpg or .jpeg');
    if (existsSync(out)) return fail('bad_input', `diff_image already exists (never overwritten): ${diff_image}`);
  }
  const ia = probeImageFile(fa.path), ib = probeImageFile(fb.path);
  if (ia.error) return fail(ia.error, `a: ${ia.message}`);
  if (ib.error) return fail(ib.error, `b: ${ib.message}`);
  const warnings = [];
  const same = ia.width === ib.width && ia.height === ib.height;
  if (!same) warnings.push(`dimensions differ (${ia.width}x${ia.height} vs ${ib.width}x${ib.height}); b was scaled to a's size, so scores are approximate`);
  const prep = `[0:v]format=yuv444p[a];[1:v]scale=${ia.width}:${ia.height}:flags=bicubic,format=yuv444p[b];`;
  const base = [...SAFE, '-i', fa.path, '-i', fb.path];
  const rs = await exec('ffmpeg', [...base, '-lavfi', `${prep}[a][b]ssim`, '-f', 'null', '-'], { timeout: 60_000 });
  if (rs.missing) return missing('ffmpeg', 'apt install ffmpeg');
  const rp = await exec('ffmpeg', [...base, '-lavfi', `${prep}[a][b]psnr`, '-f', 'null', '-'], { timeout: 60_000 });
  const ssim = parseSsim(rs.stderr ?? ''), psnr = parsePsnr(rp.stderr ?? '');
  if (!ssim || !psnr) return fail('tool_failed', `could not parse ffmpeg ssim/psnr output: ${(rs.stderr || rp.stderr || '').trim().slice(-300)}`);
  let diff = null;
  if (out) {
    mkdirSync(path.dirname(out), { recursive: true });
    const rd = await exec('ffmpeg', [...SAFE, '-n', '-i', fa.path, '-i', fb.path, '-lavfi', `[0:v]format=rgb24[a];[1:v]scale=${ia.width}:${ia.height},format=rgb24[b];[a][b]blend=all_mode=difference`, '-frames:v', '1', '-update', '1', out], { timeout: 60_000 });
    if (rd.code !== 0 || !existsSync(out)) warnings.push(`diff image not written: ${(rd.stderr ?? '').trim().slice(-200)}`);
    else diff = out;
  }
  const identical = fa.size === fb.size && readFileSync(fa.path).equals(readFileSync(fb.path));
  return ok({
    identical, similar: ssim.all >= threshold, threshold,
    ssim, psnr: { y: jsonNum(psnr.y), u: jsonNum(psnr.u), v: jsonNum(psnr.v), average: jsonNum(psnr.average), infinite: psnr.average === Infinity },
    a: { width: ia.width, height: ia.height, bytes: fa.size }, b: { width: ib.width, height: ib.height, bytes: fb.size },
    diff_image: diff,
  }, { warnings });
}
