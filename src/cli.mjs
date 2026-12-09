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
  if (process.argv.includes('--skill')) {
    // atk init --skill [DIR]  -> install a Claude Code skill (default ~/.claude/skills/atk); generated from the same guidance
    const { mkdirSync } = await import('node:fs');
    const os = await import('node:os'), pth = await import('node:path');
    const j = process.argv.indexOf('--skill');
    const dir = process.argv[j + 1] && !process.argv[j + 1].startsWith('--') ? process.argv[j + 1] : pth.join(os.homedir(), '.claude', 'skills', 'atk');
    mkdirSync(dir, { recursive: true });
    const md = `---\nname: atk\ndescription: Use for PDFs (probe/text/grep/tables/OCR), large CSV/TSV/Parquet/Excel files, scrubbing secrets or personal data from logs and files, huge command or test output, untrusted archives, oversized images, video/audio clips, timezone/DST conversions and exact text counts. Runs bounded, verified atk tools instead of ad-hoc scripts.\n---\n\n${GUIDANCE}\n\nIf the atk MCP tools are not available, use the CLI: "npx -y @10kdevs/atk <domain> <tool> --help" shows a tool's inputs; "atk doctor" lists missing backends.\n`;
    writeFileSync(pth.join(dir, 'SKILL.md'), md);
    print({ ok: true, wrote: pth.join(dir, 'SKILL.md') });
  } else if (i < 0) {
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
  const all = await tools();
  const wantsHelp = rest.includes('--help') || rest.includes('-h') || b === '--help' || b === 'help';
  if (!b || b.startsWith('-') || wantsHelp) {
    const inDomain = all.filter((t) => t.id.startsWith(`${a}.`));
    const t = all.find((t) => t.id === `${a}.${b}`);
    if (t) print({ id: t.id, summary: t.summary, input: t.input, needs: t.needs ?? [], usage: `atk ${a} ${b} ${Object.keys(t.input ?? {}).slice(0, 2).map((k) => `--${k} <${k}>`).join(' ')}`.trim(), note: 'Run with --json \'{"key":"value"}\' for several inputs. Output is JSON: {ok,data,warnings,truncated}.' });
    else if (inDomain.length) print({ domain: a, tools: inDomain.map(brief) });
    else { print({ ok: false, error: { code: 'not_found', message: `no tool or domain "${a}"; try: atk list` } }); process.exitCode = 1; }
    process.exit();
  }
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
  // Read stdin only when no file-ish input was given: agent shells are non-TTY, and `--path x` must not also read (empty) stdin as text.
  if (t?.input?.text && input.text === undefined && input.path === undefined && !process.stdin.isTTY) {
    input.text = await new Promise((r) => { let s = ''; process.stdin.on('data', (d) => (s += d)).on('end', () => r(s)); });
  }
  const res = await call(id, input);
  print(res);
  process.exitCode = res.ok ? 0 : 1;
}
