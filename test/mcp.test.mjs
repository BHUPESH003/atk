import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { handle, result, MAX_RESULT_CHARS } from '../src/mcp.mjs';
import { tools } from '../src/registry.mjs';

const req = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params });
const callTool = async (name, args, opts) => (await handle(req('tools/call', { name, arguments: args }), opts)).result;

test('initialize echoes a supported version, falls back otherwise', async () => {
  assert.equal((await handle(req('initialize', { protocolVersion: '2025-06-18' }))).result.protocolVersion, '2025-06-18');
  const r = (await handle(req('initialize', { protocolVersion: '1999-01-01' }))).result;
  assert.equal(r.protocolVersion, '2025-11-25');
  assert.deepEqual(r.capabilities, { tools: {} });
});

test('notifications get no response; unknown methods and bad envelopes get JSON-RPC errors', async () => {
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.equal((await handle(req('nope/nope'))).error.code, -32601);
  assert.equal((await handle({ id: 3, method: 'ping' })).error.code, -32600);
  assert.deepEqual((await handle(req('ping'))).result, {});
});

test('tools/list: three meta tools by default, leaves only for --domains', async () => {
  const names = async (o) => (await handle(req('tools/list'), o)).result.tools.map((t) => t.name);
  assert.deepEqual(await names(), ['atk_domains', 'atk_search', 'atk_run']);
  assert.ok((await names({ domains: ['exact'] })).includes('exact_measure'));
  assert.ok(!(await names({ domains: ['doc'] })).includes('exact_measure'));
});

test('atk_domains / atk_search / atk_run return the same data as the registry', async () => {
  const d = await callTool('atk_domains', {});
  assert.ok(d.structuredContent.data.exact.includes('exact.measure'));
  const s = await callTool('atk_search', { query: 'grapheme' });
  assert.equal(s.structuredContent.data[0].id, 'exact.measure');
  const r = await callTool('atk_run', { tool: 'exact.measure', input: { text: 'a👍' } });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.data.graphemes, 2);
  assert.deepEqual(JSON.parse(r.content[0].text), r.structuredContent);
});

test('tool errors come back as isError results, not protocol errors', async () => {
  assert.equal((await callTool('atk_run', { tool: 'nope.nope' })).structuredContent.error.code, 'unknown_tool');
  assert.equal((await callTool('atk_run', { tool: 'exact.measure', input: 'x' })).structuredContent.error.code, 'bad_input');
  assert.equal((await callTool('atk_search', {})).isError, true);
  // leaf not enabled -> unknown
  assert.equal((await callTool('exact_measure', { text: 'x' })).structuredContent.error.code, 'unknown_tool');
  assert.equal((await callTool('exact_measure', { text: 'x' }, { domains: ['exact'] })).isError, false);
});

test('oversized results are replaced by output_too_large', () => {
  const r = result({ ok: true, data: 'x'.repeat(MAX_RESULT_CHARS), warnings: [], truncated: false });
  assert.equal(r.isError, true);
  assert.equal(r.structuredContent.error.code, 'output_too_large');
  assert.ok(r.content[0].text.length < 300);
});

test('stdio round-trip through `atk mcp`', async () => {
  const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
  const p = spawn(process.execPath, [cli, 'mcp', '--domains', 'exact']);
  const lines = [];
  let buf = '';
  const done = new Promise((resolve) => p.stdout.on('data', (d) => {
    buf += d;
    const parts = buf.split('\n');
    buf = parts.pop();
    lines.push(...parts);
    if (lines.length >= 4) resolve();
  }));
  const send = (o) => p.stdin.write((typeof o === 'string' ? o : JSON.stringify(o)) + '\n');
  send(req('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '0' } }, 1));
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send(req('tools/list', {}, 2));
  send(req('tools/call', { name: 'exact_measure', arguments: { text: 'hi' } }, 3));
  send('{not json');
  await done;
  p.kill();
  const out = lines.map((l) => JSON.parse(l));
  const byId = Object.fromEntries(out.filter((o) => o.id !== null).map((o) => [o.id, o]));
  assert.equal(byId[1].result.serverInfo.name, 'atk');
  const leaves = (await tools()).filter((t) => t.id.startsWith('exact.')).length;
  assert.equal(byId[2].result.tools.length, 3 + leaves); // 3 meta tools + every leaf of the `exact` domain
  assert.equal(byId[3].result.structuredContent.data.bytes, 2);
  assert.equal(out.find((o) => o.id === null).error.code, -32700);
});
