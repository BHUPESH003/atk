// DuckDB helpers shared by data.profile and data.query: reader SQL from a FIXED template, SQL guard. Not auto-registered.
import path from 'node:path';
import { fail, inputFile } from './run.mjs';

// Validate file + build the table-function call. The path is never escaped: single quotes/control chars are refused.
export function reader(p, delimiter) {
  const f = inputFile(p, { maxBytes: 20 * 1024 ** 3 });
  if (f.error) return { error: f.error };
  if (/['"\\\x00-\x1f\x7f]/.test(f.path)) return { error: fail('bad_input', 'path must not contain quotes, backslashes or control characters (rename or copy the file)') };
  const ext = path.extname(f.path).toLowerCase();
  let sql;
  if (ext === '.parquet') sql = `read_parquet('${f.path}')`;
  else if (['.json', '.jsonl', '.ndjson'].includes(ext)) sql = `read_json_auto('${f.path}')`;
  else if (['.csv', '.tsv', '.txt', '.tab', ''].includes(ext)) {
    let d = '';
    const dl = delimiter === 'tab' || delimiter === '\\t' ? '\t' : delimiter;
    if (dl) {
      if (dl.length !== 1 || /['"\\\n\r]/.test(dl)) return { error: fail('bad_input', 'delimiter must be one character (not a quote/backslash/newline) or "tab"') };
      d = `, delim='${dl}'`;
    } else if (ext === '.tsv') d = ", delim='\t'";
    sql = `read_csv('${f.path}', header=true, auto_detect=true${d})`;
  } else return { error: fail('unsupported', `unsupported extension ${ext || '(none)'}; expected csv, tsv, json/jsonl/ndjson, parquet`) };
  return { path: f.path, size: f.size, sql, ext };
}

export const qi = (name) => `"${String(name).replaceAll('"', '""')}"`; // identifier quoting (doubling is the correct SQL escape)

// ---- SQL guard for data.query. CONSERVATIVE FILTER, NOT A PROOF OF SAFETY. ----
export const FORBIDDEN_WORDS = new Set(('attach detach copy install load force pragma set reset call export import create drop alter insert update delete merge ' +
  'truncate vacuum checkpoint begin commit rollback transaction use prepare execute deallocate grant revoke comment analyze explain describe show summarize ' +
  'unpivot_json glob getenv current_setting query query_table read_csv read_csv_auto read_json read_json_auto read_ndjson read_parquet read_text read_blob ' +
  'sniff_csv from_csv_auto parquet_scan parquet_metadata parquet_schema parquet_file_metadata parquet_kv_metadata csv_scan json_scan which_secret ' +
  'excel_read st_read http_get http_post').split(/\s+/));
export const FORBIDDEN_PREFIXES = ['read_', 'duckdb_', 'pragma_', 'parquet_', 'sqlite_', 'postgres_', 'mysql_', 'iceberg_', 'delta_', 'load_', 'install_', 'query_', 'st_read', 'glob'];
const FILE_EXT = /\.(csv|tsv|txt|json|jsonl|ndjson|parquet|gz|zst|db|duckdb|xlsx?|sqlite)$/i;

// Returns {sql} (normalised: comments removed, one line, no trailing ';') or {error: string}.
export function guardSql(input) {
  if (typeof input !== 'string' || !input.trim()) return { error: 'sql is required' };
  if (input.length > 10_000) return { error: 'sql longer than 10000 chars' };
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f$\\]/.test(input)) return { error: 'control characters, "$" and backslashes are not allowed' };
  let out = '', i = 0, depth = 0, prev = '', ended = false;
  const s = input;
  const word = (w) => {
    const l = w.toLowerCase();
    if (FORBIDDEN_WORDS.has(l) || FORBIDDEN_PREFIXES.some((p) => l.startsWith(p)) || l.endsWith('_scan')) return `forbidden keyword/function: ${w}`;
    return null;
  };
  while (i < s.length) {
    const ch = s[i];
    if (ended && !/\s/.test(ch) && !(ch === '-' && s[i + 1] === '-') && !(ch === '/' && s[i + 1] === '*')) return { error: 'only a single statement is allowed (";" only as the final character)' };
    if (ch === '-' && s[i + 1] === '-') { while (i < s.length && s[i] !== '\n') i++; out += ' '; continue; }
    if (ch === '/' && s[i + 1] === '*') {
      const e = s.indexOf('*/', i + 2);
      if (e < 0) return { error: 'unterminated block comment' };
      if (s.slice(i + 2, e).includes('/*')) return { error: 'nested block comments are not allowed' };
      i = e + 2; out += ' '; continue;
    }
    if (ch === "'" || ch === '"') {
      let j = i + 1, body = '';
      for (;;) {
        if (j >= s.length) return { error: 'unterminated quoted string/identifier' };
        if (s[j] === ch) { if (s[j + 1] === ch) { body += ch; j += 2; continue; } break; }
        body += s[j++];
      }
      if (/[\n\r]/.test(body)) return { error: 'newlines inside quoted strings are not allowed' };
      if (ch === "'" && /^e$/i.test(prev)) return { error: 'E-strings are not allowed' };
      if (/[\\/]/.test(body) || FILE_EXT.test(body) || /^[a-z][a-z0-9+.-]*:\/\//i.test(body)) return { error: `quoted value looks like a file path or URL: ${body.slice(0, 40)}` };
      if (ch === '"') { const w = word(body); if (w) return { error: w }; }
      if (/^(from|join)$/i.test(prev)) return { error: 'table must be referenced as the bare name t (no quoted/string table names)' };
      out += s.slice(i, j + 1); i = j + 1; prev = ch === '"' ? '"' : "'"; continue;
    }
    if (ch === ';') { ended = true; i++; continue; }
    if (ch === '(') depth++;
    if (ch === ')' && --depth < 0) return { error: 'unbalanced parentheses' };
    if (/[A-Za-z_]/.test(ch)) {
      let j = i; while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
      const w = s.slice(i, j);
      if (!out.trim() && !/^(select|with)$/i.test(w)) return { error: 'only a single SELECT (or WITH ... SELECT) is allowed' };
      const bad = word(w); if (bad) return { error: bad };
      out += w; prev = w; i = j; continue;
    }
    if (!out.trim() && !/\s/.test(ch)) return { error: 'only a single SELECT (or WITH ... SELECT) is allowed' };
    out += ch === '\n' || ch === '\r' || ch === '\t' ? ' ' : ch; if (!/\s/.test(ch)) prev = ch; i++;
  }
  if (depth !== 0) return { error: 'unbalanced parentheses' };
  const sql = out.trim();
  return sql ? { sql } : { error: 'empty sql after removing comments' };
}
