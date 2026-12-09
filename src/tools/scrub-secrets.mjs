// Secret scanner/redactor wrapping gitleaks (MIT, subprocess). Never emits a full secret.
// Real-binary behaviour is UNVERIFIED (gitleaks not installed where this was written); see docs/tools/scrub-secrets.md.
import { mkdtempSync, writeFileSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ok, fail, missing, run as exec, which, inputFile, cap } from '../lib/run.mjs';
import { mask, redactSpans, safeStderr } from '../lib/scrub-common.mjs';

export const meta = {
  id: 'scrub.secrets',
  summary: 'Scan files, directories or text for secrets (API keys, tokens, private keys) with gitleaks, or redact them from text before it enters context',
  input: {
    path: { type: 'string', description: 'File or directory to scan (or use text)' },
    text: { type: 'string', description: 'Text to scan (or pipe via stdin)' },
    mode: { type: 'string', description: 'scan (default) or redact (text or a single file only)' },
    max_findings: { type: 'number', description: 'Max findings returned (default 100)' },
    max_chars: { type: 'number', description: 'Max chars of redacted text returned (default 20000)' },
  },
  needs: [{ bin: 'gitleaks', hint: 'install gitleaks v8+ (https://github.com/gitleaks/gitleaks)', license: 'MIT' }],
};

const MAX_TEXT = 5_000_000;
const TIMEOUT = 120_000;

export const parseVersion = (s) => {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(s ?? '');
  return m ? m.slice(1).map(Number) : null;
};
export const hasDirCmd = ([maj, min]) => maj > 8 || (maj === 8 && min >= 19);

// Argument list for gitleaks. target is an absolute path (never starts with '-').
export function buildArgs(version, target, reportPath) {
  const common = ['--report-format', 'json', '--report-path', reportPath, '--no-banner', '--redact', '--exit-code', '2'];
  return hasDirCmd(version)
    ? ['dir', ...common, target]
    : ['detect', '--no-git', ...common, `--source=${target}`];
}

// Line/column -> offset (see note below on real gitleaks behaviour).
// (8.30.1, checked in Docker) reports both columns +1 (it counts the preceding newline). Corrected below.
function lineStarts(text) {
  const st = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') st.push(i + 1);
  return st;
}
function spanOf(f, text, starts, widen) {
  const s = starts[Math.max(0, (f.StartLine ?? 1) - 1)] ?? 0;
  const e = starts[Math.max(0, (f.EndLine ?? f.StartLine ?? 1) - 1)] ?? s;
  const sc = (f.StartColumn ?? 1) - ((f.StartLine ?? 1) > 1 ? 1 : 0), ec = (f.EndColumn ?? 0) - ((f.EndLine ?? f.StartLine ?? 1) > 1 ? 1 : 0);
  let start = s + Math.max(0, sc - 1), end = e + ec;
  if (widen) { start = Math.max(0, start - 1); end += 1; } // redact errs on the side of over-redacting
  return { start: Math.min(start, text.length), end: Math.min(Math.max(end, start), text.length) };
}

// Turn a gitleaks JSON report into findings. `getText(file)` supplies source for previews/spans (may return null).
export function parseReport(json, getText, label = (f) => f.File) {
  let arr;
  try { arr = JSON.parse(json || '[]'); } catch { return null; }
  if (!Array.isArray(arr)) return null;
  const cache = new Map();
  const out = arr.map((f) => {
    const file = label(f);
    if (!cache.has(f.File)) cache.set(f.File, getText(f.File));
    const text = cache.get(f.File);
    let preview = null;
    if (text != null) { const { start, end } = spanOf(f, text, lineStarts(text), false); preview = mask(text.slice(start, end)); }
    return {
      rule: f.RuleID, description: f.Description, file, line: f.StartLine, end_line: f.EndLine,
      column: f.StartColumn, end_column: f.EndColumn, ...(f.Entropy ? { entropy: f.Entropy } : {}), preview,
    };
  });
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column || String(a.rule).localeCompare(String(b.rule)));
}

export async function run({ path: p, text, mode = 'scan', max_findings = 100, max_chars = 20000 } = {}) {
  if (mode !== 'scan' && mode !== 'redact') return fail('bad_input', 'mode must be scan or redact');
  const maxF = Number(max_findings), maxC = Number(max_chars);
  if (!Number.isInteger(maxF) || maxF < 1) return fail('bad_input', 'max_findings must be a positive integer');
  if (!Number.isInteger(maxC) || maxC < 1) return fail('bad_input', 'max_chars must be a positive integer');
  const hasText = typeof text === 'string', hasPath = typeof p === 'string' && p !== '';
  if (hasText === hasPath) return fail('bad_input', 'give exactly one of path or text');
  if (!which('gitleaks')) return missing('gitleaks', 'install gitleaks v8+ (https://github.com/gitleaks/gitleaks)');

  let abs, isDir = false, src = null; // src = text of the single input (text or file)
  if (hasText) {
    if (Buffer.byteLength(text) > MAX_TEXT) return fail('too_large', `text over ${MAX_TEXT} bytes`);
    src = text;
  } else {
    abs = path.resolve(p);
    let st; try { st = statSync(abs); } catch { return fail('not_found', `no such path: ${p}`); }
    isDir = st.isDirectory();
    if (!isDir) {
      const f = inputFile(p, { maxBytes: MAX_TEXT });
      if (f.error) return f.error;
      src = readFileSync(abs, 'utf8');
    } else if (mode === 'redact') {
      // still scan, but only findings can be returned
    }
  }

  const v = await exec('gitleaks', ['version'], { timeout: 15_000 });
  const version = parseVersion(v.stdout);
  if (!version) return fail('tool_failed', `could not parse gitleaks version from: ${safeStderr(v.stdout || v.stderr, 200)}`);

  const dir = mkdtempSync(path.join(tmpdir(), 'atk-secrets-'));
  try {
    const report = path.join(dir, 'report.json');
    let target = abs;
    if (hasText) { target = path.join(dir, 'input.txt'); writeFileSync(target, text, { mode: 0o600 }); }
    const args = buildArgs(version, target, report);
    const r = await exec('gitleaks', args, { timeout: TIMEOUT, maxBytes: 1_000_000 });
    if (r.missing) return missing('gitleaks');
    if (r.error) return fail('tool_failed', safeStderr(r.error));
    if (r.killedBy === 'timeout') return fail('timeout', `gitleaks exceeded ${TIMEOUT / 1000}s`);
    // exit 0 = clean, 2 = leaks found (we set --exit-code 2); anything else (incl. rejected flags) is a failure
    if (r.code !== 0 && r.code !== 2) {
      return fail('tool_failed', `gitleaks exited ${r.code} (version ${version.join('.')}, args: ${args.slice(0, -1).join(' ')} <target>): ${safeStderr(r.stderr)}`);
    }
    let raw = '[]';
    try { raw = readFileSync(report, 'utf8'); } catch { if (r.code === 2) return fail('tool_failed', 'gitleaks reported leaks but wrote no report'); }

    const readSrc = (file) => {
      if (src != null) return src;
      try {
        const fa = path.resolve(file);
        if (!fa.startsWith(abs + path.sep)) return null;
        return statSync(fa).size <= MAX_TEXT ? readFileSync(fa, 'utf8') : null;
      } catch { return null; }
    };
    const label = (f) => (hasText ? '<text>' : isDir ? path.relative(abs, path.resolve(f.File)) : p);
    const all = parseReport(raw, readSrc, label);
    if (!all) return fail('tool_failed', 'gitleaks report was not a JSON array');
    const findings = all.slice(0, maxF);
    const warnings = [];
    let truncated = all.length > maxF;
    if (truncated) warnings.push(`showing ${maxF} of ${all.length} findings; raise max_findings`);
    const data = { engine: `gitleaks ${version.join('.')}`, mode, total_findings: all.length, findings };

    if (mode === 'redact') {
      if (isDir) warnings.push('redact on a directory returns findings only; pass a single file or text to get redacted text');
      else {
        const rep = JSON.parse(raw);
        const starts = lineStarts(src);
        const spans = rep.map((f) => spanOf(f, src, starts, false));
        const red = redactSpans(src, rep.map((f, i) => ({ ...spans[i], rule: f.RuleID })), (s) => `[REDACTED:${s.rule}]`);
        const c = cap(red, maxC);
        data.redacted_text = c.text;
        if (c.truncated) { truncated = true; warnings.push(`redacted_text capped at ${maxC} chars; raise max_chars`); }
        warnings.push('redaction is best-effort: a scrubber gives no guarantee of completeness; review before sharing');
      }
    }
    return ok(data, { warnings, truncated });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
