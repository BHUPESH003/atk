import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '../src/lib/run.mjs';

test('atk init --write appends once, then updates in place', async () => {
  const f = path.join(mkdtempSync(path.join(tmpdir(), 'atk-init-')), 'CLAUDE.md');
  writeFileSync(f, '# mine\n');
  const cli = path.resolve(import.meta.dirname, '../src/cli.mjs');
  for (let i = 0; i < 2; i++) assert.equal((await run('node', [cli, 'init', '--write', f])).code, 0);
  const s = readFileSync(f, 'utf8');
  assert.equal(s.split('<!-- atk:start -->').length, 2);
  assert.ok(s.startsWith('# mine'));
  assert.ok(JSON.parse((await run('node', [cli, 'init'])).stdout).register['claude-code'].includes('mcp add'));
});

test('--help prints tool metadata instead of running; unknown tool is not_found; --skill writes SKILL.md', async () => {
  const cli = path.resolve(import.meta.dirname, '../src/cli.mjs');
  const h = JSON.parse((await run('node', [cli, 'doc', 'probe', '--help'])).stdout);
  assert.equal(h.id, 'doc.probe');
  assert.ok(h.input.path);
  assert.ok(JSON.parse((await run('node', [cli, 'doc', '--help'])).stdout).tools.length >= 5);
  const bad = await run('node', [cli, 'nope', 'x', '--help']);
  assert.equal(bad.code, 1);
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'atk-skill-')), 'atk');
  assert.equal((await run('node', [cli, 'init', '--skill', dir])).code, 0);
  assert.match(readFileSync(path.join(dir, 'SKILL.md'), 'utf8'), /^---\nname: atk\ndescription: .+\n---\n/);
});

test('CLI does not read stdin as text when --path is given (non-TTY agent shells)', async () => {
  const cli = path.resolve(import.meta.dirname, '../src/cli.mjs');
  const f = path.join(mkdtempSync(path.join(tmpdir(), 'atk-stdin-')), 'a.log');
  writeFileSync(f, 'a\nb\nb\nb\n');
  const r = JSON.parse((await run('node', [cli, 'exact', 'logsum', '--path', f], { input: '' })).stdout);
  assert.equal(r.ok, true, JSON.stringify(r));
});
