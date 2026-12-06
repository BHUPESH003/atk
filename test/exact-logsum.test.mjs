import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { call } from '../src/registry.mjs';

export function fakeLog(n = 50_000) {
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const injected = ['ERROR payment gateway rejected card token', 'ERROR database connection pool exhausted', 'FATAL disk quota exceeded on volume data1',
    'ERROR certificate expired for upstream billing', 'ERROR schema migration checksum mismatch', 'ERROR queue consumer crashed unexpectedly',
    'ERROR cache invalidation loop detected', 'ERROR unable to acquire distributed lock', 'ERROR webhook signature verification failed',
    'ERROR out of memory in worker thread', 'ERROR template render failure in invoice view', 'ERROR clock skew beyond tolerance'];
  const at = new Set(); while (at.size < injected.length) at.add(Math.floor(rnd() * n));
  const pos = [...at].sort((a, b) => a - b);
  const out = []; let k = 0;
  for (let i = 0; i < n; i++) {
    const ts = `2026-12-05T${String(i % 24).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.${String(i % 1000).padStart(3, '0')}Z`;
    if (pos[k] === i) { out.push(`${ts} ${injected[k++]} (request ${Math.floor(rnd() * 1e6)})`); continue; }
    const r = rnd();
    if (r < 0.5) out.push(`${ts} INFO handled GET /api/users/${Math.floor(rnd() * 99999)} 200 in ${Math.floor(rnd() * 300)}ms from 10.0.${i % 255}.${Math.floor(rnd() * 255)}`);
    else if (r < 0.8) out.push(`${ts} DEBUG cache hit key=${Math.floor(rnd() * 1e9).toString(16).padStart(8, '0')} session=${crypto.randomUUID()}`);
    else if (r < 0.95) out.push(`${ts} INFO heartbeat ok`);
    else out.push(`${ts} WARN slow query took ${Math.floor(rnd() * 5000)}ms on /var/lib/db/shard-${i % 7}/part${Math.floor(rnd() * 100)}`);
  }
  out.push('process exited with code 1');
  return { text: out.join('\n') + '\n', injected };
}

test('50k-line log: every injected unique ERROR survives, summary is small', async () => {
  const { text, injected } = fakeLog();
  const r = await call('exact.logsum', { text });
  assert.equal(r.ok, true);
  const s = JSON.stringify(r.data);
  for (const e of injected) assert.ok(s.includes(e), `missing: ${e}`);
  assert.ok(s.length <= 6000 + 400, `summary ${s.length}`);
  assert.equal(r.data.lines, 50_001);
  assert.equal(r.data.exit_hint.code, 1);
  console.log(`# measured: input ${text.length} chars (${r.data.lines} lines) -> summary ${s.length} chars (${(100 * s.length / text.length).toFixed(2)}%)`);
});

test('path mode streams a file and gives the same errors', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'logsum-'));
  try {
    const { text, injected } = fakeLog(20_000);
    const p = path.join(dir, 'big.log'); writeFileSync(p, text);
    const r = await call('exact.logsum', { path: p });
    assert.equal(r.ok, true); assert.equal(r.data.source, 'path'); assert.equal(r.data.lines, 20_001);
    for (const e of injected) assert.ok(JSON.stringify(r.data).includes(e));
    assert.equal((await call('exact.logsum', { path: path.join(dir, 'nope') })).error.code, 'not_found');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('first error survives a tiny cap; truncation is declared', async () => {
  const lines = Array.from({ length: 500 }, (_, i) => `step ${i} ok`);
  lines[300] = 'ERROR the very first problem';
  lines[400] = 'ERROR a second problem';
  const r = await call('exact.logsum', { text: lines.join('\n'), max_chars: 200, head: 5, tail: 5 });
  assert.equal(r.ok, true);
  assert.equal(r.data.errors.listed[0].text, 'ERROR the very first problem');
  assert.equal(r.data.errors.listed[0].line, 301);
  assert.equal(r.truncated, true);
  assert.ok(r.warnings.some((w) => w.includes('exceeds max_chars')));
});

test('small input: no overlap between head and tail, nothing truncated', async () => {
  const r = await call('exact.logsum', { text: 'a\nb\nc\n' });
  assert.deepEqual(r.data.head.map((h) => h.text), ['a', 'b', 'c']);
  assert.deepEqual(r.data.tail, []);
  assert.equal(r.truncated, false);
});

test('repeated lines, templates and masking', async () => {
  const text = [...Array(5).fill('retrying...'), 'user 12 logged in from 10.1.2.3 at 2026-01-01T00:00:00Z id=550e8400-e29b-41d4-a716-446655440000',
    'user 99 logged in from 10.9.9.9 at 2026-01-02T00:00:00Z id=123e4567-e89b-12d3-a456-426614174000', 'read /tmp/build-4f9a8c2b1d/out.txt 0x7ffd1234'].join('\n');
  const r = await call('exact.logsum', { text });
  assert.deepEqual(r.data.repeated_lines[0], { count: 5, first_line: 1, text: 'retrying...' });
  const g = r.data.template_groups.find((x) => x.count === 2);
  assert.ok(g && g.example.startsWith('user 12'));
  assert.equal(r.data.distinct_templates, 3);
});

test('python and JS stack traces; exit hint', async () => {
  const text = ['start', 'Traceback (most recent call last):', '  File "/a.py", line 3, in <module>', '    main()', '  File "/b.py", line 9, in main', '    boom()', 'ValueError: bad value',
    'Error: kaput', '    at foo (/x.js:1:1)', '    at bar (/y.js:2:2)', '    at baz (/z.js:3:3)', 'done', 'Process finished with exit code 2'].join('\n');
  const r = await call('exact.logsum', { text });
  const [py, js] = r.data.stack_traces.listed;
  assert.equal(r.data.stack_traces.total, 2);
  assert.equal(py.first_frame, 'File "/a.py", line 3, in <module>'); assert.equal(py.last_frame, 'File "/b.py", line 9, in main'); assert.equal(py.message, 'ValueError: bad value');
  assert.equal(js.frames, 3); assert.equal(js.header, 'Error: kaput'); assert.match(js.last_frame, /baz/);
  assert.equal(r.data.exit_hint.code, 2);
  assert.ok(r.data.errors.listed.some((e) => e.text.startsWith('Traceback')));
});

test('bad input', async () => {
  assert.equal((await call('exact.logsum', {})).error.code, 'bad_input');
  assert.equal((await call('exact.logsum', { text: 'x', max_chars: 'abc' })).error.code, 'bad_input');
  assert.equal((await call('exact.logsum', { text: 'x', max_chars: 10 })).error.code, 'bad_input');
  assert.equal((await call('exact.logsum', { path: '/tmp' })).error.code, 'bad_input');
});
