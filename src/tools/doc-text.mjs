// Bounded page-range text extraction from a PDF.
import { ok, fail, inputFile } from '../lib/run.mjs';
import { pdfInfo, extractPages, parseRanges, rangeString } from '../lib/pdf-common.mjs';

export const meta = {
  id: 'doc.text',
  summary: 'Extract text from selected PDF pages with a character cap and a next-pages hint (use after doc.probe)',
  input: {
    path: { type: 'string', description: 'PDF file path' },
    pages: { type: 'string', description: 'e.g. "1-3,7" (default "1-10")' },
    max_chars: { type: 'number', description: 'total character cap (default 20000, max 200000)' },
    layout: { type: 'boolean', description: 'keep physical layout (pdftotext -layout)' },
  },
  needs: [
    { bin: 'pdfinfo', hint: 'apt install poppler-utils', license: 'GPL, subprocess only' },
    { bin: 'pdftotext', hint: 'apt install poppler-utils', license: 'GPL, subprocess only' },
  ],
};

export async function run(input) {
  if (input.password !== undefined) return fail('unsupported', 'passwords are not accepted; decrypt the PDF yourself first');
  const f = inputFile(input.path);
  if (f.error) return f.error;
  const warnings = [];
  let max = input.max_chars === undefined ? 20000 : Number(input.max_chars);
  if (!Number.isInteger(max) || max < 1) return fail('bad_input', 'max_chars must be a positive integer');
  if (max > 200000) { warnings.push('max_chars clamped to 200000'); max = 200000; }
  const { info, error } = await pdfInfo(f.path);
  if (error) return error;
  if (!info.text_extraction_permitted) return fail('unsupported', 'PDF permissions forbid text extraction', { encrypted: true });
  const pr = parseRanges(input.pages ?? '1-10', info.pages);
  if (pr.error) return fail('bad_input', pr.error);
  warnings.push(...pr.warnings);
  let wanted = pr.pages;
  if (wanted.length > 200) { warnings.push('more than 200 pages requested; limited to the first 200'); wanted = wanted.slice(0, 200); }
  const ex = await extractPages(f.path, wanted, { layout: input.layout === true || input.layout === 'true' });
  if (ex.error) return ex.error;

  const out = [];
  let used = 0, truncated = ex.truncated, stoppedAt = null;
  for (const page of wanted) {
    const full = (ex.map.get(page) ?? '').replace(/\s+$/, '');
    const room = max - used;
    if (room <= 0) { stoppedAt = page; break; }
    const text = full.slice(0, room);
    out.push({ page, text, chars: text.length });
    used += text.length;
    if (text.length < full.length) {
      truncated = true; stoppedAt = wanted[wanted.indexOf(page) + 1] ?? null;
      warnings.push(`page ${page} was cut at max_chars; raise max_chars or request it alone`);
      break;
    }
  }
  const remaining = stoppedAt === null ? [] : wanted.filter((p) => p >= stoppedAt);
  if (remaining.length) truncated = true;
  const last = wanted[wanted.length - 1];
  let next = null;
  if (remaining.length) next = rangeString(remaining);
  else if (last < info.pages) next = `${last + 1}-${Math.min(info.pages, last + 10)}`;
  if (ex.truncated) warnings.push('backend output exceeded its byte cap; request fewer pages');
  if (out.length && out.every((p) => !p.text.trim())) warnings.push('no text found on these pages; if scanned, use doc.ocr');
  return ok({ pages_total: info.pages, pages: out, chars: used, next, engine: 'poppler pdftotext' }, { warnings, truncated });
}
