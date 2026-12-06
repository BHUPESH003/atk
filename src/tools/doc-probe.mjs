// Cheap PDF triage before reading: size, pages, encryption, text-layer presence on sample pages, token estimate.
import { ok, inputFile, run as exec, which, estTokens } from '../lib/run.mjs';
import { pdfInfo, extractPages } from '../lib/pdf-common.mjs';

export const meta = {
  id: 'doc.probe',
  summary: 'Probe a PDF before reading it: page count, size, encrypted, metadata, scanned vs text layer, estimated tokens, and which doc tool to use next',
  input: { path: { type: 'string', description: 'PDF file path' } },
  needs: [
    { bin: 'pdfinfo', hint: 'apt install poppler-utils', license: 'GPL, subprocess only' },
    { bin: 'pdftotext', hint: 'apt install poppler-utils', license: 'GPL, subprocess only' },
    { bin: 'qpdf', hint: 'apt install qpdf', license: 'Apache-2.0', optional: true },
  ],
};

const MIN_TEXT = 20; // non-whitespace chars for a page to count as having a text layer

export const samplePages = (n) => {
  const k = Math.min(5, n);
  return [...new Set(Array.from({ length: k }, (_, i) => 1 + Math.round((i * (n - 1)) / Math.max(1, k - 1))))];
};

export function recommend({ pages, encrypted, permitted, scanned, mixed, tokens }) {
  if (encrypted && !permitted) return 'text extraction is not permitted by this PDF; doc.text cannot read it';
  if (scanned) return `scanned (no text layer on sampled pages): use doc.ocr pages=1-${Math.min(3, pages)}`;
  const first = `use doc.text pages=1-${Math.min(10, pages)}`;
  const big = pages > 10 ? `; ~${tokens} tokens in total, so find content with doc.grep first` : '';
  return (mixed ? 'some sampled pages have no text layer (doc.ocr for those); otherwise ' : '') + first + big;
}

export async function run(input) {
  const f = inputFile(input.path);
  if (f.error) return f.error;
  const { info, error } = await pdfInfo(f.path);
  if (error) return error;
  const warnings = [];
  const sample = samplePages(info.pages);
  let samples = [];
  if (info.text_extraction_permitted) {
    const ex = await extractPages(f.path, sample);
    if (ex.error) return ex.error;
    samples = sample.map((page) => {
      const t = (ex.map.get(page) ?? '').trim();
      return { page, chars: t.length, has_text: t.replace(/\s/g, '').length >= MIN_TEXT };
    });
  } else warnings.push('PDF permissions forbid text extraction; text layer not probed');

  const withText = samples.filter((s) => s.has_text).length;
  const scanned = samples.length > 0 && withText === 0;
  const mixed = withText > 0 && withText < samples.length;
  const avg = samples.length ? samples.reduce((a, s) => a + s.chars, 0) / samples.length : 0;
  const tokens = estTokens('x'.repeat(Math.round(avg * info.pages)));

  let structure = { checked: false };
  if (which('qpdf')) {
    const q = await exec('qpdf', ['--check', f.path], { timeout: 30_000, maxBytes: 200_000 });
    if (q.killedBy === 'timeout') warnings.push('qpdf --check timed out; structural validity unknown');
    else if (q.code === 0 || q.code === 3 || q.code === 2) {
      structure = { checked: true, valid: q.code === 0 ? 'ok' : q.code === 3 ? 'warnings' : 'errors' };
      if (q.code !== 0) structure.detail = q.stderr.trim().slice(0, 300) || q.stdout.trim().slice(0, 300);
    } else warnings.push('qpdf --check could not run on this file; structural validity unknown');
  } else warnings.push('qpdf not installed: structural validity was not checked');

  const reasoning = !samples.length ? 'text layer not probed'
    : scanned ? `0 of ${samples.length} sampled pages have >= ${MIN_TEXT} non-whitespace chars of text`
      : `${withText} of ${samples.length} sampled pages have a text layer`;
  return ok({
    path: f.path, pages: info.pages, size_bytes: info.size_bytes ?? f.size, pdf_version: info.pdf_version,
    encrypted: info.encrypted, text_extraction_permitted: info.text_extraction_permitted,
    metadata: { title: info.title, author: info.author, producer: info.producer, creator: info.creator, created: info.created, modified: info.modified },
    sample_pages: samples, likely_scanned: scanned, likely_scanned_reasoning: reasoning, mixed_text_layer: mixed,
    est_text_tokens: { value: tokens, estimate: true, method: 'mean sampled chars x page count / 4' },
    structure, engine: 'poppler pdfinfo+pdftotext',
    recommend: recommend({ pages: info.pages, encrypted: info.encrypted, permitted: info.text_extraction_permitted, scanned, mixed, tokens }),
  }, { warnings });
}
