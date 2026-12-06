// Shared helpers for tools that wrap external software. Not auto-registered (only src/tools/*.mjs are).
// Rules baked in: never a shell (execFile-style args array), always a timeout, always an output cap,
// missing binaries are a structured error and never a silent fallback.
import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import path from 'node:path';

export const ok = (data, { warnings = [], truncated = false } = {}) => ({ ok: true, data, warnings, truncated });
export const fail = (code, message, extra = {}) => ({ ok: false, error: { code, message, ...extra } });
export const missing = (bin, hint = '') => fail('missing_dependency', `${bin} not found on PATH`, { binary: bin, hint });

export function which(bin) {
  for (const d of (process.env.PATH ?? '').split(path.delimiter)) {
    try { const p = path.join(d, bin); if (statSync(p).isFile()) return p; } catch {}
  }
  return null;
}

// Returns {missing:true,bin} | {error} | {code, stdout, stderr, truncated, killedBy}.
export function run(bin, args, { timeout = 60_000, maxBytes = 5_000_000, input, cwd, env } = {}) {
  return new Promise((resolve) => {
    if (!which(bin)) return resolve({ missing: true, bin });
    const c = spawn(bin, args, { cwd, env: env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [], err = [];
    let n = 0, truncated = false, killedBy = null;
    const t = setTimeout(() => { killedBy = 'timeout'; c.kill('SIGKILL'); }, timeout);
    c.stdout.on('data', (d) => {
      if (n < maxBytes) { out.push(d); n += d.length; }
      if (n >= maxBytes && !truncated) { truncated = true; killedBy ??= 'maxBytes'; c.kill('SIGKILL'); }
    });
    c.stderr.on('data', (d) => { if (err.length < 200) err.push(d); });
    c.on('error', (e) => { clearTimeout(t); resolve({ error: e.message }); });
    c.on('close', (code) => {
      clearTimeout(t);
      resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8').slice(0, 8000), truncated, killedBy });
    });
    c.stdin.on('error', () => {});
    c.stdin.end(input);
  });
}

// Validate a user-supplied input file. Returns {path,size} or {error: <fail() result>}.
export function inputFile(p, { maxBytes = 500 * 1024 * 1024 } = {}) {
  if (typeof p !== 'string' || !p) return { error: fail('bad_input', 'path is required') };
  const abs = path.resolve(p);
  let st;
  try { st = statSync(abs); } catch { return { error: fail('not_found', `no such file: ${p}`) }; }
  if (!st.isFile()) return { error: fail('bad_input', `not a regular file: ${p}`) };
  if (st.size > maxBytes) return { error: fail('too_large', `file is ${st.size} bytes (cap ${maxBytes})`) };
  return { path: abs, size: st.size };
}

// Cap a string; returns {text, truncated}.
export const cap = (s, n) => (s.length > n ? { text: s.slice(0, n), truncated: true } : { text: s, truncated: false });

// Rough token estimate (no tokenizer bundled): ~4 chars per token for English-like text. Label it as an estimate.
export const estTokens = (s) => Math.ceil(s.length / 4);
