import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { which } from '../src/lib/run.mjs';
import { guardSql } from '../src/lib/data-duckdb.mjs';
import { streamCsv } from '../src/lib/data-csv.mjs';
import { run as profile } from '../src/tools/data-profile.mjs';
import { run as query } from '../src/tools/data-query.mjs';

const mk = () => mkdtempSync(path.join(tmpdir(), 'atk-data-'));
const haveDuck = !!which('duckdb');
const withPath = async (p, fn) => { const old = process.env.PATH; process.env.PATH = p; try { return await fn(); } finally { process.env.PATH = old; } };
// fake duckdb: logs argv (one arg per line, NUL-free) and prints canned JSON chosen by the SQL
function fakeDuck(dir, rules) {
  const script = `#!/bin/bash\nprintf '%s\\n' "$@" > "${dir}/argv.txt"\nall="$*"\n` +
    rules.map(([pat, out]) => `if [[ "$all" == *'${pat}'* ]]; then printf '%s' '${out}'; exit 0; fi\n`).join('') + 'exit 0\n';
  const f = path.join(dir, 'duckdb'); writeFileSync(f, script); chmodSync(f, 0o755);
}

test('streamCsv: quotes, embedded newlines, CRLF, BOM, no trailing newline, chunk-boundary quotes', async () => {
  const d = mk(), f = path.join(d, 'a.csv');
  writeFileSync(f, '﻿a,b\r\n"x,1","he said ""hi"""\r\n"multi\nline",2\r\n,');
  const rows = []; await streamCsv(f, ',', (r) => rows.push(r));
  assert.deepEqual(rows, [['a', 'b'], ['x,1', 'he said "hi"'], ['multi\nline', '2'], ['', '']]);
  rmSync(d, { recursive: true, force: true });
});

test('streamCsv: escaped quote split across stream chunks', async () => {
  const d = mk(), f = path.join(d, 'b.csv');
  // big quoted field so a `""` pair is likely to straddle a 64 KiB chunk boundary at some offset
  for (const pad of [65534, 65535, 65536]) {
    writeFileSync(f, `h\n"${'x'.repeat(pad)}""y"\n`);
    const rows = []; await streamCsv(f, ',', (r) => rows.push(r));
    assert.equal(rows[1][0], 'x'.repeat(pad) + '"y');
  }
  rmSync(d, { recursive: true, force: true });
});

test('profile (node-csv): types, nulls, min/max, top values, sample, truncation of long values', { skip: haveDuck && 'duckdb present: node engine not selected' }, async () => {
  const d = mk(), f = path.join(d, 'p.csv');
  const long = 'z'.repeat(300);
  writeFileSync(f, `id,city,score,day,flag,note\n1,Pune,1.5,2024-01-02,true,\n2,Pune,2,2024-03-04,false,"a\nb"\n3,Delhi,,2024-02-01,true,${long}\n`);
  const r = await profile({ path: f, sample_rows: 2 });
  assert.equal(r.ok, true);
  assert.equal(r.data.engine, 'node-csv'); assert.equal(r.data.rows, 3);
  const c = Object.fromEntries(r.data.columns.map((x) => [x.name, x]));
  assert.equal(c.id.type, 'integer'); assert.equal(c.score.type, 'double'); assert.equal(c.score.nulls, 1);
  assert.equal(c.score.min, 1.5); assert.equal(c.score.max, 2);
  assert.equal(c.day.type, 'date'); assert.equal(c.day.min, '2024-01-02'); assert.equal(c.flag.type, 'boolean');
  assert.deepEqual(c.city.top_values, [{ value: 'Pune', count: 2 }, { value: 'Delhi', count: 1 }]);
  assert.equal(c.note.nulls, 1);
  assert.equal(r.data.sample.length, 2);
  assert.ok(r.warnings.join().includes('capped'));
  assert.ok(r.data.columns.find((x) => x.name === 'note').top_values.every((t) => t.value.length <= 81));
  rmSync(d, { recursive: true, force: true });
});

test('profile (node-csv): tsv auto-detect, max_columns, ragged rows', { skip: haveDuck && 'duckdb present' }, async () => {
  const d = mk(), f = path.join(d, 'p.tsv');
  writeFileSync(f, 'a\tb\tc\n1\t2\t3\n4\t5\n');
  const r = await profile({ path: f, max_columns: 2 });
  assert.equal(r.data.delimiter, 'tab'); assert.equal(r.data.columns.length, 2); assert.equal(r.truncated, true);
  assert.ok(r.warnings.some((w) => /different field count/.test(w)));
  assert.ok(r.warnings.some((w) => /profiled 2 of 3/.test(w)));
  rmSync(d, { recursive: true, force: true });
});

test('profile: bad input, missing file, parquet needs duckdb, unsupported ext', async () => {
  const d = mk(), pq = path.join(d, 'x.parquet'), e = path.join(d, 'e.csv'), z = path.join(d, 'x.bin');
  writeFileSync(pq, 'x'); writeFileSync(e, ''); writeFileSync(z, 'x');
  assert.equal((await profile({})).error.code, 'bad_input');
  await withPath(d, async () => {
    assert.equal((await profile({ path: path.join(d, 'nope.csv') })).error.code, 'not_found');
    assert.equal((await profile({ path: pq })).error.code, 'missing_dependency');
    assert.equal((await profile({ path: z })).error.code, 'unsupported');
    assert.equal((await profile({ path: e })).error.code, 'bad_input');
  });
  rmSync(d, { recursive: true, force: true });
});

test('profile (duckdb path, canned output): assembles columns, approximate flag, top values, sample', async () => {
  const d = mk(), f = path.join(d, 'q.csv'); writeFileSync(f, 'id,city\n1,a\n');
  fakeDuck(d, [
    ['DESCRIBE', '[{"column_name":"id","column_type":"BIGINT"},{"column_name":"city","column_type":"VARCHAR"}]'],
    ['approx_count_distinct', '[{"n":1000,"c0":1000,"d0":990,"lo0":"1","hi0":"1000","c1":900,"d1":2}]'],
    ['GROUP BY', '[{"i":1,"v":"a","k":600},{"i":1,"v":"b","k":300}]'],
    ['LIMIT 5', '[{"id":1,"city":"a"}]'],
  ]);
  const r = await withPath(d + ':' + process.env.PATH, () => profile({ path: f }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.engine, 'duckdb'); assert.equal(r.data.rows, 1000);
  assert.equal(r.data.columns[0].distinct_is_approximate, true); assert.equal(r.data.columns[0].max, '1000');
  assert.equal(r.data.columns[1].nulls, 100); assert.deepEqual(r.data.columns[1].top_values[0], { value: 'a', count: 600 });
  assert.deepEqual(r.data.sample, [[1, 'a']]);
  rmSync(d, { recursive: true, force: true });
});

test('profile refuses paths with single quotes (duckdb engine)', async () => {
  const d = mk(), f = path.join(d, "it's.csv"); writeFileSync(f, 'a\n1\n');
  fakeDuck(d, []);
  const r = await withPath(d + ':' + process.env.PATH, () => profile({ path: f }));
  assert.equal(r.error.code, 'bad_input');
  rmSync(d, { recursive: true, force: true });
});

// ---- data.query ----
const bad = [
  'ATTACH \'x.db\'', 'COPY t TO \'/tmp/x\'', 'INSTALL httpfs', 'LOAD httpfs', 'PRAGMA database_list', 'SET enable_external_access=true',
  'CALL pragma_version()', 'EXPORT DATABASE \'x\'', 'SELECT * FROM read_csv(\'/etc/passwd\')', 'SELECT * FROM READ_TEXT(\'x\')',
  'SELECT * FROM glob(\'*\')', 'SELECT 1; SELECT 2', 'SELECT 1; ATTACH \'x\'', 'DROP TABLE t', 'CREATE TABLE x AS SELECT 1', 'INSERT INTO t VALUES (1)',
  "SELECT * FROM '/etc/passwd'", 'SELECT * FROM "/etc/passwd"', "SELECT * FROM 'x'", "SELECT * FROM t, 'y.csv'", 'SELECT * FROM "read_csv"(\'x\')',
  'SELECT * FROM duckdb_settings()', 'SELECT * FROM query(\'ATTACH 1\')', 'SELECT 1 /* /* */ ATTACH x */', "SELECT E'\\x'", 'SELECT $$x$$',
  'SELECT 1) ; ATTACH x --', 'SELECT (1', 'SELECT * FROM parquet_scan(\'x\')', 'SELECT * FROM sniff_csv(\'x\')', 'SELECT getenv(\'HOME\')',
  '.shell id', '(SELECT 1)', '', 'SELECT 1 /* unterminated', 'SELECT \'abc', 'SELECT 1;;',
  'SELECT * FROM t WHERE a = \'a\nATTACH\'', 'SELECT * FROM t WHERE a = \'http://x\'',
];
test('guardSql rejects hostile / non-SELECT statements', () => {
  for (const s of bad) assert.ok(guardSql(s).error, `should reject: ${JSON.stringify(s)}`);
});

test('guardSql accepts ordinary read-only queries and normalises them', () => {
  for (const s of ['SELECT * FROM t', 'select city, count(*) c from t group by 1 order by 2 desc limit 5;', 'WITH x AS (SELECT * FROM t) SELECT count(*) FROM x',
    "SELECT * FROM t WHERE name LIKE '%it''s%' AND d > DATE '2024-01-01'", 'SELECT 1 -- trailing comment', 'SELECT /* c */ "weird col" FROM t', 'SELECT a FROM t;  -- done\n'])
    assert.ok(guardSql(s).sql, `should accept: ${s}`);
  assert.equal(guardSql('SELECT 1 -- c\n, 2 FROM t;').sql, 'SELECT 1   , 2 FROM t');
  assert.ok(!guardSql('SELECT a\nFROM t').sql.includes('\n'));
});

test('query: missing duckdb, bad input, unsafe sql', async () => {
  const d = mk(), f = path.join(d, 'a.csv'); writeFileSync(f, 'a\n1\n');
  assert.equal((await query({ path: f, sql: 'ATTACH x' })).error.code, 'unsafe_input');
  assert.equal((await query({ path: f })).error.code, 'unsafe_input');
  await withPath(d, async () => {
    assert.equal((await query({ path: f, sql: 'SELECT * FROM t' })).error.code, 'missing_dependency');
    assert.equal((await query({ path: path.join(d, 'no.csv'), sql: 'SELECT 1' })).error.code, 'not_found');
  });
  rmSync(d, { recursive: true, force: true });
});

test('query (canned duckdb): lockdown statements precede the user query, rows capped, truncation flagged', async () => {
  const d = mk(), f = path.join(d, 'a.csv'); writeFileSync(f, 'a\n1\n');
  const rows = Array.from({ length: 6 }, (_, i) => ({ a: i, s: 'x'.repeat(100) }));
  fakeDuck(d, [['SELECT * FROM (', JSON.stringify(rows)]]);
  const r = await withPath(d + ':' + process.env.PATH, () => query({ path: f, sql: 'SELECT a, s FROM t', max_rows: 5 }));
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.data.row_count, 5); assert.equal(r.truncated, true);
  const argv = readFileSync(path.join(d, 'argv.txt'), 'utf8').split('\n');
  const i = (s) => argv.findIndex((a) => a.startsWith(s));
  assert.ok(i('CREATE VIEW t') < i('SET allowed_paths') && i('SET allowed_paths') < i('SET enable_external_access=false') && i('SET enable_external_access=false') < i('SET lock_configuration=true') && i('SET lock_configuration=true') < i('SELECT * FROM (SELECT a, s FROM t) AS q LIMIT 6'));
  const c = await withPath(d + ':' + process.env.PATH, () => query({ path: f, sql: 'SELECT a, s FROM t', max_chars: 400 }));
  assert.equal(c.truncated, true); assert.ok(JSON.stringify(c.data.rows).length <= 400);
  const h = await withPath(d + ':' + process.env.PATH, () => query({ path: f, sql: 'SELECT 1', max_rows: 99999 }));
  assert.match(readFileSync(path.join(d, 'argv.txt'), 'utf8'), /LIMIT 1001/); assert.equal(h.ok, true);
  rmSync(d, { recursive: true, force: true });
});

test('query (canned duckdb): engine error -> tool_failed', async () => {
  const d = mk(), f = path.join(d, 'a.csv'); writeFileSync(f, 'a\n1\n');
  writeFileSync(path.join(d, 'duckdb'), '#!/bin/bash\necho "Parser Error: boom" >&2\nexit 1\n'); chmodSync(path.join(d, 'duckdb'), 0o755);
  const r = await withPath(d + ':' + process.env.PATH, () => query({ path: f, sql: 'SELECT 1' }));
  assert.equal(r.error.code, 'tool_failed'); assert.match(r.error.message, /boom/);
  rmSync(d, { recursive: true, force: true });
});

test('real duckdb (only if installed)', { skip: !haveDuck && 'duckdb not installed' }, async () => {
  const d = mk(), f = path.join(d, 'a.csv'); writeFileSync(f, 'a,b\n1,x\n2,y\n3,x\n');
  const r = await query({ path: f, sql: 'SELECT b, count(*) AS n FROM t GROUP BY b ORDER BY b' });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(r.data.rows.map((x) => Number(x.n)), [2, 1]);
  assert.equal((await profile({ path: f })).data.rows, 3);
  rmSync(d, { recursive: true, force: true });
});
