// PII scanner/redactor wrapping Microsoft Presidio (MIT) through a fixed python3 script (stdin JSON only).
// Presidio is not installed where this was written: only canned-output tests ran. See docs/tools/scrub-pii.md.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ok, fail, missing, run as exec, which, inputFile, cap } from '../lib/run.mjs';
import { mask, readTextFile } from '../lib/scrub-common.mjs';
import { PII_PY } from '../lib/scrub-pii-py.mjs';

export const meta = {
  id: 'scrub.pii',
  summary: 'Detect or redact personal data (names, emails, phones, cards, IBAN, IP, SSN) in text or a file with Microsoft Presidio before it enters context',
  input: {
    text: { type: 'string', description: 'Text to analyse (or pipe via stdin)' },
    path: { type: 'string', description: 'Text file to analyse (or use text)' },
    mode: { type: 'string', description: 'scan (default, masked previews) or redact (<ENTITY_TYPE> replacement)' },
    entities: { type: 'string', description: 'Comma list, default PERSON,EMAIL_ADDRESS,PHONE_NUMBER,CREDIT_CARD,IBAN_CODE,IP_ADDRESS,US_SSN' },
    language: { type: 'string', description: 'Language code, default en' },
    min_score: { type: 'number', description: 'Minimum confidence 0-1, default 0.5' },
    max_results: { type: 'number', description: 'Max spans returned (default 200)' },
    max_chars: { type: 'number', description: 'Max chars of redacted text returned (default 20000)' },
  },
  needs: [
    { py: 'presidio_analyzer', hint: 'pip install presidio-analyzer && python -m spacy download en_core_web_lg', license: 'MIT' },
    { py: 'presidio_anonymizer', hint: 'pip install presidio-anonymizer', license: 'MIT' },
  ],
};

const DEFAULT_ENTITIES = 'PERSON,EMAIL_ADDRESS,PHONE_NUMBER,CREDIT_CARD,IBAN_CODE,IP_ADDRESS,US_SSN';
const MAX_TEXT = 1_000_000;
const TIMEOUT = 120_000;

// Pure: turn the python JSON output into a tool result. cp = code points of the source text.
export function shape(py, text, { mode, maxResults, maxChars }) {
  if (py.error === 'import') return missing(py.module, `pip install ${py.module.replace('_', '-')}`);
  if (py.error === 'model') return fail('missing_dependency', `Presidio could not load its spaCy model (${py.detail}); run: python -m spacy download en_core_web_lg`, { hint: 'python -m spacy download en_core_web_lg' });
  if (py.error || !Array.isArray(py.results)) return fail('tool_failed', `presidio script failed${py.detail ? ` (${py.detail})` : ''}`);
  const cp = [...text];
  const all = py.results
    .map((r) => ({ entity: r.entity, start: r.start, end: r.end, score: r.score }))
    .sort((a, b) => a.start - b.start || a.end - b.end || a.entity.localeCompare(b.entity));
  const spans = all.slice(0, maxResults).map((s) => (mode === 'scan' ? { ...s, preview: mask(cp.slice(s.start, s.end).join('')) } : s));
  const warnings = ['Presidio is a heuristic detector: expect false positives and misses (names especially); no guarantee of completeness'];
  let truncated = all.length > maxResults;
  if (truncated) warnings.push(`showing ${maxResults} of ${all.length} spans; raise max_results`);
  const data = { engine: `presidio-analyzer${py.version ? ' ' + py.version : ''}`, mode, total_spans: all.length, spans };
  if (mode === 'redact') {
    const c = cap(String(py.redacted ?? ''), maxChars);
    data.redacted_text = c.text;
    if (c.truncated) { truncated = true; warnings.push(`redacted_text capped at ${maxChars} chars; raise max_chars`); }
  }
  return ok(data, { warnings, truncated });
}

export async function run({ text, path: p, mode = 'scan', entities = DEFAULT_ENTITIES, language = 'en', min_score = 0.5, max_results = 200, max_chars = 20000 } = {}) {
  if (mode !== 'scan' && mode !== 'redact') return fail('bad_input', 'mode must be scan or redact');
  const ents = String(entities).split(',').map((s) => s.trim()).filter(Boolean);
  if (!ents.length || !ents.every((e) => /^[A-Z][A-Z0-9_]*$/.test(e))) return fail('bad_input', 'entities must be a comma list of UPPER_CASE names');
  if (!/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(String(language))) return fail('bad_input', 'language must look like "en"');
  const score = Number(min_score), maxR = Number(max_results), maxC = Number(max_chars);
  if (!(score >= 0 && score <= 1)) return fail('bad_input', 'min_score must be between 0 and 1');
  if (!Number.isInteger(maxR) || maxR < 1 || !Number.isInteger(maxC) || maxC < 1) return fail('bad_input', 'max_results and max_chars must be positive integers');
  const hasText = typeof text === 'string', hasPath = typeof p === 'string' && p !== '';
  if (hasText === hasPath) return fail('bad_input', 'give exactly one of text or path');

  let body = text;
  if (hasPath) {
    const f = inputFile(p, { maxBytes: MAX_TEXT });
    if (f.error) return f.error;
    try { body = readTextFile(f.path); } catch { return fail('bad_input', 'file is not readable as text'); }
  }
  if (body.length > MAX_TEXT) return fail('too_large', `text over ${MAX_TEXT} chars`);
  if (!which('python3')) return missing('python3', 'install python3 and presidio');

  const cwd = mkdtempSync(path.join(tmpdir(), 'atk-pii-')); // empty cwd so `python -c` cannot import a planted module
  try {
    const r = await exec('python3', ['-c', PII_PY], { timeout: TIMEOUT, cwd, input: JSON.stringify({ text: body, entities: ents, language, min_score: score, mode }) });
    if (r.missing) return missing('python3');
    if (r.error) return fail('tool_failed', 'could not start python3');
    if (r.killedBy === 'timeout') return fail('timeout', `presidio exceeded ${TIMEOUT / 1000}s`);
    let py;
    try { py = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { return fail('tool_failed', `python exited ${r.code} without JSON output`); }
    return shape(py, body, { mode, maxResults: maxR, maxChars: maxC });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
