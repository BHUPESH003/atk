// Find text in a PDF and return page/line/snippet hits instead of dumping pages.
import { ok, fail, inputFile } from '../lib/run.mjs';
import { pdfInfo, extractPages, parseRanges } from '../lib/pdf-common.mjs';

export const meta = {
  id: 'doc.grep',
  summary: 'Search a PDF for a literal string or regex; returns page, line and snippet per hit with a hit cap',
  input: {
    path: { type: 'string', description: 'PDF file path' },
    pattern: { type: 'string', description: 'text to find (literal unless regex=true)' },
    regex: { type: 'boolean', description: 'treat pattern as a JavaScript regex (heuristic ReDoS guard)' },
    ignore_case: { type: 'boolean', description: 'case-insensitive' },
    context: { type: 'number', description: 'chars of context each side of a hit (default 80)' },
    max_hits: { type: 'number', description: 'hits returned (default 50); total is still counted' },
    pages: { type: 'string', description: 'default "1-500"' },
  },
  needs: [
    { bin: 'pdfinfo', hint: 'apt install poppler-utils', license: 'GPL, subprocess only' },
    { bin: 'pdftotext', hint: 'apt install poppler-utils', license: 'GPL, subprocess only' },
  ],
};

const MAX_PATTERN = 200, MAX_TEXT = 5_000_000, MAX_LINE = 20_000;

// Heuristic only: rejects a quantified group that itself contains an unbounded quantifier, e.g. (a+)+ (a*)* (.+)* (a+){2,}.
// It does NOT catch every catastrophic pattern (e.g. overlapping alternation (a|a)*). Total text and line length are capped too.
export const nestedQuantifier = (p) => /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d*,\d*\})/.test(p) || /\((?:[^()\\]|\\.)*\{\d*,\}(?:[^()\\]|\\.)*\)\s*(?:[+*]|\{)/.test(p);

const toBool = (v) => v === true || v === 'true';

export async function run(input) {
  const f = inputFile(input.path);
  if (f.error) return f.error;
  const pat = input.pattern;
  if (typeof pat !== 'string' || !pat) return fail('bad_input', 'pattern is required');
  const isRe = toBool(input.regex), ic = toBool(input.ignore_case);
  const ctx = input.context === undefined ? 80 : Number(input.context);
  const maxHits = input.max_hits === undefined ? 50 : Number(input.max_hits);
  if (!Number.isInteger(ctx) || ctx < 0 || ctx > 1000) return fail('bad_input', 'context must be an integer 0-1000');
  if (!Number.isInteger(maxHits) || maxHits < 1 || maxHits > 1000) return fail('bad_input', 'max_hits must be an integer 1-1000');
  let re;
  if (isRe) {
    if (pat.length > MAX_PATTERN) return fail('unsafe_input', `regex longer than ${MAX_PATTERN} chars`);
    if (nestedQuantifier(pat)) return fail('unsafe_input', 'regex has nested unbounded quantifiers (possible ReDoS); simplify it or use a literal');
    try { re = new RegExp(pat, ic ? 'gi' : 'g'); } catch (e) { return fail('bad_input', `invalid regex: ${e.message}`); }
  } else re = new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), ic ? 'gi' : 'g');

  const { info, error } = await pdfInfo(f.path);
  if (error) return error;
  if (!info.text_extraction_permitted) return fail('unsupported', 'PDF permissions forbid text extraction', { encrypted: true });
  const pr = parseRanges(input.pages ?? '1-500', info.pages);
  if (pr.error) return fail('bad_input', pr.error);
  const warnings = [...pr.warnings];
  let pages = pr.pages;
  if (pages.length > 500) { warnings.push('limited to the first 500 requested pages'); pages = pages.slice(0, 500); }
  const ex = await extractPages(f.path, pages, { maxBytes: MAX_TEXT * 2 });
  if (ex.error) return ex.error;

  const hits = [];
  let total = 0, searched = 0, capped = ex.truncated;
  scan: for (const page of pages) {
    const lines = (ex.map.get(page) ?? '').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      searched += line.length + 1;
      if (searched > MAX_TEXT) { capped = true; break scan; }
      if (!line.trim()) continue;
      if (line.length > MAX_LINE) { warnings.push(`page ${page} line ${i + 1} longer than ${MAX_LINE} chars was skipped`); continue; }
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(line))) {
        if (m[0] === '') { re.lastIndex++; continue; }
        total++;
        if (hits.length < maxHits) {
          const s = Math.max(0, m.index - ctx), e = Math.min(line.length, m.index + m[0].length + ctx);
          hits.push({ page, line: i + 1, snippet: (s > 0 ? '…' : '') + line.slice(s, e) + (e < line.length ? '…' : '') });
        }
      }
    }
  }
  if (capped) warnings.push(`searched text capped at ${MAX_TEXT} chars; hit total is partial. Narrow with pages=`);
  const truncated = capped || total > hits.length;
  if (total > hits.length) warnings.push(`${total - hits.length} more hits not returned; raise max_hits or narrow pages`);
  return ok({
    pattern: pat, mode: isRe ? 'regex' : 'literal', pages_searched: pages.length, hits, total_hits: total,
    note: 'matches are per line; a phrase wrapped across lines is not found', engine: 'poppler pdftotext',
  }, { warnings, truncated });
}
