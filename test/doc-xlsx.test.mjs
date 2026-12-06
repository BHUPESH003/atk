import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { call } from '../src/registry.mjs';
import { which, run as runBin } from '../src/lib/run.mjs';

const hasPy = which('python3') && (await runBin('python3', ['-P', '-c', 'import openpyxl'])).code === 0;
const hasSoffice = !!which('soffice');
const tmp = () => mkdtempSync(path.join(tmpdir(), 'atk-xlsx-test-'));

const GEN = `
import openpyxl, sys
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.workbook.defined_name import DefinedName
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Sales'
ws.append(['Region', 'Units', 'Price', 'Total'])
for i in range(2, 102): ws.append(['R%d' % (i % 7), i, 1.5, '=B%d*C%d' % (i, i)])
ws['F1'] = 'Report'; ws.merge_cells('F1:H1')
dv = DataValidation(type='list', formula1='"a,b"'); ws.add_data_validation(dv); dv.add('A2:A50')
w2 = wb.create_sheet('Notes'); w2['A1'] = 'hi'; w2['A2'] = '=Sales!D2*2'
w3 = wb.create_sheet('Hidden'); w3.sheet_state = 'hidden'
_dn = DefinedName('TotalCell', attr_text='Sales!$D$2')
if hasattr(wb.defined_names, 'append'): wb.defined_names.append(_dn)  # openpyxl 3.0.x
else: wb.defined_names['TotalCell'] = _dn  # openpyxl >= 3.1
wb.save(sys.argv[1])
`;

// raw.xlsx: written by openpyxl, formulas have NO cached values. book.xlsx: recalculated + saved by LibreOffice.
async function fixtures(t) {
  if (!hasPy) { t.skip('python3 + openpyxl not installed'); return null; }
  const d = tmp();
  const raw = path.join(d, 'raw.xlsx');
  assert.equal((await runBin('python3', ['-P', '-c', GEN, raw])).code, 0);
  let book = null;
  if (hasSoffice) {
    await runBin('soffice', [`-env:UserInstallation=file://${d}/prof`, '--headless', '--convert-to', 'xlsx', '--outdir', path.join(d, 'lo'), raw], { timeout: 120000 });
    book = path.join(d, 'lo', 'raw.xlsx');
  }
  return { d, raw, book };
}

test('inspect: sheets, state, merged, validation, names, formulas without cached value', async (t) => {
  const fx = await fixtures(t); if (!fx) return;
  const r = await call('doc.xlsx', { path: fx.raw });
  assert.equal(r.ok, true, JSON.stringify(r));
  const [s, n, h] = r.data.sheets;
  assert.deepEqual([s.name, s.state, s.dimension, s.n_rows, s.n_cols], ['Sales', 'visible', 'A1:H101', 101, 8]);
  assert.equal(s.formula_cells, 100);
  assert.equal(s.formulas_without_cached_value, 100); // openpyxl writes no cached values
  assert.deepEqual(s.merged_ranges, ['F1:H1']);
  assert.equal(s.data_validations, 1);
  assert.equal(s.preview.length, 5);
  assert.deepEqual(s.preview[0], ['Region', 'Units', 'Price', 'Total', null, 'Report']);
  assert.equal(h.state, 'hidden');
  assert.equal(n.formula_cells, 1);
  assert.deepEqual(r.data.defined_names, [{ name: 'TotalCell', refers_to: 'Sales!$D$2' }]);
  assert.equal(r.data.has_external_links, false);
  assert.equal(r.data.sheet_count, 3);
  const p = await call('doc.xlsx', { path: fx.raw, preview_rows: 2, preview_cols: 2 });
  assert.deepEqual(p.data.sheets[0].preview, [['Region', 'Units'], ['R2', 2]]);
  rmSync(fx.d, { recursive: true });
});

test('inspect: scan row limit is reported', async (t) => {
  const fx = await fixtures(t); if (!fx) return;
  const r = await call('doc.xlsx', { path: fx.raw, max_scan_rows: 100 });
  assert.equal(r.data.sheets[0].scanned_rows_limit, 100);
  assert.equal(r.data.sheets[0].formula_cells, 99); // rows 1..100
  assert.ok(r.warnings.some((w) => /max_scan_rows/.test(w)));
  rmSync(fx.d, { recursive: true });
});

test('cells: cached value + formula + number format; uncached flagged; empties omitted', async (t) => {
  const fx = await fixtures(t); if (!fx) return;
  const a = await call('doc.xlsx', { path: fx.raw, op: 'cells', sheet: 'Sales', range: 'a1:d2' });
  assert.equal(a.ok, true, JSON.stringify(a));
  const d2 = a.data.cells.find((c) => c.cell === 'D2');
  assert.deepEqual(d2, { cell: 'D2', value: null, number_format: 'General', formula: '=B2*C2', uncached: true });
  assert.equal((await call('doc.xlsx', { path: fx.raw, op: 'cells', sheet: 'Sales', range: 'E1:E3' })).data.empty_cells_omitted, 3);
  if (fx.book) {
    const b = await call('doc.xlsx', { path: fx.book, op: 'cells', sheet: 'Sales', range: 'D2' });
    assert.deepEqual([b.data.cells[0].value, b.data.cells[0].formula, b.data.cells[0].uncached], [3, '=B2*C2', undefined]);
  }
  rmSync(fx.d, { recursive: true });
});

test('cells: strict validation', async (t) => {
  const fx = await fixtures(t); if (!fx) return;
  const c = (o) => call('doc.xlsx', { path: fx.raw, op: 'cells', ...o });
  assert.equal((await c({ sheet: 'Sales' })).error.code, 'bad_input');
  for (const range of ['', 'A', '1:2', 'A1:B', 'A0', 'A1;B2', '$A$1', 'A1:B2:C3', 'A1:Z100', 'ZZZZ1', 'XFE1', 'B2:A1']) {
    assert.equal((await c({ sheet: 'Sales', range })).error.code, 'bad_input', range);
  }
  const ns = await c({ sheet: 'Nope', range: 'A1' });
  assert.equal(ns.error.code, 'bad_input');
  assert.deepEqual(ns.error.sheets, ['Sales', 'Notes', 'Hidden']);
  rmSync(fx.d, { recursive: true });
});

test('recalc_check: stale cached value is caught (real LibreOffice)', async (t) => {
  const fx = await fixtures(t); if (!fx) return;
  if (!fx.book) return t.skip('soffice not installed');
  // corrupt one cached value inside the LibreOffice-saved workbook
  const stale = path.join(fx.d, 'stale.xlsx');
  const w = path.join(fx.d, 'w'); mkdirSync(w);
  await runBin('unzip', ['-q', fx.book, '-d', w]);
  const sh = path.join(w, 'xl/worksheets/sheet1.xml');
  const { readFileSync } = await import('node:fs');
  const x = readFileSync(sh, 'utf8');
  assert.match(x, /<f aca="false">B5\*C5<\/f><v>7\.5<\/v>/);
  writeFileSync(sh, x.replace('<f aca="false">B5*C5</f><v>7.5</v>', '<f aca="false">B5*C5</f><v>999</v>'));
  await runBin('zip', ['-q', '-r', stale, '.'], { cwd: w });
  const bad = await call('doc.xlsx', { path: stale, op: 'recalc_check' });
  assert.equal(bad.ok, true, JSON.stringify(bad));
  assert.equal(bad.data.mismatch_count, 1);
  assert.deepEqual(bad.data.mismatches[0], { sheet: 'Sales', cell: 'D5', formula: '=B5*C5', cached: 999, recalculated: 7.5 });
  const good = await call('doc.xlsx', { path: fx.book, op: 'recalc_check' });
  assert.equal(good.data.mismatch_count, 0);
  assert.equal(good.data.formula_cells, 101);
  const unc = await call('doc.xlsx', { path: fx.raw, op: 'recalc_check' });
  assert.equal(unc.data.uncached_formulas, 101);
  assert.ok(unc.warnings.some((x) => /never calculated/.test(x)));
  rmSync(fx.d, { recursive: true });
});

test('unsupported / bad input / missing file', async () => {
  const d = tmp();
  for (const ext of ['xls', 'xlsb', 'ods', 'csv']) {
    writeFileSync(path.join(d, `a.${ext}`), 'x');
    assert.equal((await call('doc.xlsx', { path: path.join(d, `a.${ext}`) })).error.code, 'unsupported', ext);
  }
  writeFileSync(path.join(d, 'junk.xlsx'), 'not a zip');
  assert.equal((await call('doc.xlsx', { path: path.join(d, 'junk.xlsx') })).error.code, 'unsupported');
  writeFileSync(path.join(d, 'bad.xlsx'), 'PK\x03\x04garbage');
  if (hasPy) assert.equal((await call('doc.xlsx', { path: path.join(d, 'bad.xlsx') })).error.code, 'bad_input');
  assert.equal((await call('doc.xlsx', { path: path.join(d, 'none.xlsx') })).error.code, 'not_found');
  assert.equal((await call('doc.xlsx', { path: path.join(d, 'a.xls'), op: 'nope' })).error.code, 'bad_input');
  assert.equal((await call('doc.xlsx', {})).error.code, 'bad_input');
  rmSync(d, { recursive: true });
});

test('missing python3 / soffice are structured missing_dependency errors', async (t) => {
  if (!hasPy) return t.skip('python3 + openpyxl not installed');
  const fx = await fixtures(t);
  const saved = process.env.PATH;
  try {
    process.env.PATH = '/nonexistent';
    const r = await call('doc.xlsx', { path: fx.raw });
    assert.equal(r.error.code, 'missing_dependency');
    const s = await call('doc.xlsx', { path: fx.raw, op: 'recalc_check' });
    assert.equal(s.error.code, 'missing_dependency');
    assert.equal(s.error.binary, 'soffice');
  } finally { process.env.PATH = saved; }
  rmSync(fx.d, { recursive: true });
});
