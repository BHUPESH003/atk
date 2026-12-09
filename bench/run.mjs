#!/usr/bin/env node
// A/B benchmark: the same headless Claude Code run on the same task, once WITHOUT atk (baseline) and once WITH atk
// (MCP server + skill). Both arms run in the same Docker image (same system tools, e.g. tesseract, qpdf), clean HOME,
// fresh fixture dir. Scoring is deterministic (bench/tasks.mjs). This spends your Claude quota: nothing runs unless you call it.
//   node bench/run.mjs --arms baseline,atk --tasks pdf-needle,csv-sum --model sonnet --image agent-toolkit-loop:latest
//   add --set real for the real-world public files (run bench/fetch-data.sh first)
//   node bench/run.mjs --dry     (set up fixtures and print the commands only; no model calls)
import { mkdirSync, writeFileSync, copyFileSync, appendFileSync, rmSync, readFileSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  if (i < 0) return d;
  const v = process.argv[i + 1];
  return !v || v.startsWith('--') ? true : v;
};
const { tasks } = await import({ real: './real-tasks.mjs', hard: './hard-tasks.mjs' }[arg('set', '')] ?? './tasks.mjs');
import { call } from '../src/registry.mjs';
import { which } from '../src/lib/run.mjs';

// API key: from the environment or bench/.env (gitignored), never from argv. It reaches the container as `-e ANTHROPIC_API_KEY`
// (inherited, so it is not on any command line). Everything we save or print goes through redact().
try {
  for (const l of readFileSync(path.join(import.meta.dirname, '.env'), 'utf8').split('\n')) {
    const m = l.match(/^\s*ANTHROPIC_API_KEY\s*=\s*(.+?)\s*$/);
    if (m && !process.env.ANTHROPIC_API_KEY) process.env.ANTHROPIC_API_KEY = m[1].replace(/^["']|["']$/g, '');
  }
} catch { /* no .env */ }
const KEY = process.env.ANTHROPIC_API_KEY || '';
// 1) exact-value replace (the only guarantee for a key we know), 2) key-shaped pattern, 3) atk scrub.secrets when gitleaks exists.
const redact = (v) => {
  let t = typeof v === 'string' ? v : JSON.stringify(v ?? '');
  if (KEY) t = t.split(KEY).join('[REDACTED]');
  t = t.replace(/sk-ant-[A-Za-z0-9_-]{16,}/g, '[REDACTED]');
  return t;
};
const redactDeep = async (t) => {
  let r = redact(t);
  if (which('gitleaks')) { const x = await call('scrub.secrets', { text: r, mode: 'redact' }); if (x.ok && typeof x.data?.text === 'string') r = x.data.text; }
  return r;
};

const arms = String(arg('arms', 'baseline,atk')).split(',');
const want = arg('tasks', 'all');
const model = arg('model', 'sonnet');
const image = arg('image', 'agent-toolkit-loop:latest');
const timeoutS = Number(arg('timeout', 600));
const maxTurns = String(arg('max-turns', 30));
const runs = Number(arg('runs', 1));
const dry = process.argv.includes('--dry');
const root = path.resolve(import.meta.dirname, '..');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const base = path.join(root, 'bench', 'work', stamp);
const uid = process.getuid?.() ?? 1000;

// Clean HOME per arm: only the login credentials, no user settings, skills or MCP servers. Removed after the run.
const homeFor = (arm) => {
  const h = path.join(base, `home-${arm}`);
  mkdirSync(path.join(h, '.claude'), { recursive: true });
  if (!dry && !KEY) copyFileSync(path.join(os.homedir(), '.claude', '.credentials.json'), path.join(h, '.claude', '.credentials.json'));
  const me = dry || KEY ? {} : JSON.parse(readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8'));
  // Login identity only (the org policy check needs the account); no projects, MCP servers or settings.
  writeFileSync(path.join(h, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, userID: me.userID, oauthAccount: me.oauthAccount }));
  if (arm === 'atk') execFileSync('node', [path.join(root, 'src/cli.mjs'), 'init', '--skill', path.join(h, '.claude', 'skills', 'atk')]);
  return h;
};

function runOne(arm, task, home, rep) {
  const dir = path.join(base, arm, runs > 1 ? `${task.id}-r${rep}` : task.id);
  mkdirSync(dir, { recursive: true });
  task.setup(dir);
  const mcp = arm === 'atk' ? { mcpServers: { atk: { command: 'node', args: ['/atk/src/cli.mjs', 'mcp'] } } } : { mcpServers: {} };
  const cmd = ['run', '--rm', '-u', `${uid}:${uid}`, '-v', `${home}:/home/node`, '-v', `${dir}:/w`, '-v', `${root}:/atk:ro`, '-w', '/w', '-e', 'HOME=/home/node', ...(KEY ? ['-e', 'ANTHROPIC_API_KEY'] : []),
    image, 'claude', '-p', task.prompt, '--output-format', 'stream-json', '--verbose', '--model', model, '--max-turns', maxTurns,
    '--permission-mode', 'bypassPermissions', '--strict-mcp-config', '--mcp-config', JSON.stringify(mcp)];
  if (dry) { console.log(`[dry] ${arm}/${task.id}: fixtures ready in ${dir}`); return Promise.resolve(null); }
  return new Promise((resolve) => {
    const c = spawn('docker', cmd, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const t = setTimeout(() => c.kill('SIGKILL'), timeoutS * 1000);
    c.stdout.on('data', (d) => (out += d));
    c.on('close', async () => {
      clearTimeout(t);
      let result = {};
      const tools = {};
      for (const l of out.split('\n')) {
        try {
          const e = JSON.parse(l);
          if (e.type === 'result') result = e;
          if (e.type === 'assistant') for (const b of e.message?.content ?? []) if (b.type === 'tool_use') tools[b.name] = (tools[b.name] ?? 0) + 1;
        } catch { /* not a JSON line */ }
      }
      const answer = await redactDeep(result.result ?? '');
      const chk = task.check(dir, answer);
      chk.why = redact(chk.why);
      const u = result.usage ?? {};
      resolve({
        arm, task: task.id, rep, pass: chk.pass, why: chk.why, turns: result.num_turns, cost_usd: result.total_cost_usd, seconds: Math.round((result.duration_ms ?? 0) / 1000),
        out_tokens: u.output_tokens, in_tokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), tools,
        error: result.is_error || !result.type ? (answer.slice(0, 200) || 'no result event') : undefined,
        stderr: undefined,
      });
    });
  });
}

mkdirSync(base, { recursive: true });
if (!dry && !KEY) console.log('no ANTHROPIC_API_KEY set: using your Claude login (will fail if your org blocks headless subscription use)');
const homes = Object.fromEntries(arms.map((a) => [a, homeFor(a)]));
const list = tasks.filter((t) => want === 'all' || String(want).split(',').includes(t.id));
const rows = [];
for (const t of list) {
  for (let rep = 1; rep <= runs; rep++) for (const a of arms) {
    const r = await runOne(a, t, homes[a], rep);
    if (!r) continue;
    rows.push(r);
    appendFileSync(path.join(base, 'results.jsonl'), JSON.stringify(r) + '\n');
    console.log(`${a.padEnd(8)} ${t.id.padEnd(12)} r${rep} ${r.pass ? 'PASS' : 'FAIL'}  turns=${r.turns} cost=$${(r.cost_usd ?? 0).toFixed(3)} ${r.seconds}s tools=${JSON.stringify(r.tools)} ${r.pass ? '' : '(' + r.why + ')'}${r.error ? ' ERROR: ' + r.error : ''}`);
  }
}
for (const a of arms) rmSync(homes[a], { recursive: true, force: true }); // never leave credential copies behind
if (rows.length) {
  const md = ['| task | arm | pass | turns | cost $ | in tok | out tok | s |', '|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.task} | ${r.arm} | ${r.pass ? 'yes' : 'NO'} | ${r.turns} | ${(r.cost_usd ?? 0).toFixed(3)} | ${r.in_tokens} | ${r.out_tokens} | ${r.seconds} |`)].join('\n');
  const med = (xs) => { const v = xs.filter((x) => x != null).sort((p, q) => p - q); return v.length ? v[Math.floor(v.length / 2)] : 0; };
  const agg = ['', '| task | arm | pass | median turns | median cost $ | median in tok | median s |', '|---|---|---|---|---|---|---|'];
  for (const t of list) for (const a of arms) {
    const rs = rows.filter((r) => r.task === t.id && r.arm === a);
    if (rs.length) agg.push(`| ${t.id} | ${a} | ${rs.filter((r) => r.pass).length}/${rs.length} | ${med(rs.map((r) => r.turns))} | ${med(rs.map((r) => r.cost_usd)).toFixed(3)} | ${med(rs.map((r) => r.in_tokens))} | ${med(rs.map((r) => r.seconds))} |`);
  }
  for (const a of arms) { const rs = rows.filter((r) => r.arm === a); agg.push(`| **all** | ${a} | ${rs.filter((r) => r.pass).length}/${rs.length} | | ${rs.reduce((x, r) => x + (r.cost_usd ?? 0), 0).toFixed(3)} total | | |`); }
  writeFileSync(path.join(base, 'summary.md'), md + '\n' + agg.join('\n') + '\n');
  console.log(`\n${agg.join('\n')}\n\nsaved: bench/work/${stamp}/summary.md`);
}
