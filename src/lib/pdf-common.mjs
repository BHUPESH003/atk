// Shared helpers for the doc.* PDF tools: strict page ranges, pdfinfo parsing, per-page pdftotext.
// poppler is GPL: only ever run as a subprocess (never linked). Paths passed are absolute (from inputFile), so they
// cannot be mistaken for options.
import { run, missing, fail } from './run.mjs';

const HINT = 'apt install poppler-utils';

// Strict "1-3,7" parser. Rejects 0, descending ranges, junk. Ranges past `pageCount` are clamped (warning);
// ranges entirely past it are skipped (warning). Returns {pages:number[], warnings} or {error}.
export function parseRanges(spec, pageCount = null, hardMax = 100000) {
  if (typeof spec !== 'string' || !spec.trim()) return { error: 'pages is empty' };
  const limit = pageCount ?? hardMax, warnings = [], set = new Set();
  for (const tok of spec.split(',')) {
    const t = tok.trim();
    const m = /^(\d{1,7})(?:-(\d{1,7}))?$/.exec(t);
    if (!m) return { error: `bad page range "${t}" (use e.g. "1-3,7")` };
    const a = Number(m[1]);
    let b = m[2] === undefined ? a : Number(m[2]);
    if (a < 1 || b < 1) return { error: `pages are 1-based, got "${t}"` };
    if (b < a) return { error: `descending range "${t}"` };
    if (a > limit) { warnings.push(`range "${t}" is beyond the page count (${limit}); skipped`); continue; }
    if (b > limit) { warnings.push(`range "${t}" clamped to ${limit}`); b = limit; }
    for (let i = a; i <= b; i++) set.add(i);
  }
  if (!set.size) return { error: `no valid pages (document has ${limit} pages)` };
  return { pages: [...set].sort((x, y) => x - y), warnings };
}

// [1,2,3,7] -> "1-3,7"
export function rangeString(pages) {
  const out = [];
  for (let i = 0; i < pages.length;) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    out.push(j > i ? `${pages[i]}-${pages[j]}` : `${pages[i]}`);
    i = j + 1;
  }
  return out.join(',');
}

export function parsePdfInfo(stdout) {
  const kv = {};
  for (const line of stdout.split('\n')) {
    const m = /^([A-Za-z][A-Za-z0-9 ]*?):\s*(.*)$/.exec(line);
    if (m && !(m[1] in kv)) kv[m[1]] = m[2].trim();
  }
  const enc = kv.Encrypted ?? 'no';
  const encrypted = /^yes/i.test(enc);
  const copy = /copy:(yes|no)/.exec(enc)?.[1];
  const d = {
    pages: Number.parseInt(kv.Pages, 10) || 0,
    size_bytes: Number.parseInt(kv['File size'], 10) || null,
    pdf_version: kv['PDF version'] ?? null,
    encrypted,
    text_extraction_permitted: encrypted ? copy !== 'no' : true,
    title: kv.Title ?? null, author: kv.Author ?? null, producer: kv.Producer ?? null, creator: kv.Creator ?? null,
    created: kv.CreationDate ?? null, modified: kv.ModDate ?? null,
  };
  return d;
}

export const needsPassword = () => fail('unsupported', 'PDF needs a password (password input is deliberately not supported; decrypt it yourself first)', { encrypted: true });

// Map a failed poppler run to a structured error.
function popplerFail(bin, r) {
  if (r.missing) return missing(bin, HINT);
  if (r.error) return fail('tool_failed', `${bin}: ${r.error}`);
  if (r.killedBy === 'timeout') return fail('timeout', `${bin} timed out`);
  if (/incorrect password/i.test(r.stderr)) return needsPassword();
  if (/copying of text.*not allowed/i.test(r.stderr)) return fail('unsupported', 'PDF permissions forbid text extraction', { encrypted: true });
  return fail('tool_failed', `${bin} could not read the file (corrupt or not a PDF)`, { detail: r.stderr.trim().slice(0, 300) });
}

export async function pdfInfo(p) {
  const r = await run('pdfinfo', ['-enc', 'UTF-8', p], { timeout: 20_000, maxBytes: 1_000_000 });
  if (r.missing || r.error || r.killedBy === 'timeout' || r.code !== 0) return { error: popplerFail('pdfinfo', r) };
  const info = parsePdfInfo(r.stdout);
  if (!info.pages) return { error: fail('tool_failed', 'pdfinfo reported no pages (corrupt PDF?)', { detail: r.stderr.trim().slice(0, 300) }) };
  return { info };
}

// Text of the given sorted page numbers. One pdftotext call per contiguous run. Returns {map: Map(page->text), truncated}
// or {error}. truncated = a run hit maxBytes (text is cut).
export async function extractPages(p, pages, { layout = false, maxBytes = 20_000_000 } = {}) {
  const map = new Map();
  let truncated = false;
  for (let i = 0; i < pages.length;) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    const a = pages[i], b = pages[j];
    const args = ['-f', String(a), '-l', String(b), '-enc', 'UTF-8', ...(layout ? ['-layout'] : []), p, '-'];
    const r = await run('pdftotext', args, { timeout: 60_000, maxBytes });
    if (r.truncated) truncated = true;
    else if (r.missing || r.error || r.killedBy === 'timeout' || r.code !== 0) return { error: popplerFail('pdftotext', r) };
    const parts = r.stdout.split('\f');
    for (let k = 0; k <= b - a; k++) map.set(a + k, parts[k] ?? '');
    i = j + 1;
  }
  return { map, truncated };
}
