// Read-only SQL over one data file via DuckDB, with an SQL guard, a locked-down session, and row/char caps.
// SAFETY MODEL (defence in depth, none of it individually a proof):
//  1. guardSql(): conservative token filter (single SELECT/WITH, forbidden keywords/functions/prefixes, no path-like strings).
//  2. Session: in-memory db, empty temp cwd and HOME, file exposed only as view `t`, then
//     SET allowed_paths=[file]; SET enable_external_access=false; SET lock_configuration=true  (fail closed if any setting errors).
//  3. Timeout, LIMIT wrapper, output caps.
// UNVERIFIED here (duckdb not installed): exact setting names/ordering across versions; see docs/tools/data-query.md.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fail, ok, run as exec, which } from '../lib/run.mjs';
import { guardSql, reader } from '../lib/data-duckdb.mjs';

export const meta = {
  id: 'data.query',
  summary: 'Run a read-only SQL SELECT over a CSV/TSV/JSON-lines/Parquet file (table name t) with row and size caps; use for filtering, aggregating, counting in big data files',
  input: {
    path: { type: 'string', description: 'csv, tsv, json/jsonl/ndjson or parquet file' },
    sql: { type: 'string', description: 'A single read-only SELECT (or WITH ... SELECT) over table t' },
    max_rows: { type: 'number', description: 'Default 100, hard cap 1000' },
    max_chars: { type: 'number', description: 'Default 20000' },
  },
  needs: [{ bin: 'duckdb', hint: 'install the DuckDB CLI from duckdb.org (single binary)', license: 'MIT' }],
};

export async function run({ path: p, sql, max_rows = 100, max_chars = 20000 } = {}) {
  const g = guardSql(sql);
  if (g.error) return fail('unsafe_input', `sql rejected: ${g.error}`);
  const rows = Math.min(Math.max(Math.floor(Number(max_rows)) || 100, 1), 1000);
  const chars = Math.max(Math.floor(Number(max_chars)) || 20000, 200);
  const rd = reader(p);
  if (rd.error) return rd.error;
  if (!which('duckdb')) return fail('missing_dependency', 'duckdb not found on PATH', { binary: 'duckdb', hint: 'install the DuckDB CLI from duckdb.org' });
  const tmp = mkdtempSync(path.join(tmpdir(), 'atk-duck-'));
  try {
    const stmts = [
      "SET memory_limit='2GB'",
      'SET autoinstall_known_extensions=false',
      'SET autoload_known_extensions=false',
      `CREATE VIEW t AS SELECT * FROM ${rd.sql}`,
      `SET allowed_paths=['${rd.path}']`,
      'SET enable_external_access=false',
      'SET lock_configuration=true',
      `SELECT * FROM (${g.sql}) AS q LIMIT ${rows + 1}`,
    ];
    const r = await exec('duckdb', ['-json', '-bail', ...stmts.flatMap((s) => ['-c', s])], {
      timeout: 30_000, maxBytes: 10_000_000, cwd: tmp, env: { PATH: process.env.PATH, HOME: tmp },
    });
    if (r.killedBy === 'timeout') return fail('timeout', 'query exceeded 30 s');
    if (r.truncated) return fail('too_large', 'result cells too large; select fewer or shorter columns');
    if (r.error) return fail('tool_failed', r.error);
    if (r.code !== 0) return fail('tool_failed', `duckdb error: ${(r.stderr || r.stdout).trim().slice(0, 500)}`);
    let all;
    try { all = r.stdout.trim() ? JSON.parse(r.stdout) : []; } catch { return fail('tool_failed', 'could not parse duckdb output'); }
    let truncated = all.length > rows;
    let out = all.slice(0, rows);
    while (out.length && JSON.stringify(out).length > chars) { out = out.slice(0, Math.max(0, Math.floor(out.length * 0.8) - 1)); truncated = true; }
    const warnings = truncated ? [`truncated to ${out.length} rows; add LIMIT/WHERE/aggregation or raise max_rows (cap 1000) / max_chars`] : [];
    return ok({ engine: 'duckdb', columns: out[0] ? Object.keys(out[0]) : [], row_count: out.length, rows: out }, { warnings, truncated });
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
