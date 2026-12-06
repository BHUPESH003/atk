import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '../src/tools/doc-text.mjs';
import { parseRanges, rangeString } from '../src/lib/pdf-common.mjs';
import { which } from '../src/lib/run.mjs';
import { makePdf, loremPages, withPath } from '../src/lib/pdf-fixtures.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'atk-text-'));
const pdf = path.join(dir, 't.pdf');
writeFileSync(pdf, makePdf(loremPages(25, 25)));
const real = which('pdfinfo') && which('pdftotext');

test('parseRanges is strict and clamps', () => {
  assert.deepEqual(parseRanges('1-3,7', 10).pages, [1, 2, 3, 7]);
  assert.deepEqual(parseRanges('3,1-2,2', 10).pages, [1, 2, 3]);
  for (const bad of ['0', '0-3', '5-2', 'a', '1-', '-3', '', '1,,2', '1.5']) assert.ok(parseRanges(bad, 10).error, bad);
  const c = parseRanges('8-999999', 10);
  assert.deepEqual(c.pages, [8, 9, 10]); assert.match(c.warnings[0], /clamped/);
  assert.ok(parseRanges('11-12', 10).error);
  assert.equal(parseRanges('1-2,50', 10).warnings.length, 1);
  assert.equal(rangeString([1, 2, 3, 7, 9, 10]), '1-3,7,9-10');
});

test('bad input, missing file, password unsupported', async () => {
  assert.equal((await run({})).error.code, 'bad_input');
  assert.equal((await run({ path: path.join(dir, 'x.pdf') })).error.code, 'not_found');
  assert.equal((await run({ path: pdf, password: 'x' })).error.code, 'unsupported');
  assert.equal((await run({ path: pdf, max_chars: 0 })).error.code, 'bad_input');
});

test('missing backend', async () => {
  assert.equal((await withPath('', () => run({ path: pdf }))).error.code, 'missing_dependency');
});

test('default pages 1-10 with next hint (real poppler)', { skip: !real && 'poppler not installed' }, async () => {
  const r = await run({ path: pdf });
  assert.equal(r.ok, true);
  assert.equal(r.data.pages.length, 10);
  assert.equal(r.data.pages[2].page, 3);
  assert.match(r.data.pages[2].text, /NEEDLE-42/);
  assert.equal(r.data.pages_total, 25);
  assert.equal(r.data.next, '11-20');
  assert.equal(r.truncated, false);
});

test('max_chars truncates and next lists unreturned pages (real poppler)', { skip: !real && 'poppler not installed' }, async () => {
  const r = await run({ path: pdf, pages: '1-5', max_chars: 3000 });
  assert.equal(r.truncated, true);
  assert.ok(r.data.chars <= 3000);
  assert.ok(r.data.pages.length < 5);
  assert.match(r.data.next, /^\d/);
  assert.ok(r.warnings.some((w) => /cut at max_chars/.test(w)));
});

test('non-contiguous pages, clamping warning, no next at end (real poppler)', { skip: !real && 'poppler not installed' }, async () => {
  const r = await run({ path: pdf, pages: '2,24-99', max_chars: 200000 });
  assert.deepEqual(r.data.pages.map((p) => p.page), [2, 24, 25]);
  assert.match(r.data.pages[1].text, /^Page 24 line 1/);
  assert.equal(r.data.next, null);
  assert.ok(r.warnings.some((w) => /clamped/.test(w)));
  assert.equal((await run({ path: pdf, pages: '0' })).error.code, 'bad_input');
});

test('corrupt file is a structured error (real poppler)', { skip: !real && 'poppler not installed' }, async () => {
  const bad = path.join(dir, 'bad.pdf');
  writeFileSync(bad, readFileSync(pdf).subarray(0, 200));
  const r = await run({ path: bad });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'tool_failed');
});
