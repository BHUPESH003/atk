import test from 'node:test';
import assert from 'node:assert/strict';
import { run, which, inputFile, cap, missing } from '../src/lib/run.mjs';

test('run: captures output, reports missing binaries, never uses a shell', async () => {
  const r = await run('node', ['-e', 'console.log("a;b $HOME")']);
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), 'a;b $HOME'); // no shell expansion
  assert.deepEqual(await run('definitely-not-a-binary-xyz', []), { missing: true, bin: 'definitely-not-a-binary-xyz' });
  assert.equal(which('definitely-not-a-binary-xyz'), null);
  assert.equal(missing('x', 'apt install x').error.code, 'missing_dependency');
});

test('run: enforces timeout and output cap', async () => {
  assert.equal((await run('node', ['-e', 'setTimeout(()=>{},5000)'], { timeout: 200 })).killedBy, 'timeout');
  const r = await run('node', ['-e', 'process.stdout.write("x".repeat(100000))'], { maxBytes: 1000 });
  assert.equal(r.truncated, true);
  assert.ok(r.stdout.length <= 70000);
});

test('inputFile and cap', () => {
  assert.equal(inputFile('/no/such/file').error.error.code, 'not_found');
  assert.equal(inputFile('/tmp').error.error.code, 'bad_input');
  assert.equal(inputFile(import.meta.filename).size > 0, true);
  assert.deepEqual(cap('abcdef', 3), { text: 'abc', truncated: true });
});
