import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { call } from '../src/registry.mjs';
import { buildArgs, parseVersion } from '../src/tools/scrub-secrets.mjs';
import { shape } from '../src/tools/scrub-pii.mjs';
import { redactSpans, mask } from '../src/lib/scrub-common.mjs';

const SECRET = 'AKIAIOSFODNN7EXAMPLE';
const TEXT = `line one\nkey = "${SECRET}"\nend\n`;
const col = TEXT.split('\n')[1].indexOf(SECRET) + 1;
const canned = [{ Description: 'AWS Access Key', StartLine: 2, EndLine: 2, StartColumn: col + 1, EndColumn: col + SECRET.length, /* real gitleaks 8.30.1 reports later lines +1 */
  Match: 'REDACTED', Secret: 'REDACTED', File: 'WILLBEREPLACED', RuleID: 'aws-access-token', Entropy: 3.68, Fingerprint: 'x:aws-access-token:2' }];

// Fake gitleaks: logs argv, writes the canned report to --report-path, exits with STUB_EXIT.
function stub(version = '8.30.1') {
  const d = mkdtempSync(path.join(tmpdir(), 'stub-'));
  const f = path.join(d, 'gitleaks');
  writeFileSync(f, `#!/usr/bin/env node
const fs=require('fs');const a=process.argv.slice(2);
if(a[0]==='version'){console.log(${JSON.stringify(version)});process.exit(0)}
fs.appendFileSync(process.env.STUB_ARGS,JSON.stringify(a)+'\\n');
if(process.env.STUB_STDERR)console.error(process.env.STUB_STDERR);
const i=a.indexOf('--report-path');
if(i>=0&&process.env.STUB_REPORT){const r=JSON.parse(process.env.STUB_REPORT);const tgt=a[a.length-1].replace(/^--source=/,'');r.forEach(x=>x.File=tgt);fs.writeFileSync(a[i+1],JSON.stringify(r))}
process.exit(Number(process.env.STUB_EXIT||0));`);
  chmodSync(f, 0o755);
  return d;
}
async function withStub(env, fn, version) {
  const d = stub(version), args = path.join(d, 'args.log'), old = { ...process.env };
  writeFileSync(args, '');
  Object.assign(process.env, { PATH: `${d}:${old.PATH}`, STUB_ARGS: args }, env);
  try { return await fn(args); } finally {
    for (const k of Object.keys(process.env)) if (!(k in old)) delete process.env[k];
    Object.assign(process.env, old); rmSync(d, { recursive: true, force: true });
  }
}

test('helpers: version parsing, arg construction, masking', () => {
  assert.deepEqual(parseVersion('v8.18.0\n'), [8, 18, 0]);
  assert.deepEqual(buildArgs([8, 30, 1], '/t', '/r').slice(0, 1), ['dir']);
  assert.ok(buildArgs([8, 18, 4], '/t', '/r').includes('--source=/t'));
  assert.ok(buildArgs([8, 18, 4], '/t', '/r').includes('detect'));
  assert.equal(mask('abcdefghij'), 'ab***[len=10]');
  assert.equal(mask('abc'), '[len=3]');
  assert.equal(redactSpans('aXXb', [{ start: 1, end: 3 }], () => '#'), 'a#b');
});

test('secrets: scan text against canned gitleaks report; secret never appears', async () => {
  await withStub({ STUB_REPORT: JSON.stringify(canned), STUB_EXIT: '2' }, async (log) => {
    const r = await call('scrub.secrets', { text: TEXT });
    assert.equal(r.ok, true);
    assert.equal(r.data.total_findings, 1);
    const f = r.data.findings[0];
    assert.equal(f.rule, 'aws-access-token'); assert.equal(f.file, '<text>'); assert.equal(f.line, 2);
    assert.equal(f.preview, 'AK***[len=20]');
    assert.ok(!JSON.stringify(r).includes(SECRET));
    const argv = JSON.parse(readFileSync(log, 'utf8').trim());
    assert.equal(argv[0], 'dir'); assert.ok(argv.includes('--no-banner') && argv.includes('--redact'));
  });
});

test('secrets: redact mode replaces the span; old gitleaks uses detect', async () => {
  await withStub({ STUB_REPORT: JSON.stringify(canned), STUB_EXIT: '2' }, async (log) => {
    const r = await call('scrub.secrets', { text: TEXT, mode: 'redact' });
    assert.ok(r.data.redacted_text.includes('[REDACTED:aws-access-token]'));
    assert.ok(!r.data.redacted_text.includes(SECRET));
    assert.ok(r.data.redacted_text.startsWith('line one\n'));
    assert.equal(JSON.parse(readFileSync(log, 'utf8').trim())[0], 'detect');
  }, '8.18.0');
});

test('secrets: single file redact, directory redact warns, truncation, clean run', async () => {
  const d = mkdtempSync(path.join(tmpdir(), 'sec-'));
  writeFileSync(path.join(d, 'a.txt'), TEXT);
  await withStub({ STUB_REPORT: JSON.stringify(canned), STUB_EXIT: '2' }, async () => {
    const f = await call('scrub.secrets', { path: path.join(d, 'a.txt'), mode: 'redact' });
    assert.ok(f.data.redacted_text.includes('[REDACTED:'));
    const dir = await call('scrub.secrets', { path: d, mode: 'redact' });
    assert.equal(dir.data.redacted_text, undefined);
    assert.ok(dir.warnings.some((w) => /directory/.test(w)));
  });
  await withStub({ STUB_REPORT: JSON.stringify([canned[0], canned[0], canned[0]]), STUB_EXIT: '2' }, async () => {
    const r = await call('scrub.secrets', { text: TEXT, max_findings: 2 });
    assert.equal(r.truncated, true); assert.equal(r.data.findings.length, 2); assert.equal(r.data.total_findings, 3);
  });
  await withStub({ STUB_REPORT: '[]', STUB_EXIT: '0' }, async () => {
    assert.equal((await call('scrub.secrets', { text: 'nothing' })).data.total_findings, 0);
  });
  rmSync(d, { recursive: true, force: true });
});

test('secrets: rejected flags -> tool_failed with sanitised stderr', async () => {
  await withStub({ STUB_EXIT: '1', STUB_STDERR: `unknown flag: --no-banner ${SECRET}` }, async () => {
    const r = await call('scrub.secrets', { text: TEXT });
    assert.equal(r.error.code, 'tool_failed');
    assert.ok(r.error.message.includes('unknown flag'));
    assert.ok(!r.error.message.includes(SECRET));
  });
});

test('secrets: bad input, not found, missing dependency', async () => {
  assert.equal((await call('scrub.secrets', {})).error.code, 'bad_input');
  assert.equal((await call('scrub.secrets', { text: 'a', path: '/x' })).error.code, 'bad_input');
  assert.equal((await call('scrub.secrets', { text: 'a', mode: 'zap' })).error.code, 'bad_input');
  const old = process.env.PATH; process.env.PATH = '';
  try { assert.equal((await call('scrub.secrets', { text: 'a' })).error.code, 'missing_dependency'); } finally { process.env.PATH = old; }
  await withStub({}, async () => assert.equal((await call('scrub.secrets', { path: '/no/such/x' })).error.code, 'not_found'));
});

const PY = { version: '2.2.0', results: [
  { entity: 'PERSON', start: 6, end: 14, score: 0.85 }, { entity: 'EMAIL_ADDRESS', start: 28, end: 45, score: 1 }], redacted: 'Hello <PERSON>, mail <EMAIL_ADDRESS>' };
const PT = 'Hello John Doe, write to me: john@example.com'; // offsets illustrative

test('pii: shape scan masks values, redact returns replaced text, truncation', () => {
  const s = shape(PY, PT, { mode: 'scan', maxResults: 10, maxChars: 100 });
  assert.equal(s.ok, true);
  assert.equal(s.data.spans.length, 2);
  assert.ok(s.data.spans.every((x) => x.preview && !JSON.stringify(x).includes('john@example.com')));
  assert.equal(s.data.redacted_text, undefined);
  const r = shape(PY, PT, { mode: 'redact', maxResults: 1, maxChars: 100 });
  assert.equal(r.truncated, true); assert.equal(r.data.redacted_text, PY.redacted);
  assert.equal(r.data.spans[0].preview, undefined);
  assert.equal(shape(PY, PT, { mode: 'redact', maxResults: 5, maxChars: 5 }).data.redacted_text.length, 5);
});

test('pii: python error shapes map to structured errors', () => {
  const o = { mode: 'scan', maxResults: 1, maxChars: 1 };
  assert.equal(shape({ error: 'import', module: 'presidio_analyzer' }, 'x', o).error.code, 'missing_dependency');
  assert.equal(shape({ error: 'model', detail: 'OSError' }, 'x', o).error.code, 'missing_dependency');
  assert.equal(shape({ error: 'failed', detail: 'KeyError' }, 'x', o).error.code, 'tool_failed');
});

test('pii: validation, and real python path reports missing presidio (not installed here) or works', async () => {
  assert.equal((await call('scrub.pii', {})).error.code, 'bad_input');
  assert.equal((await call('scrub.pii', { text: 'a', entities: 'x;import os' })).error.code, 'bad_input');
  assert.equal((await call('scrub.pii', { text: 'a', min_score: 2 })).error.code, 'bad_input');
  assert.equal((await call('scrub.pii', { path: '/no/such' })).error.code, 'not_found');
  const old = process.env.PATH; process.env.PATH = '';
  try { assert.equal((await call('scrub.pii', { text: 'a' })).error.code, 'missing_dependency'); } finally { process.env.PATH = old; }
  const r = await call('scrub.pii', { text: 'Email john@example.com' });
  if (r.ok) assert.ok(r.data.spans.length >= 1); else assert.equal(r.error.code, 'missing_dependency');
});
