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
