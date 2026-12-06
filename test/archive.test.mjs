import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readdirSync, existsSync, rmSync, createWriteStream, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { which } from '../src/lib/run.mjs';
import { parseSlt, analyze, verifyTree } from '../src/lib/archive-core.mjs';
import { run as ls } from '../src/tools/archive-ls.mjs';
import { run as extract } from '../src/tools/archive-extract.mjs';

const have7z = !!which('7z'), haveZip = !!which('zip');
const mk = () => mkdtempSync(path.join(tmpdir(), 'atk-arch-'));

// minimal ustar writer: type '0' file, '1' hardlink, '2' symlink, '3' chardev, '5' dir
function tar(entries) {
  const bufs = [];
  for (const { name, type = '0', link = '', data = '' } of entries) {
    const h = Buffer.alloc(512);
    const body = Buffer.from(data);
    h.write(name, 0); h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
    h.write(body.length.toString(8).padStart(11, '0') + '\0', 124); h.write('00000000000\0', 136);
    h.write('        ', 148); h.write(type, 156); h.write(link, 157); h.write('ustar\0' + '00', 257);
    let sum = 0; for (const b of h) sum += b;
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    bufs.push(h, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  bufs.push(Buffer.alloc(1024));
  return Buffer.concat(bufs);
}

const CANNED_TAR = `
7-Zip 23.01

--
Path = t.tar
Type = tar
Physical Size = 10240

----------
Path = d
Folder = +
Size = 0
Packed Size = 0
Mode = drwxrwxr-x
Symbolic Link = 
Hard Link = 

Path = d/lnk
Folder = -
Size = 11
Packed Size = 0
Mode = lrwxrwxrwx
Symbolic Link = /etc/passwd
Hard Link = 

Path = d/a.txt
Folder = -
Size = 3
Packed Size = 512
Mode = -rw-rw-r--
Symbolic Link = 
Hard Link = 
Device Major = 
`;
const CANNED_ZIP = `--
Path = z.zip
Type = zip

----------
Path = d/lnk
Folder = -
Size = 11
Packed Size = 11
Attributes =  lrwxrwxrwx
Encrypted = -

Path = d/s.txt
Folder = -
Size = 5
Packed Size = 5
Attributes =  -rw-rw-r--
Encrypted = +
`;

test('parseSlt: tar symlink with target, dir, regular', () => {
  const { type, entries } = parseSlt(CANNED_TAR);
  assert.equal(type, 'tar');
  assert.equal(entries.length, 3);
  assert.equal(entries[0].is_dir, true);
  assert.equal(entries[1].is_symlink, true);
  assert.equal(entries[1].link_target, '/etc/passwd');
  assert.equal(entries[2].is_symlink, false);
  assert.equal(entries[2].size, 3);
});

test('parseSlt: zip symlink from Attributes has unknown target; encrypted flag', () => {
  const { entries } = parseSlt(CANNED_ZIP);
  assert.equal(entries[0].is_symlink, true);
  assert.equal(entries[0].link_target, null);
  assert.equal(entries[1].encrypted, true);
  const a = analyze(entries);
  assert.equal(a.safe_to_extract, false);
  assert.match(a.reasons.join('|'), /symlink_unknown_target/);
  assert.match(a.reasons.join('|'), /encrypted/);
});

test('analyze: clean, traversal, absolute, duplicates, limits', () => {
  const e = (name, extra = {}) => ({ name, size: 1, packed: 1, is_dir: false, is_symlink: false, is_hardlink: false, is_device: false, encrypted: false, link_target: null, ...extra });
  assert.equal(analyze([e('a/b.txt')]).safe_to_extract, true);
  const r = analyze([e('../x'), e('/etc/y'), e('a'), e('./a'), e('C:\\w'), e('s', { is_symlink: true, link_target: 'sub' }), e('s/inner')]).reasons.join('|');
  for (const c of ['path_traversal', 'absolute_path', 'duplicate_name', 'write_through_symlink']) assert.match(r, new RegExp(c));
  assert.match(analyze([e('a', { size: 1000, packed: 1 })], { maxRatio: 200 }).reasons.join(), /ratio_exceeded/);
  assert.match(analyze([e('a'), e('b')], { maxEntries: 1 }).reasons.join(), /too_many_entries/);
});

test('bad input and missing file', async () => {
  assert.equal((await ls({})).error.code, 'bad_input');
  assert.equal((await ls({ path: '/nonexistent/x.zip' })).error.code, 'not_found');
  assert.equal((await extract({ path: '/nonexistent/x.zip' })).error.code, 'bad_input');
});

test('missing 7z', async () => {
  const d = mk(), f = path.join(d, 'x.zip'); writeFileSync(f, 'x');
  const old = process.env.PATH; process.env.PATH = d;
  try {
    assert.equal((await ls({ path: f })).error.code, 'missing_dependency');
    assert.equal((await extract({ path: f, output_dir: path.join(d, 'o') })).error.code, 'missing_dependency');
  } finally { process.env.PATH = old; rmSync(d, { recursive: true, force: true }); }
});

test('not an archive -> unsupported', { skip: !have7z && 'no 7z' }, async () => {
  const d = mk(), f = path.join(d, 'x.zip'); writeFileSync(f, 'definitely not an archive');
  assert.equal((await ls({ path: f })).error.code, 'unsupported');
  rmSync(d, { recursive: true, force: true });
});

test('real zip: ls then extract, only, truncation', { skip: !(have7z && haveZip) && 'no 7z/zip' }, async () => {
  const d = mk(); const src = path.join(d, 'src'); mkdirSync(path.join(src, 'sub'), { recursive: true });
  writeFileSync(path.join(src, 'a.txt'), 'hello'); writeFileSync(path.join(src, 'sub/b.txt'), 'world');
  execFileSync('zip', ['-qr', path.join(d, 'g.zip'), '.'], { cwd: src });
  const l = await ls({ path: path.join(d, 'g.zip'), max_entries: 1 });
  assert.equal(l.ok, true); assert.equal(l.data.safe_to_extract, true); assert.equal(l.data.entry_count, 3);
  assert.equal(l.truncated, true); assert.equal(l.data.entries.length, 1);
  const out = path.join(d, 'out');
  const x = await extract({ path: path.join(d, 'g.zip'), output_dir: out });
  assert.equal(x.ok, true, JSON.stringify(x)); assert.deepEqual(x.data.files.map((f) => f.name), ['a.txt', 'sub/b.txt']); assert.equal(x.data.total_bytes, 10);
  const o2 = await extract({ path: path.join(d, 'g.zip'), output_dir: out });
  assert.equal(o2.error.code, 'bad_input'); // not empty now
  const x2 = await extract({ path: path.join(d, 'g.zip'), output_dir: path.join(d, 'out2'), only: 'sub/b.txt' });
  assert.deepEqual(x2.data.files.map((f) => f.name), ['sub/b.txt']);
  assert.equal((await extract({ path: path.join(d, 'g.zip'), output_dir: path.join(d, 'o3'), only: '*' })).error.code, 'bad_input');
  assert.equal((await extract({ path: path.join(d, 'g.zip'), output_dir: path.join(d, 'o4'), only: 'nope' })).error.code, 'bad_input');
  rmSync(d, { recursive: true, force: true });
});

test('real zip with symlink: detected, refused (target unknown in zip)', { skip: !(have7z && haveZip) && 'no 7z/zip' }, async () => {
  const d = mk(); const src = path.join(d, 'src'); mkdirSync(src);
  symlinkSync('/etc/passwd', path.join(src, 'lnk')); writeFileSync(path.join(src, 'a'), 'x');
  execFileSync('zip', ['-qry', path.join(d, 's.zip'), '.'], { cwd: src });
  const l = await ls({ path: path.join(d, 's.zip') });
  assert.equal(l.data.symlink_count, 1); assert.equal(l.data.safe_to_extract, false);
  const x = await extract({ path: path.join(d, 's.zip'), output_dir: path.join(d, 'o') });
  assert.equal(x.error.code, 'unsafe_input'); assert.equal(existsSync(path.join(d, 'o')), false);
  rmSync(d, { recursive: true, force: true });
});

const malicious = {
  traversal: [{ name: '../evil.txt', data: 'pwn' }],
  absolute: [{ name: '/tmp/atk-abs-evil.txt', data: 'pwn' }],
  symlink_escape: [{ name: 'l', type: '2', link: '/etc' }, { name: 'ok.txt', data: 'x' }],
  symlink_dotdot: [{ name: 'l', type: '2', link: '../..' }],
  write_through: [{ name: 'l', type: '2', link: 'sub' }, { name: 'l/f', data: 'x' }],
  hardlink_escape: [{ name: 'h', type: '1', link: '/etc/passwd' }],
  device: [{ name: 'dev', type: '3' }],
  duplicate: [{ name: 'a', data: '1' }, { name: 'a', data: '2' }],
};
for (const [label, entries] of Object.entries(malicious)) {
  test(`malicious tar (${label}): ls flags it, extract refuses and leaves nothing`, { skip: !have7z && 'no 7z' }, async () => {
    const parent = mk(), d = path.join(parent, 'work'); mkdirSync(d);
    const f = path.join(d, 'm.tar'); writeFileSync(f, tar(entries));
    const l = await ls({ path: f });
    assert.equal(l.ok, true, JSON.stringify(l));
    assert.equal(l.data.safe_to_extract, false, JSON.stringify(l.data.reasons));
    const before = readdirSync(parent).sort();
    const out = path.join(d, 'out');
    const x = await extract({ path: f, output_dir: out });
    assert.equal(x.ok, false); assert.equal(x.error.code, 'unsafe_input');
    assert.equal(existsSync(out), false);
    assert.deepEqual(readdirSync(parent).sort(), before); // nothing stray next to work/
    assert.equal(existsSync('/tmp/atk-abs-evil.txt'), false);
    rmSync(parent, { recursive: true, force: true });
  });
}

test('tar symlink to /etc/passwd: target reported by ls', { skip: !have7z && 'no 7z' }, async () => {
  const d = mk(), f = path.join(d, 'm.tar'); writeFileSync(f, tar([{ name: 'l', type: '2', link: '/etc/passwd' }]));
  const l = await ls({ path: f });
  assert.equal(l.data.entries[0].link_target, '/etc/passwd'); assert.equal(l.data.entries[0].is_symlink, true);
  rmSync(d, { recursive: true, force: true });
});

test('benign tar with in-tree symlink extracts and verifies', { skip: !have7z && 'no 7z' }, async () => {
  const d = mk(), f = path.join(d, 'm.tar');
  writeFileSync(f, tar([{ name: 'a.txt', data: 'hi' }, { name: 'l', type: '2', link: 'a.txt' }]));
  const l = await ls({ path: f });
  assert.equal(l.data.safe_to_extract, true, JSON.stringify(l.data.reasons));
  const x = await extract({ path: f, output_dir: path.join(d, 'o') });
  assert.equal(x.ok, true, JSON.stringify(x));
  rmSync(d, { recursive: true, force: true });
});

test('zip bomb: 200 MB of zeros refused by ratio, extracts nothing; small size cap also refuses', { skip: !(have7z && haveZip) && 'no 7z/zip' }, async () => {
  const d = mk(), src = path.join(d, 'src'); mkdirSync(src);
  const ws = createWriteStream(path.join(src, 'zeros.bin')); const chunk = Buffer.alloc(1 << 20);
  for (let i = 0; i < 200; i++) ws.write(chunk);
  await new Promise((r) => ws.end(r));
  execFileSync('zip', ['-q9', path.join(d, 'bomb.zip'), 'zeros.bin'], { cwd: src });
  rmSync(src, { recursive: true, force: true });
  const l = await ls({ path: path.join(d, 'bomb.zip') });
  assert.equal(l.data.safe_to_extract, false); assert.ok(l.data.max_ratio > 200);
  const out = path.join(d, 'out');
  const x = await extract({ path: path.join(d, 'bomb.zip'), output_dir: out });
  assert.equal(x.error.code, 'unsafe_input'); assert.match(x.error.message, /ratio_exceeded/); assert.equal(existsSync(out), false);
  const y = await extract({ path: path.join(d, 'bomb.zip'), output_dir: out, max_ratio: 1e9, max_total_bytes: 1000 });
  assert.match(y.error.message, /too_large_total/); assert.equal(existsSync(out), false);
  rmSync(d, { recursive: true, force: true });
});

test('verifyTree: rejects escaping symlink, accepts in-tree one, enforces size cap', () => {
  const d = mk(); writeFileSync(path.join(d, 'a'), 'xx');
  symlinkSync('a', path.join(d, 'ok'));
  const lim = { maxTotalBytes: 100, maxEntries: 10 };
  assert.equal(verifyTree(d, lim).error, null);
  assert.match(verifyTree(d, { ...lim, maxTotalBytes: 1 }).error, /bytes/);
  symlinkSync('/etc', path.join(d, 'bad'));
  assert.match(verifyTree(d, lim).error, /escapes/);
  rmSync(d, { recursive: true, force: true });
});
