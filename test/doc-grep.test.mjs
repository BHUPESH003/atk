import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run, nestedQuantifier } from '../src/tools/doc-grep.mjs';
import { which } from '../src/lib/run.mjs';
import { makePdf, loremPages, withPath } from '../src/lib/pdf-fixtures.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'atk-grep-'));
const pdf = path.join(dir, 't.pdf');
writeFileSync(pdf, makePdf(loremPages(8)));
const real = which('pdfinfo') && which('pdftotext');

test('ReDoS heuristic', () => {
  for (const p of ['(a+)+', '(a*)*b', '(.+)*', '(\\w+\\s?)+', '(a+){2,}']) assert.ok(nestedQuantifier(p), p);
  for (const p of ['a+b*', '(abc)+', 'foo(bar)?', '\\d{3}-\\d{4}', '(a|b)+']) assert.ok(!nestedQuantifier(p), p);
});

test('bad input', async () => {
  assert.equal((await run({ path: pdf })).error.code, 'bad_input');
  assert.equal((await run({ path: pdf, pattern: 'x', max_hits: 0 })).error.code, 'bad_input');
  assert.equal((await run({ path: path.join(dir, 'no.pdf'), pattern: 'x' })).error.code, 'not_found');
  assert.equal((await run({ path: pdf, pattern: '(', regex: true })).error.code, 'bad_input');
  assert.equal((await run({ path: pdf, pattern: 'a'.repeat(201), regex: true })).error.code, 'unsafe_input');
  assert.equal((await run({ path: pdf, pattern: '(a+)+$', regex: true })).error.code, 'unsafe_input');
});

test('missing backend', async () => {
  assert.equal((await withPath('', () => run({ path: pdf, pattern: 'x' }))).error.code, 'missing_dependency');
});

test('literal search finds page and line (real poppler)', { skip: !real && 'poppler not installed' }, async () => {
  const r = await run({ path: pdf, pattern: 'NEEDLE-42' });
  assert.equal(r.data.total_hits, 1);
  assert.equal(r.data.hits[0].page, 3); assert.equal(r.data.hits[0].line, 4);
  assert.match(r.data.hits[0].snippet, /NEEDLE-42/);
  assert.equal(r.data.mode, 'literal');
});

test('literal treats regex chars literally; ignore_case (real poppler)', { skip: !real && 'poppler not installed' }, async () => {
  assert.equal((await run({ path: pdf, pattern: 'line 1.' })).data.total_hits, 0);
  assert.equal((await run({ path: pdf, pattern: 'needle-42' })).data.total_hits, 0);
  assert.equal((await run({ path: pdf, pattern: 'needle-42', ignore_case: true })).data.total_hits, 1);
});

test('regex mode, context, max_hits and truncation (real poppler)', { skip: !real && 'poppler not installed' }, async () => {
  const r = await run({ path: pdf, pattern: 'Page \\d+ line 1:', regex: true, max_hits: 3, context: 5 });
  assert.equal(r.data.total_hits, 8); assert.equal(r.data.hits.length, 3); assert.equal(r.truncated, true);
  assert.ok(r.data.hits[0].snippet.length <= 5 + 'Page 1 line 1:'.length + 5 + 2);
  const p = await run({ path: pdf, pattern: 'line 1:', pages: '2-3' });
  assert.deepEqual(p.data.hits.map((h) => h.page), [2, 3]);
});
