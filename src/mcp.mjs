// stdio MCP adapter over the registry: newline-delimited JSON-RPC 2.0 (initialize, ping, tools/list, tools/call).
// Always exposes three tools (atk_domains, atk_search, atk_run) so the tool list stays flat as the catalogue grows;
// `--domains doc,scrub` additionally exposes those domains' leaves directly (`doc_probe`, ...) for small deployments.
// Lives outside src/tools/ on purpose: it is an adapter, not a tool, and must not appear in `atk list`.
import { createInterface } from 'node:readline';
import { tools, search, call } from './registry.mjs';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
// Claude Code caps MCP results at 25K tokens, claude.ai at ~150K chars (docs/research/mcp_design_patterns.md).
// ponytail: char cap, not tokens (no tokenizer bundled). Tools enforce their own limits; this is the backstop.
export const MAX_RESULT_CHARS = 90_000;

const leafName = (id) => id.replace('.', '_');
const schema = (input = {}) => ({ type: 'object', properties: input });
const brief = (t) => ({ id: t.id, summary: t.summary, input: t.input });

const META_TOOLS = [
  {
    name: 'atk_domains',
    description: 'List atk domains and the tool ids in each. Start here, then atk_search or atk_run.',
    inputSchema: schema(),
    annotations: { readOnlyHint: true },
  },
  {
    name: 'atk_search',
    description: 'Find atk tools by words in their id or summary (all words must match). Returns id, summary, input schema.',
    inputSchema: { ...schema({ query: { type: 'string', description: 'e.g. "pdf text" or "secrets"' } }), required: ['query'] },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'atk_run',
    description: 'Run an atk tool by id (from atk_search). Returns {ok, data, warnings, truncated} or {ok:false, error}.',
    inputSchema: {
      ...schema({
        tool: { type: 'string', description: 'Tool id, e.g. "exact.measure"' },
        input: { type: 'object', description: 'Arguments for the tool, per its input schema' },
      }),
      required: ['tool'],
    },
  },
];

export function result(obj) {
  let text = JSON.stringify(obj);
  if (text.length > MAX_RESULT_CHARS) {
    obj = { ok: false, error: { code: 'output_too_large', message: `result was ${text.length} chars (cap ${MAX_RESULT_CHARS}); retry with tighter page/row/size limits` } };
    text = JSON.stringify(obj);
  }
  // structuredContent requires an object; search returns an array, so wrap it.
  const structured = Array.isArray(obj) ? { results: obj } : obj;
  return { content: [{ type: 'text', text }], structuredContent: structured, isError: obj?.ok === false };
}

async function callTool(name, args = {}, domains) {
  if (name === 'atk_domains') {
    const byDomain = {};
    for (const t of await tools()) (byDomain[t.id.split('.')[0]] ??= []).push(t.id);
    return result({ ok: true, data: byDomain, warnings: [], truncated: false });
  }
  if (name === 'atk_search') {
    if (typeof args.query !== 'string') return result({ ok: false, error: { code: 'bad_input', message: 'query is required' } });
    return result({ ok: true, data: (await search(args.query)).map(brief), warnings: [], truncated: false });
  }
  if (name === 'atk_run') {
    if (typeof args.tool !== 'string') return result({ ok: false, error: { code: 'bad_input', message: 'tool is required' } });
    if (args.input !== undefined && (typeof args.input !== 'object' || args.input === null || Array.isArray(args.input))) {
      return result({ ok: false, error: { code: 'bad_input', message: 'input must be an object' } });
    }
    return result(await call(args.tool, args.input ?? {}));
  }
  const leaf = (await tools()).find((t) => leafName(t.id) === name && domains.includes(t.id.split('.')[0]));
  if (leaf) return result(await call(leaf.id, args));
  return result({ ok: false, error: { code: 'unknown_tool', message: `no tool ${name}` } });
}

// Returns the JSON-RPC response object, or null for notifications.
export async function handle(msg, { domains = [] } = {}) {
  if (msg?.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
  }
  if (msg.id === undefined) return null; // notification (e.g. notifications/initialized): never answered
  const ok = (r) => ({ jsonrpc: '2.0', id: msg.id, result: r });
  switch (msg.method) {
    case 'initialize': {
      const asked = msg.params?.protocolVersion;
      return ok({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'atk', version: '0.0.0' },
        instructions: 'atk: bounded, checked tools for tasks agents fail at. atk_domains lists domains, atk_search finds a tool, atk_run runs it.',
      });
    }
    case 'ping':
      return ok({});
    case 'tools/list': {
      const leaves = (await tools())
        .filter((t) => domains.includes(t.id.split('.')[0]))
        .map((t) => ({ name: leafName(t.id), description: t.summary, inputSchema: schema(t.input) }));
      return ok({ tools: [...META_TOOLS, ...leaves] });
    }
    case 'tools/call':
      return ok(await callTool(msg.params?.name, msg.params?.arguments, domains));
    default:
      return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } };
  }
}

// ponytail: no batch requests (removed from the spec in 2025-06-18) and no cancellation; tools are short-lived.
export function serve({ domains = [], input = process.stdin, output = process.stdout } = {}) {
  const rl = createInterface({ input });
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
      return;
    }
    const res = await handle(msg, { domains });
    if (res) output.write(JSON.stringify(res) + '\n');
  });
  return rl;
}
