import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '../src/tools/doc-probe.mjs';
import { samplePages, recommend } from '../src/tools/doc-probe.mjs';
import { parsePdfInfo } from '../src/lib/pdf-common.mjs';
import { which } from '../src/lib/run.mjs';
import { makePdf, loremPages, withPath } from '../src/lib/pdf-fixtures.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'atk-probe-'));
const text = path.join(dir, 't.pdf'), scan = path.join(dir, 's.pdf'), bad = path.join(dir, 'bad.pdf');
writeFileSync(text, makePdf(loremPages(12)));
writeFileSync(scan, makePdf([[], [], []], { image: true }));
writeFileSync(bad, readFileSync(text).subarray(0, 300));
const real = which('pdfinfo') && which('pdftotext');

test('sample pages: first, middle, last, up to 5', () => {
  assert.deepEqual(samplePages(1), [1]);
  assert.deepEqual(samplePages(2), [1, 2]);
  assert.deepEqual(samplePages(3), [1, 2, 3]);
  assert.deepEqual(samplePages(100), [1, 26, 51, 75, 100]);
});

test('parsePdfInfo handles canned encrypted output (copy denied)', () => {
  const d = parsePdfInfo('Title:          T\nPages:          4\nEncrypted:      yes (print:yes copy:no change:no addNotes:no algorithm:RC4)\nFile size:      1234 bytes\nPDF version:    1.6\n');
  assert.equal(d.pages, 4); assert.equal(d.encrypted, true); assert.equal(d.text_extraction_permitted, false);
  assert.equal(d.size_bytes, 1234); assert.equal(d.title, 'T');
});

test('recommend covers scanned, big, small, forbidden', () => {
  assert.match(recommend({ pages: 5, scanned: true }), /doc\.ocr/);
  assert.match(recommend({ pages: 50, tokens: 9000 }), /doc\.text pages=1-10.*doc\.grep/);
  assert.match(recommend({ pages: 3, tokens: 10 }), /pages=1-3$/);
  assert.match(recommend({ pages: 3, encrypted: true, permitted: false }), /not permitted/);
});

test('bad input and missing file', async () => {
  assert.equal((await run({})).error.code, 'bad_input');
  assert.equal((await run({ path: path.join(dir, 'nope.pdf') })).error.code, 'not_found');
});

test('missing backend gives missing_dependency', async () => {
  const r = await withPath('', () => run({ path: text }));
  assert.equal(r.error.code, 'missing_dependency');
});

test('text PDF (real poppler)', { skip: !real && 'poppler not installed' }, async () => {
  const r = await run({ path: text });
  assert.equal(r.ok, true);
  assert.equal(r.data.pages, 12);
  assert.equal(r.data.likely_scanned, false);
  assert.equal(r.data.est_text_tokens.estimate, true);
  assert.ok(r.data.est_text_tokens.value > 1000);
  assert.match(r.data.recommend, /doc\.text pages=1-10/);
  assert.equal(r.data.sample_pages.length, 5);
  assert.equal(r.data.encrypted, false);
  if (!which('qpdf')) assert.ok(r.warnings.some((w) => /qpdf not installed/.test(w)));
});

test('scanned-like PDF is flagged (real poppler)', { skip: !real && 'poppler not installed' }, async () => {
  const r = await run({ path: scan });
  assert.equal(r.ok, true);
  assert.equal(r.data.likely_scanned, true);
  assert.match(r.data.recommend, /doc\.ocr/);
});

test('corrupt and non-PDF files return structured errors quickly (real poppler)', { skip: !real && 'poppler not installed' }, async () => {
  const t0 = Date.now();
  const r = await run({ path: bad });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'tool_failed');
  const junk = path.join(dir, 'junk.pdf'); writeFileSync(junk, 'not a pdf at all');
  assert.equal((await run({ path: junk })).ok, false);
  assert.ok(Date.now() - t0 < 15000);
});
