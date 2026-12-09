#!/usr/bin/env node
// atk init [--write FILE] | atk doctor | atk list [--json] | atk search <query> | atk mcp [--domains a,b] | atk <domain> <tool> [--key value ...] | atk <domain> <tool> --json '{"k":"v"}'
// Text may also be piped on stdin when the tool declares a `text` input. Output is always JSON on stdout.
import { tools, search, call } from './registry.mjs';

const [a, b, ...rest] = process.argv.slice(2);
const print = (o) => console.log(JSON.stringify(o, null, 2));
const brief = (t) => ({ id: t.id, summary: t.summary, input: t.input });

if (!a || a === '--help' || a === 'help') {
  const ts = await tools();
  const domains = [...new Set(ts.map((t) => t.id.split('.')[0]))];
  print({ usage: 'atk <domain> <tool> [--key value]  |  atk list  |  atk search <query>', domains });
} else if (a === 'list') {
  print((await tools()).map(brief));
} else if (a === 'doctor') {
  // Which wrapped backends are installed? Tools declare meta.needs = [{bin|py, hint, license, optional}].
  const { which, run } = await import('./lib/run.mjs');
  const out = [];
  for (const t of await tools()) {
    const needs = [];
    for (const n of t.needs ?? []) {
      const found = n.bin ? which(n.bin) : (await run('python3', ['-c', `import ${n.py}`])).code === 0;
      needs.push({ ...n, found: Boolean(found) });
    }
    out.push({ tool: t.id, ready: needs.every((n) => n.found || n.optional), needs });
  }
  print(out);
} else if (a === 'init') {
  // atk init            -> print the guidance block and the MCP registration commands
  // atk init --write F  -> append the guidance block to F (CLAUDE.md, AGENTS.md ...), idempotent
  const { GUIDANCE } = await import('./lib/guidance.mjs');
  const { readFileSync, writeFileSync, existsSync } = await import('node:fs');
  const block = `<!-- atk:start -->\n## atk tools\n${GUIDANCE}\n<!-- atk:end -->\n`;
  const i = process.argv.indexOf('--write');
  if (i < 0) {
    print({ guidance: GUIDANCE, register: { 'claude-code': 'claude mcp add --scope user atk -- npx -y @10kdevs/atk mcp', codex: 'codex mcp add atk -- npx -y @10kdevs/atk mcp', 'json-config (Cursor, Claude Desktop, others)': { mcpServers: { atk: { command: 'npx', args: ['-y', '@10kdevs/atk', 'mcp'] } } } }, instruction_file: 'atk init --write CLAUDE.md   (or AGENTS.md)' });
  } else {
    const f = process.argv[i + 1];
    if (!f) { print({ ok: false, error: { code: 'bad_input', message: '--write needs a file name' } }); process.exitCode = 1; }
    else {
      const cur = existsSync(f) ? readFileSync(f, 'utf8') : '';
      const next = cur.includes('<!-- atk:start -->') ? cur.replace(/<!-- atk:start -->[\s\S]*?<!-- atk:end -->\n?/, block) : cur + (cur && !cur.endsWith('\n') ? '\n' : '') + (cur ? '\n' : '') + block;
      writeFileSync(f, next);
      print({ ok: true, wrote: f, updated_existing_block: cur.includes('<!-- atk:start -->') });
    }
  }
} else if (a === 'mcp') {
  const args = [b, ...rest];
  const flag = args[args.indexOf('--domains') + 1] ?? '';
  (await import('./mcp.mjs')).serve({ domains: args.includes('--domains') ? flag.split(',').filter(Boolean) : [] });
} else if (a === 'search') {
  print((await search([b, ...rest].join(' '))).map(brief));
} else {
  const id = `${a}.${b}`;
  const input = {};
  for (let i = 0; i < rest.length; i++) {
    if (!rest[i].startsWith('--')) continue;
    const k = rest[i].slice(2);
    const v = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true;
    if (k === 'json') Object.assign(input, JSON.parse(v));
    else input[k] = v;
  }
  const t = (await tools()).find((t) => t.id === id);
  if (t?.input?.text && input.text === undefined && !process.stdin.isTTY) {
    input.text = await new Promise((r) => { let s = ''; process.stdin.on('data', (d) => (s += d)).on('end', () => r(s)); });
  }
  const res = await call(id, input);
  print(res);
  process.exitCode = res.ok ? 0 : 1;
}
