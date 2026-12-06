// Bounded profile of a tabular file: shape, types, nulls, distinct, min/max, top values, small sample. Never returns the data.
import { openSync, readSync, closeSync } from 'node:fs';
import { fail, inputFile, ok, run as exec, which } from '../lib/run.mjs';
import { profileCsv, sniffDelimiter, DISTINCT_CAP } from '../lib/data-csv.mjs';
import { qi, reader } from '../lib/data-duckdb.mjs';
import path from 'node:path';

export const meta = {
  id: 'data.profile',
  summary: 'Profile a big CSV/TSV/JSON-lines/Parquet file without loading it: row count, columns, types, nulls, distinct, min/max, top values, sample',
  input: {
    path: { type: 'string', description: 'csv, tsv, json/jsonl/ndjson or parquet file' },
    max_columns: { type: 'number', description: 'Default 50' },
    sample_rows: { type: 'number', description: 'Default 5' },
    delimiter: { type: 'string', description: 'Single character or "tab"; default auto-detect' },
  },
  needs: [
    { bin: 'duckdb', hint: 'install the DuckDB CLI from duckdb.org', license: 'MIT', optional: true },
  ],
};

const NUMERIC_OR_TEMPORAL = /^(U?(TINY|SMALL|BIG|HUGE)?INT(EGER)?\d*|DOUBLE|FLOAT\d*|REAL|DECIMAL.*|DATE|TIME.*)$/i;
const trunc = (s, n = 80) => (typeof s === 'string' && s.length > n ? s.slice(0, n) + '…' : s);
const NODE_MAX = 200 * 1024 * 1024;

async function duck(sql) {
  const r = await exec('duckdb', ['-json', '-bail', '-c', sql], { timeout: 120_000, maxBytes: 10_000_000 });
  if (r.killedBy === 'timeout') return { err: fail('timeout', 'duckdb timed out') };
  if (r.error || r.code !== 0 || r.truncated) return { err: fail('tool_failed', `duckdb error: ${(r.error ?? r.stderr ?? r.stdout).trim().slice(0, 400)}`) };
  try { return { rows: r.stdout.trim() ? JSON.parse(r.stdout) : [] }; } catch { return { err: fail('tool_failed', 'could not parse duckdb output') }; }
}

async function viaDuckdb(rd, maxColumns, sampleRows) {
  const src = rd.sql;
  const d = await duck(`DESCRIBE SELECT * FROM ${src}`);
  if (d.err) return d.err;
  const all = d.rows, cols = all.slice(0, maxColumns);
  const agg = cols.flatMap((c, i) => [
    `count(${qi(c.column_name)}) AS c${i}`,
    `approx_count_distinct(${qi(c.column_name)}) AS d${i}`,
    ...(NUMERIC_OR_TEMPORAL.test(c.column_type) ? [`CAST(min(${qi(c.column_name)}) AS VARCHAR) AS lo${i}`, `CAST(max(${qi(c.column_name)}) AS VARCHAR) AS hi${i}`] : []),
  ]);
  const s = await duck(`SELECT count(*) AS n${agg.length ? ', ' + agg.join(', ') : ''} FROM ${src}`);
  if (s.err) return s.err;
  const st = s.rows[0] ?? { n: 0 };
  const n = Number(st.n);
  const columns = cols.map((c, i) => {
    const nonNull = Number(st[`c${i}`]);
    const o = { name: trunc(c.column_name), type: c.column_type, nulls: n - nonNull, null_pct: n ? Math.round(((n - nonNull) / n) * 1000) / 10 : 0, distinct: Number(st[`d${i}`]), distinct_is_approximate: true };
    if (st[`lo${i}`] !== undefined) { o.min = st[`lo${i}`]; o.max = st[`hi${i}`]; }
    return o;
  });
  const text = columns.map((c, i) => ({ c, i })).filter(({ c, i }) => /^(VARCHAR|BOOLEAN|ENUM)/i.test(cols[i].column_type) && c.distinct <= 100 && c.distinct > 0);
  if (text.length) {
    const u = text.map(({ i }) => `(SELECT ${i} AS i, CAST(${qi(cols[i].column_name)} AS VARCHAR) AS v, count(*) AS k FROM ${src} WHERE ${qi(cols[i].column_name)} IS NOT NULL GROUP BY 2 ORDER BY k DESC, v LIMIT 5)`).join(' UNION ALL ');
    const t = await duck(u);
    if (t.err) return t.err;
    for (const { c, i } of text) c.top_values = t.rows.filter((r) => r.i === i).sort((a, b) => b.k - a.k || (a.v < b.v ? -1 : 1)).map((r) => ({ value: trunc(r.v), count: Number(r.k) }));
  }
  const sm = await duck(`SELECT ${cols.length ? cols.map((c) => qi(c.column_name)).join(', ') : '*'} FROM ${src} LIMIT ${sampleRows}`);
  if (sm.err) return sm.err;
  const sample = sm.rows.map((r) => cols.map((c) => { const v = r[c.column_name]; return typeof v === 'string' ? trunc(v) : v ?? null; }));
  return { engine: 'duckdb', rows: n, total_columns: all.length, names: columns.map((c) => c.name), columns, sample };
}

export async function run({ path: p, max_columns = 50, sample_rows = 5, delimiter } = {}) {
  const mc = Math.max(1, Math.floor(Number(max_columns)) || 50), sr = Math.max(0, Math.floor(Number(sample_rows ?? 5))), warnings = [];
  const ext = path.extname(String(p ?? '')).toLowerCase();
  const wantsDuck = ['.parquet', '.json', '.jsonl', '.ndjson'].includes(ext);
  const haveDuck = !!which('duckdb');
  let data;
  if (haveDuck) {
    const rd = reader(p, delimiter);
    if (rd.error) return rd.error;
    data = await viaDuckdb(rd, mc, sr);
    if (data.ok === false) return data;
  } else {
    if (wantsDuck) return fail('missing_dependency', `duckdb is required for ${ext} files`, { binary: 'duckdb', hint: 'install the DuckDB CLI from duckdb.org' });
    if (!['.csv', '.tsv', '.txt', '.tab', ''].includes(ext)) return fail('unsupported', `unsupported extension ${ext}`);
    const f = inputFile(p, { maxBytes: NODE_MAX });
    if (f.error) return f.error;
    let d = delimiter === 'tab' || delimiter === '\\t' ? '\t' : delimiter;
    if (d && (d.length !== 1 || /["\n\r]/.test(d))) return fail('bad_input', 'delimiter must be a single character or "tab"');
    if (!d) { const b = Buffer.alloc(65536), fd = openSync(f.path, 'r'); const n = readSync(fd, b, 0, b.length, 0); closeSync(fd); d = ext === '.tsv' ? '\t' : sniffDelimiter(b.toString('utf8', 0, n)); }
    const r = await profileCsv(f.path, { delimiter: d, maxColumns: mc, sampleRows: sr });
    if (r.empty) return fail('bad_input', 'file is empty');
    data = { engine: 'node-csv', delimiter: d === '\t' ? 'tab' : d, ...r };
    warnings.push(`node-csv fallback engine (duckdb not found): distinct counts and top values are capped at ${DISTINCT_CAP} distinct values per column (distinct_is_lower_bound marks capped columns); the first row is assumed to be the header; empty string = null`);
    if (r.ragged) warnings.push(`${r.ragged} rows had a different field count than the header`);
    delete data.ragged;
  }
  if (data.total_columns > mc) warnings.push(`profiled ${mc} of ${data.total_columns} columns; raise max_columns to see more`);
  return ok(data, { warnings, truncated: data.total_columns > mc });
}
