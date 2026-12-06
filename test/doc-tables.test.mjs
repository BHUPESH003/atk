// pdfplumber is NOT installed in the dev environment: these tests use a stub python3 that prints canned JSON. They verify
// request building, response mapping and error mapping, not table detection itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run, SCRIPT } from '../src/tools/doc-tables.mjs';
import { makePdf, writeFake, withPath } from '../src/lib/pdf-fixtures.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'atk-tables-'));
const bin = path.join(dir, 'bin'); await import('node:fs').then((f) => f.mkdirSync(bin));
const pdf = path.join(dir, 't.pdf');
writeFileSync(pdf, makePdf([['x']]));
const stubbed = (script, input) => { writeFake(bin, 'python3', script); return withPath(`${bin}${path.delimiter}${process.env.PATH}`, () => run(input)); };

test('script is a fixed constant with no interpolation hooks', () => {
  assert.ok(!SCRIPT.includes('${')); assert.match(SCRIPT, /json\.load\(sys\.stdin\)/);
});

test('bad input and missing file', async () => {
  assert.equal((await run({})).error.code, 'bad_input');
  assert.equal((await run({ path: path.join(dir, 'x.pdf') })).error.code, 'not_found');
  assert.equal((await run({ path: pdf, pages: '0' })).error.code, 'bad_input');
  assert.equal((await run({ path: pdf, max_rows: 0 })).error.code, 'bad_input');
});

test('canned success: request goes via stdin, response mapped', async () => {
  const canned = JSON.stringify({ tables: [{ page: 2, index: 0, n_rows: 2, n_cols: 2, rows: [['a', 'b'], ['1', '2']] }], skipped_pages: [9], table_cap_hit: false, row_cap_hit: false, page_count: 3, version: '0.11.11' });
  const echo = path.join(dir, 'stdin.json');
  const r = await stubbed(`cat > '${echo}'\necho '${canned}'`, { path: pdf, pages: '2,9' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.tables[0].rows, [['a', 'b'], ['1', '2']]);
  assert.equal(r.data.engine, 'pdfplumber 0.11.11');
  assert.ok(r.warnings.some((w) => /skipped: 9/.test(w)));
  assert.ok(r.warnings.some((w) => /quality varies/.test(w)));
  const req = JSON.parse(readFileSync(echo, 'utf8'));
  assert.deepEqual(req.pages, [2, 9]); assert.equal(req.max_tables, 20); assert.equal(req.max_rows, 200); assert.equal(req.path, pdf);
});

test('canned truncation flags', async () => {
  const canned = JSON.stringify({ tables: [], skipped_pages: [], table_cap_hit: true, row_cap_hit: true, page_count: 3, version: '1' });
  const r = await stubbed(`cat >/dev/null\necho '${canned}'`, { path: pdf });
  assert.equal(r.truncated, true);
});

test('canned error mapping', async () => {
  const j = (o) => `cat >/dev/null\necho '${JSON.stringify(o)}'`;
  assert.equal((await stubbed(j({ error: 'missing_dependency' }), { path: pdf })).error.code, 'missing_dependency');
  assert.equal((await stubbed(j({ error: 'encrypted', message: 'password' }), { path: pdf })).error.code, 'unsupported');
  assert.equal((await stubbed(j({ error: 'failed', message: 'bad' }), { path: pdf })).error.code, 'tool_failed');
  assert.equal((await stubbed('cat >/dev/null\necho garbage', { path: pdf })).error.code, 'tool_failed');
});

test('no python3 on PATH', async () => {
  assert.equal((await withPath('', () => run({ path: pdf }))).error.code, 'missing_dependency');
});
