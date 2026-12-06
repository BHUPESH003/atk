// tesseract is NOT installed in the dev environment: OCR tests use a stub `tesseract` that prints canned tsv.
// pdftoppm/pdfinfo are real when present, so rasterizing is exercised for real; recognition is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run, parseTsv } from '../src/tools/doc-ocr.mjs';
import { which } from '../src/lib/run.mjs';
import { makePdf, writeFake, withPath } from '../src/lib/pdf-fixtures.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'atk-ocr-t-'));
const bin = path.join(dir, 'bin'); mkdirSync(bin);
const scan = path.join(dir, 's.pdf'); writeFileSync(scan, makePdf([[], [], [], []], { image: true }));
const png = path.join(dir, 'x.png'); writeFileSync(png, 'not really a png, the stub does not look');
const real = which('pdftoppm') && which('pdfinfo');
const H = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext';
const TSV = [H, '1\t1\t0\t0\t0\t0\t0\t0\t10\t10\t-1\t', '5\t1\t1\t1\t1\t1\t0\t0\t1\t1\t90.5\tHello', '5\t1\t1\t1\t1\t2\t0\t0\t1\t1\t80.5\tworld', '5\t1\t1\t1\t2\t1\t0\t0\t1\t1\t70\tline2', ''].join('\n');
const tsvFile = path.join(dir, 'canned.tsv'); writeFileSync(tsvFile, TSV);
const stub = (script, input) => { writeFake(bin, 'tesseract', script); return withPath(`${bin}${path.delimiter}${process.env.PATH}`, () => run(input)); };
const ok = `cat '${tsvFile}'`;

test('parseTsv gives lines and mean confidence', () => {
  const r = parseTsv(TSV);
  assert.equal(r.text, 'Hello world\nline2');
  assert.equal(r.confidence, 80.3);
});

test('input validation', async () => {
  assert.equal((await run({})).error.code, 'bad_input');
  assert.equal((await run({ path: path.join(dir, 'no.png') })).error.code, 'not_found');
  for (const lang of ['EN', 'eng;rm', '../x', 'eng deu', '']) assert.equal((await run({ path: png, lang })).error.code, 'bad_input', lang);
  assert.equal((await run({ path: png, dpi: 10 })).error.code, 'bad_input');
});

test('missing tesseract (also real absence)', async () => {
  const r = await withPath('', () => run({ path: png }));
  assert.equal(r.error.code, 'missing_dependency'); assert.equal(r.error.binary, 'tesseract');
});

test('image input with canned tesseract', async () => {
  const r = await stub(ok, { path: png, lang: 'eng+deu' });
  assert.equal(r.ok, true);
  assert.equal(r.data.source, 'image');
  assert.equal(r.data.pages[0].text, 'Hello world\nline2');
  assert.equal(r.data.pages[0].confidence, 80.3);
});

test('max_chars truncates', async () => {
  const r = await stub(ok, { path: png, max_chars: 5 });
  assert.equal(r.truncated, true); assert.equal(r.data.pages[0].text, 'Hello');
});

test('tesseract failure and timeout-free error mapping', async () => {
  assert.equal((await stub('echo "Error opening data file" >&2; echo "Failed loading language eng" >&2; exit 1', { path: png })).error.code, 'bad_input');
  assert.equal((await stub('echo boom >&2; exit 2', { path: png })).error.code, 'tool_failed');
});

test('PDF: real pdftoppm rasterizes, canned tesseract, default pages 1-3, temp dir removed', { skip: !real && 'poppler not installed' }, async () => {
  const before = readdirSync(tmpdir()).filter((n) => n.startsWith('atk-ocr-') && !n.startsWith('atk-ocr-t-')).length;
  // stub also proves the rasterized file exists and is a PNG
  const r = await stub(`head -c 4 "$1" | grep -q PNG || { echo notpng >&2; exit 3; }\ncat '${tsvFile}'`, { path: scan, dpi: 72 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.data.pages.map((p) => p.page), [1, 2, 3]);
  assert.equal(r.data.dpi, 72);
  const after = readdirSync(tmpdir()).filter((n) => n.startsWith('atk-ocr-') && !n.startsWith('atk-ocr-t-')).length;
  assert.equal(after, before);
  assert.equal((await stub(ok, { path: scan, pages: '9' })).error.code, 'bad_input');
});

test('corrupt PDF is a structured error', { skip: !real && 'poppler not installed' }, async () => {
  const bad = path.join(dir, 'bad.pdf'); writeFileSync(bad, '%PDF-1.4\ngarbage');
  const r = await stub(ok, { path: bad });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'tool_failed');
});
