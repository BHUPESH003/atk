// OCR for scanned PDFs (pdftoppm -> tesseract) or an image file.
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ok, fail, inputFile, run as exec, which, missing } from '../lib/run.mjs';
import { pdfInfo, parseRanges } from '../lib/pdf-common.mjs';

export const meta = {
  id: 'doc.ocr',
  summary: 'OCR scanned PDF pages or an image (png/jpg/tiff) to text with tesseract; use when doc.probe says scanned',
  input: {
    path: { type: 'string', description: 'PDF or image file path' },
    pages: { type: 'string', description: 'PDF pages, e.g. "1-3" (default "1-3", max 20 pages)' },
    lang: { type: 'string', description: 'tesseract language(s), e.g. eng or eng+deu (default eng)' },
    dpi: { type: 'number', description: 'rasterize resolution for PDFs (default 200, 72-400)' },
    max_chars: { type: 'number', description: 'total character cap (default 20000)' },
  },
  needs: [
    { bin: 'tesseract', hint: 'apt install tesseract-ocr', license: 'Apache-2.0' },
    { bin: 'pdftoppm', hint: 'apt install poppler-utils', license: 'GPL, subprocess only (PDF input only)' },
    { bin: 'pdfinfo', hint: 'apt install poppler-utils', license: 'GPL, subprocess only (PDF input only)' },
  ],
};

const IMG = /\.(png|jpe?g|tiff?)$/i;
const PAGE_TIMEOUT = 120_000;

// tesseract tsv -> {text, confidence}. Words are level 5; lines are grouped by block/par/line.
export function parseTsv(tsv) {
  const lines = new Map();
  let sum = 0, n = 0;
  for (const row of tsv.split('\n').slice(1)) {
    const c = row.split('\t');
    if (c.length < 12 || c[0] !== '5') continue;
    const word = c.slice(11).join('\t').trim();
    if (!word) continue;
    const conf = Number(c[10]);
    if (conf >= 0) { sum += conf; n++; }
    const key = `${c[2]}.${c[3]}.${c[4]}`;
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key).push(word);
  }
  return { text: [...lines.values()].map((w) => w.join(' ')).join('\n'), confidence: n ? Math.round((sum / n) * 10) / 10 : null };
}

async function ocrImage(img, lang) {
  const r = await exec('tesseract', [img, 'stdout', '-l', lang, 'tsv'], { timeout: PAGE_TIMEOUT, maxBytes: 10_000_000 });
  if (r.missing) return { error: missing('tesseract', 'apt install tesseract-ocr') };
  if (r.killedBy === 'timeout') return { error: fail('timeout', `tesseract timed out after ${PAGE_TIMEOUT / 1000}s on one page`) };
  if (r.code !== 0) {
    if (/failed loading language|could not initialize tesseract/i.test(r.stderr)) return { error: fail('bad_input', `tesseract language data for "${lang}" not installed`, { detail: r.stderr.slice(0, 200) }) };
    return { error: fail('tool_failed', 'tesseract failed (unreadable image?)', { detail: r.stderr.slice(0, 300) }) };
  }
  return parseTsv(r.stdout);
}


export async function run(input) {
  const f = inputFile(input.path);
  if (f.error) return f.error;
  const lang = input.lang ?? 'eng';
  if (typeof lang !== 'string' || lang.length > 60 || !/^[a-z_+]+$/.test(lang)) return fail('bad_input', 'lang must match ^[a-z_+]+$ (e.g. eng, eng+deu)');
  const dpi = input.dpi === undefined ? 200 : Number(input.dpi);
  if (!Number.isInteger(dpi) || dpi < 72 || dpi > 400) return fail('bad_input', 'dpi must be an integer 72-400');
  const max = input.max_chars === undefined ? 20000 : Number(input.max_chars);
  if (!Number.isInteger(max) || max < 1 || max > 200000) return fail('bad_input', 'max_chars must be an integer 1-200000');
  if (!which('tesseract')) return missing('tesseract', 'apt install tesseract-ocr');
  const isImage = IMG.test(f.path);
  const warnings = [];
  const results = [];

  if (isImage) {
    const r = await ocrImage(f.path, lang);
    if (r.error) return r.error;
    results.push({ page: 1, ...r });
  } else {
    if (!which('pdftoppm')) return missing('pdftoppm', 'apt install poppler-utils');
    const { info, error } = await pdfInfo(f.path);
    if (error) return error;
    const pr = parseRanges(input.pages ?? '1-3', info.pages);
    if (pr.error) return fail('bad_input', pr.error);
    warnings.push(...pr.warnings);
    let pages = pr.pages;
    if (pages.length > 20) { warnings.push('limited to 20 pages per call; continue with the next range'); pages = pages.slice(0, 20); }
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'atk-ocr-'));
    try {
      for (const p of pages) {
        const base = path.join(tmp, `p${p}`);
        const r = await exec('pdftoppm', ['-f', String(p), '-l', String(p), '-r', String(dpi), '-png', '-singlefile', f.path, base], { timeout: PAGE_TIMEOUT, maxBytes: 100_000 });
        if (r.missing) return missing('pdftoppm', 'apt install poppler-utils');
        if (r.killedBy === 'timeout') return fail('timeout', `pdftoppm timed out on page ${p}`);
        if (r.code !== 0) return fail('tool_failed', `pdftoppm failed on page ${p}`, { detail: r.stderr.slice(0, 300) });
        const o = await ocrImage(`${base}.png`, lang);
        if (o.error) return o.error;
        results.push({ page: p, ...o });
      }
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }

  let used = 0, truncated = false;
  const out = [];
  for (const r of results) {
    const text = r.text.slice(0, Math.max(0, max - used));
    used += text.length;
    out.push({ page: r.page, text, chars: text.length, confidence: r.confidence });
    if (text.length < r.text.length) { truncated = true; warnings.push(`output cut at max_chars on page ${r.page}`); break; }
  }
  if (out.every((p) => !p.text.trim())) warnings.push('OCR found no text; check lang and dpi');
  return ok({ pages: out, chars: used, lang, dpi: isImage ? null : dpi, engine: 'tesseract (tsv); confidence = mean word confidence 0-100', source: isImage ? 'image' : 'pdf' }, { warnings, truncated });
}
