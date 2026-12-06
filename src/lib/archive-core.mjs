// Shared archive helpers: `7z l -slt` parsing, safety analysis, safe extraction. Not auto-registered.
// ponytail: only the 7z backend is implemented (bsdtar not installed to test against; add a parser when it is).
import { mkdirSync, readdirSync, lstatSync, readlinkSync, realpathSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fail, inputFile, run, which } from './run.mjs';

export const DEFAULTS = { maxTotalBytes: 500 * 1024 * 1024, maxEntries: 10000, maxRatio: 200 };
const MODE_RE = /(?:^|\s)([-dlcbps])[-rwxsStT]{9}(?=\s|$)/;

// Parse `7z l -slt` output -> {type, entries:[...]} (entries in archive order).
export function parseSlt(text) {
  const [head, ...rest] = text.split(/\r?\n----------\r?\n/);
  const type = /^Type = (.*)$/m.exec(head)?.[1]?.trim() ?? null;
  const entries = [];
  for (const block of rest.join('\n----------\n').split(/\r?\n\r?\n/)) {
    const kv = {};
    for (const line of block.split(/\r?\n/)) {
      const i = line.indexOf(' = ');
      if (i > 0) kv[line.slice(0, i)] = line.slice(i + 3);
      else if (line.endsWith(' =')) kv[line.slice(0, -2)] = '';
    }
    if (kv.Path === undefined) continue;
    const modeStr = `${kv.Mode ?? ''} ${kv.Attributes ?? ''}`;
    const kind = MODE_RE.exec(modeStr)?.[1] ?? null;
    const num = (v) => (v === undefined || v === '' ? null : Number(v));
    entries.push({
      name: kv.Path,
      size: num(kv.Size),
      packed: num(kv['Packed Size']),
      is_dir: kv.Folder === '+' || kind === 'd',
      is_symlink: kind === 'l' || !!kv['Symbolic Link'],
      is_hardlink: !!kv['Hard Link'],
      is_device: kind === 'c' || kind === 'b' || kind === 'p' || kind === 's' || (!!kv['Device Major'] && kv['Device Major'] !== '0'),
      link_target: kv['Symbolic Link'] || kv['Hard Link'] || null,
      encrypted: kv.Encrypted === '+',
      mtime: kv.Modified || null,
    });
  }
  return { type, entries };
}

const segs = (n) => n.split(/[\\/]/);
const badTarget = (t) => t === null || /^([\\/]|[A-Za-z]:)/.test(t) || segs(t).includes('..');

// Conservative safety analysis. Returns metrics plus `safe_to_extract` and `reasons` (strings "code: examples").
export function analyze(entries, { archiveSize = 0, maxTotalBytes = DEFAULTS.maxTotalBytes, maxEntries = DEFAULTS.maxEntries, maxRatio = DEFAULTS.maxRatio } = {}) {
  const bad = {}; // code -> [names]
  const flag = (code, name) => (bad[code] ??= []).push(name);
  const seen = new Set(), symlinks = [];
  let total = 0, maxR = 0, links = 0, hard = 0, dev = 0;
  for (const e of entries) {
    const n = e.name;
    total += e.size ?? 0;
    if (/^([\\/]|[A-Za-z]:)/.test(n)) flag('absolute_path', n);
    if (segs(n).includes('..')) flag('path_traversal', n);
    if (/[\x00-\x1f]/.test(n)) flag('control_chars_in_name', JSON.stringify(n));
    const norm = segs(n).filter((s) => s && s !== '.').join('/');
    if (seen.has(norm)) flag('duplicate_name', n); else seen.add(norm);
    if (e.is_symlink) { links++; symlinks.push(norm); if (badTarget(e.link_target)) flag(e.link_target === null ? 'symlink_unknown_target' : 'symlink_escape', `${n} -> ${e.link_target ?? '?'}`); }
    if (e.is_hardlink) { hard++; if (badTarget(e.link_target)) flag('hardlink_escape', `${n} -> ${e.link_target}`); }
    if (e.is_device) { dev++; flag('device_or_special_file', n); }
    if (e.encrypted) flag('encrypted', n);
    if (e.size > 0 && e.packed > 0) maxR = Math.max(maxR, e.size / e.packed);
  }
  for (const e of entries) if (symlinks.some((s) => segs(e.name).filter((x) => x && x !== '.').join('/').startsWith(s + '/'))) flag('write_through_symlink', e.name);
  if (archiveSize > 0) maxR = Math.max(maxR, total / archiveSize);
  if (entries.length > maxEntries) flag('too_many_entries', `${entries.length} > ${maxEntries}`);
  if (total > maxTotalBytes) flag('too_large_total', `${total} > ${maxTotalBytes}`);
  if (maxR > maxRatio) flag('ratio_exceeded', `${maxR.toFixed(1)} > ${maxRatio}`);
  const reasons = Object.entries(bad).sort().map(([c, l]) => `${c}: ${l.slice(0, 3).join(', ')}${l.length > 3 ? ` (+${l.length - 3} more)` : ''}`);
  return {
    entry_count: entries.length, total_uncompressed_bytes: total, max_ratio: Math.round(maxR * 10) / 10,
    symlink_count: links, hardlink_count: hard, device_count: dev,
    duplicate_names: bad.duplicate_name?.length ?? 0,
    safe_to_extract: reasons.length === 0, reasons,
  };
}

// List via 7z. Returns {error} | {type, entries, archiveSize, engine, truncated}.
export async function listArchive(p) {
  const f = inputFile(p, { maxBytes: 4 * 1024 ** 3 });
  if (f.error) return { error: f.error };
  const bin = which('7z') ? '7z' : null;
  if (!bin) return { error: fail('missing_dependency', '7z not found on PATH', { binary: '7z', hint: 'apt install 7zip (or p7zip-full)' }) };
  const r = await run('7z', ['l', '-slt', '-bd', '--', f.path], { timeout: 60_000, maxBytes: 64_000_000 });
  if (r.killedBy === 'timeout') return { error: fail('timeout', '7z listing timed out') };
  if (r.error) return { error: fail('tool_failed', r.error) };
  if (!r.truncated && (r.code === 2 || r.code === 7 || !/^Type = /m.test(r.stdout)))
    return { error: fail('unsupported', `not a readable archive: ${(r.stderr || r.stdout).split('\n').find((l) => /ERROR|Can not/.test(l)) ?? 'unknown 7z error'}`) };
  const { type, entries } = parseSlt(r.stdout);
  return { type, entries, archiveSize: f.size, truncated: r.truncated, engine: '7z', path: f.path };
}

const within = (root, p) => p === root || p.startsWith(root + path.sep);

// Walk the extraction dir; returns {error?: string, files:[{name,size}], total}.
export function verifyTree(out, { maxTotalBytes, maxEntries }) {
  const root = realpathSync(out), files = [];
  let total = 0, count = 0, err = null;
  const walk = (d) => {
    for (const de of readdirSync(d, { withFileTypes: true })) {
      if (err) return;
      const full = path.join(d, de.name), st = lstatSync(full);
      if (++count > maxEntries) { err = `more than ${maxEntries} entries on disk`; return; }
      if (st.isSymbolicLink()) {
        const tgt = path.resolve(path.dirname(full), readlinkSync(full));
        let real = tgt;
        try { real = realpathSync(full); } catch {}
        if (!within(root, tgt) || !within(root, real)) { err = `symlink escapes output dir: ${path.relative(root, full)}`; return; }
        files.push({ name: path.relative(root, full), size: 0 });
      } else if (st.isDirectory()) {
        if (!within(root, realpathSync(full))) { err = `directory escapes output dir: ${full}`; return; }
        walk(full);
      } else if (st.isFile()) {
        if (!within(root, realpathSync(full))) { err = `file escapes output dir: ${full}`; return; }
        total += st.size; files.push({ name: path.relative(root, full), size: st.size });
        if (total > maxTotalBytes) { err = `extracted ${total}+ bytes (cap ${maxTotalBytes})`; return; }
      } else { err = `special file on disk: ${path.relative(root, full)}`; return; }
    }
  };
  walk(root);
  files.sort((a, b) => (a.name < b.name ? -1 : 1));
  return { error: err, files, total };
}

const clean = (out, created) => {
  if (created) rmSync(out, { recursive: true, force: true });
  else for (const n of readdirSync(out)) rmSync(path.join(out, n), { recursive: true, force: true });
};

export async function extractSafe({ path: p, output_dir, max_total_bytes, max_entries, max_ratio, only }) {
  if (!output_dir || typeof output_dir !== 'string') return fail('bad_input', 'output_dir is required');
  const lim = { maxTotalBytes: max_total_bytes > 0 ? max_total_bytes : DEFAULTS.maxTotalBytes, maxEntries: max_entries > 0 ? max_entries : DEFAULTS.maxEntries, maxRatio: max_ratio > 0 ? max_ratio : DEFAULTS.maxRatio };
  const out = path.resolve(output_dir);
  const l = await listArchive(p);
  if (l.error) return l.error;
  if (l.truncated) return fail('too_large', 'archive listing too large to analyse');
  const all = analyze(l.entries, { archiveSize: l.archiveSize, ...lim, maxEntries: Infinity, maxTotalBytes: Infinity, maxRatio: Infinity });
  let names = [];
  let selected = l.entries;
  if (only) {
    names = only.split(',').map((s) => s.trim()).filter(Boolean);
    if (names.some((n) => /[*?\[\]]|^-/.test(n))) return fail('bad_input', 'only: names must be exact (no wildcards, no leading "-")');
    const have = new Set(l.entries.map((e) => e.name));
    const miss = names.filter((n) => !have.has(n));
    if (miss.length) return fail('bad_input', `not in archive: ${miss.slice(0, 5).join(', ')}`);
    selected = l.entries.filter((e) => names.includes(e.name));
  }
  const sel = analyze(selected, { archiveSize: only ? 0 : l.archiveSize, ...lim });
  const reasons = [...all.reasons, ...sel.reasons.filter((r) => /^(too_many|too_large|ratio_)/.test(r))];
  if (reasons.length) return fail('unsafe_input', `refusing to extract: ${reasons.join('; ')}`, { reasons });
  // output dir: must not exist, or be an empty directory
  let created = false;
  try {
    let st = null;
    try { st = statSync(out); } catch {}
    if (st) {
      if (!st.isDirectory() || readdirSync(out).length) return fail('bad_input', 'output_dir must not exist or must be an empty directory');
    } else { mkdirSync(out, { recursive: true }); created = true; }
  } catch (e) { return fail('tool_failed', `cannot prepare output_dir: ${e.message}`); }
  // -spd: no wildcard matching; -snl not given, so links are not recreated as links by 7z; no password switch (stdin is closed).
  const r = await run('7z', ['x', `-o${out}`, '-y', '-bd', '-spd', '--', l.path, ...names], { timeout: 120_000, maxBytes: 2_000_000 });
  if (r.killedBy === 'timeout' || r.error || (r.code ?? 2) >= 2) {
    clean(out, created);
    return fail(r.killedBy === 'timeout' ? 'timeout' : 'tool_failed', r.error ?? (r.killedBy ? '7z timed out' : `7z exited ${r.code}: ${r.stderr.slice(0, 300)}`));
  }
  let v;
  try { v = verifyTree(out, lim); } catch (e) { v = { error: `verify failed: ${e.message}` }; }
  if (v.error) { clean(out, created); return fail('unsafe_input', `post-extract verification failed, output removed: ${v.error}`); }
  return { ok: true, engine: '7z', output_dir: out, files: v.files, total_bytes: v.total, warnings: r.code === 1 ? ['7z reported non-fatal warnings'] : [] , type: l.type };
}
