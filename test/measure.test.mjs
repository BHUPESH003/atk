import test from 'node:test';
import assert from 'node:assert/strict';
import { call, tools, search } from '../src/registry.mjs';

test('exact.measure separates bytes, codepoints and graphemes', async () => {
  // family emoji = 1 grapheme, 5 code points (3 people + 2 ZWJ), 18 bytes
  const r = await call('exact.measure', { text: '👨‍👩‍👧 hi\n' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, { bytes: 18 + 4, codepoints: 5 + 4, graphemes: 1 + 4, words: 1, lines: 1 });
});

test('unknown tool and missing input fail with structured errors', async () => {
  assert.equal((await call('nope.nope')).error.code, 'unknown_tool');
  assert.equal((await call('exact.measure', {})).error.code, 'bad_input');
});

test('registry lists and searches', async () => {
  assert.ok((await tools()).length >= 1);
  assert.equal((await search('grapheme')).length, 1);
});
