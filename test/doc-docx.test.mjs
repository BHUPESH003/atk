import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { call } from '../src/registry.mjs';
import { which, run as runBin } from '../src/lib/run.mjs';
import { readZip, inflateEntry, makeEntry, writeZip } from '../src/lib/office-zip.mjs';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const body = (b) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${b}</w:body></w:document>`;
const P = [
  // 0: find spans plain + bold + italic runs
  '<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:t xml:space="preserve">The quick </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>brown</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve"> fox &amp; co</w:t></w:r><w:r><w:t xml:space="preserve"> ends.</w:t></w:r></w:p>',
  // 1: existing tracked change
  '<w:p><w:r><w:t xml:space="preserve">Keep </w:t></w:r><w:ins w:id="7" w:author="Bob" w:date="2024-01-01T00:00:00Z"><w:r><w:t>added</w:t></w:r></w:ins><w:del w:id="8" w:author="Bob" w:date="2024-01-01T00:00:00Z"><w:r><w:delText xml:space="preserve"> gone</w:delText></w:r></w:del><w:r><w:t xml:space="preserve"> secret word</w:t></w:r></w:p>',
  // 2: hyperlink
  '<w:p><w:hyperlink r:id="rId9"><w:r><w:t>linkword</w:t></w:r></w:hyperlink></w:p>',
  // 3: tab + empty para after
  '<w:p><w:r><w:t>A</w:t><w:tab/><w:t>B tabbed</w:t></w:r></w:p><w:p/>',
  // 4: run with drawing
  '<w:p><w:r><w:t>pic</w:t><w:drawing><wp:inline/></w:drawing><w:t>ture</w:t></w:r></w:p>',
].join('');
const OTHER = Buffer.from('<x>keep me byte for byte</x>');

function mkdocx(dir, name, xml = body(P)) {
  const e = [makeEntry('word/document.xml', Buffer.from(xml)), makeEntry('word/styles.xml', OTHER),
    makeEntry('[Content_Types].xml', Buffer.from('<Types/>'))];
  const f = path.join(dir, name);
  writeFileSync(f, writeZip(e));
  return f;
}
const tmp = () => mkdtempSync(path.join(tmpdir(), 'atk-docx-test-'));
const docXml = (f) => inflateEntry(readZip(readFileSync(f)).find((e) => e.name === 'word/document.xml')).toString();

test('read: accepted-changes view, counts, truncation hint', async () => {
  const d = tmp();
  const f = mkdocx(d, 'a.docx');
  const r = await call('doc.docx', { path: f });
  assert.equal(r.ok, true);
  assert.equal(r.data.has_tracked_changes, true);
  assert.deepEqual(r.data.changes, { insertions: 1, deletions: 1, other: 0 });
  const t = Object.fromEntries(r.data.paragraphs.map((p) => [p.index, p.text]));
  assert.equal(t[0], 'The quick brown fox & co ends.');
  assert.equal(t[1], 'Keep added secret word');
  assert.equal(t[3], 'A\tB tabbed');
  assert.equal(r.data.paragraphs[0].style, 'Normal');
  const cut = await call('doc.docx', { path: f, max_chars: 100 });
  assert.equal(cut.truncated, false); // all text is under 100 chars
  const tiny = await call('doc.docx', { path: f, max_chars: 100, start: 0 });
  assert.equal(tiny.data.paragraphs.length, 5);
  const big = mkdocx(d, 'big.docx', body(Array.from({ length: 50 }, (_, i) => `<w:p><w:r><w:t>${'x'.repeat(30)}${i}</w:t></w:r></w:p>`).join('')));
  const tr = await call('doc.docx', { path: big, max_chars: 100 });
  assert.equal(tr.truncated, true);
  assert.equal(tr.data.paragraphs.length, 3);
  assert.match(tr.data.hint, /start=3/);
  const more = await call('doc.docx', { path: big, max_chars: 100, start: 3 });
  assert.equal(more.data.paragraphs[0].index, 3);
  rmSync(d, { recursive: true });
});

test('changes lists author/date/text/paragraph', async () => {
  const d = tmp();
  const r = await call('doc.docx', { path: mkdocx(d, 'a.docx'), op: 'changes' });
  assert.equal(r.data.total, 2);
  assert.deepEqual(r.data.changes.map((c) => [c.type, c.author, c.text, c.paragraph]), [['insertion', 'Bob', 'added', 1], ['deletion', 'Bob', ' gone', 1]]);
  const lim = await call('doc.docx', { path: mkdocx(d, 'b.docx'), op: 'changes', limit: 1 });
  assert.equal(lim.truncated, true);
  assert.match(lim.data.hint, /start=/);
  rmSync(d, { recursive: true });
});

test('replace across runs: tracked, formatting preserved, other parts byte-identical', async () => {
  const d = tmp();
  const f = mkdocx(d, 'a.docx'), out = path.join(d, 'out.docx');
  const r = await call('doc.docx', { path: f, op: 'replace', find: 'quick brown fox', replace_with: 'slow <red> cat', output: out, date: '2025-01-01T00:00:00Z', author: 'Ann' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.replacements, 1);
  const x = docXml(out);
  assert.match(x, /<w:del [^>]*w:author="Ann"[^>]*><w:r><w:delText xml:space="preserve">quick <\/w:delText>/);
  assert.match(x, /<w:rPr><w:b\/><\/w:rPr><w:delText xml:space="preserve">brown<\/w:delText>/); // bold run keeps its rPr in the deletion
  assert.match(x, /<w:ins [^>]*><w:r><w:t xml:space="preserve">slow &lt;red&gt; cat<\/w:t>/);
  assert.ok(x.includes('<w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve"> fox &amp; co</w:t></w:r>') === false); // italic run split: " fox" deleted, rest kept
  assert.match(x, /<w:rPr><w:i\/><\/w:rPr><w:t xml:space="preserve"> &amp; co<\/w:t>/);
  assert.ok(x.includes('<w:r><w:t xml:space="preserve"> ends.</w:t></w:r>')); // untouched run identical
  // untouched paragraphs identical
  assert.equal(x.slice(x.indexOf('<w:p><w:r><w:t xml:space="preserve">Keep')), docXml(f).slice(docXml(f).indexOf('<w:p><w:r><w:t xml:space="preserve">Keep')));
  const a = readZip(readFileSync(f)), b = readZip(readFileSync(out));
  for (const n of ['word/styles.xml', '[Content_Types].xml']) {
    assert.ok(Buffer.compare(inflateEntry(a.find((e) => e.name === n)), inflateEntry(b.find((e) => e.name === n))) === 0);
    assert.ok(Buffer.compare(a.find((e) => e.name === n).raw, b.find((e) => e.name === n).raw) === 0); // even compressed bytes
  }
  assert.equal(b[0].name, '[Content_Types].xml');
  // re-read with our own reader
  const rd = await call('doc.docx', { path: out });
  assert.equal(rd.data.paragraphs[0].text, 'The slow <red> cat & co ends.');
  const ch = await call('doc.docx', { path: out, op: 'changes' });
  assert.deepEqual(ch.data.changes.filter((c) => c.author === 'Ann').map((c) => [c.type, c.text]), [['deletion', 'quick '], ['deletion', 'brown'], ['deletion', ' fox'], ['insertion', 'slow <red> cat']]);
  rmSync(d, { recursive: true });
});

test('replace untracked, delete via empty replace_with, tab handling, max_replacements', async () => {
  const d = tmp();
  const f = mkdocx(d, 'a.docx');
  const o1 = path.join(d, 'o1.docx');
  const r = await call('doc.docx', { path: f, op: 'replace', find: 'brown', replace_with: 'red', tracked: false, output: o1 });
  assert.equal(r.ok, true);
  assert.ok(!/<w:(ins|del) /.test(docXml(o1).split('Keep')[0]));
  assert.match(docXml(o1), /<w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">red<\/w:t>/);
  const o2 = path.join(d, 'o2.docx');
  const r2 = await call('doc.docx', { path: f, op: 'replace', find: 'B tabbed', replace_with: '', output: o2 });
  assert.equal(r2.ok, true);
  assert.match(docXml(o2), /<w:tab\/>/);
  assert.equal((await call('doc.docx', { path: o2 })).data.paragraphs.find((p) => p.index === 3).text, 'A\t');
  void r2;
  rmSync(d, { recursive: true });
});

test('no match: ok with replacements 0 and a warning, no file written', async () => {
  const d = tmp();
  const out = path.join(d, 'o.docx');
  const r = await call('doc.docx', { path: mkdocx(d, 'a.docx'), op: 'replace', find: 'zzz', replace_with: 'y', output: out });
  assert.equal(r.ok, true);
  assert.equal(r.data.replacements, 0);
  assert.ok(r.warnings.length);
  assert.equal(existsSync(out), false);
  rmSync(d, { recursive: true });
});

test('refuses paragraphs with tracked changes, hyperlinks and non-text runs', async () => {
  const d = tmp();
  const f = mkdocx(d, 'a.docx');
  for (const find of ['secret word', 'linkword', 'picture', 'pic']) {
    const r = await call('doc.docx', { path: f, op: 'replace', find, replace_with: 'x', output: path.join(d, `o-${find.length}.docx`) });
    // "pic" lies in a run that also holds a drawing: refused. "picture" spans the drawing run too.
    assert.equal(r.ok, false, find);
    assert.equal(r.error.code, 'unsupported', find);
  }
  rmSync(d, { recursive: true });
});

test('input validation: output rules, bad op, missing file, not a docx, legacy doc', async () => {
  const d = tmp();
  const f = mkdocx(d, 'a.docx');
  const base = { path: f, op: 'replace', find: 'quick', replace_with: 'x' };
  assert.equal((await call('doc.docx', base)).error.code, 'bad_input'); // output required
  assert.equal((await call('doc.docx', { ...base, output: f })).error.code, 'bad_input'); // never the input
  assert.equal((await call('doc.docx', { ...base, output: path.join(d, 'no/such/dir/x.docx') })).error.code, 'bad_input');
  assert.equal((await call('doc.docx', { ...base, output: path.join(d, 'o.docx'), max_replacements: 101 })).error.code, 'bad_input');
  assert.equal((await call('doc.docx', { ...base, find: 'a\nb', output: path.join(d, 'o.docx') })).error.code, 'bad_input');
  assert.equal((await call('doc.docx', { path: f, op: 'zap' })).error.code, 'bad_input');
  assert.equal((await call('doc.docx', { path: path.join(d, 'none.docx') })).error.code, 'not_found');
  const junk = path.join(d, 'junk.docx'); writeFileSync(junk, 'hello');
  assert.equal((await call('doc.docx', { path: junk })).error.code, 'bad_input');
  const ole = path.join(d, 'old.doc'); writeFileSync(ole, Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.alloc(100)]));
  assert.equal((await call('doc.docx', { path: ole })).error.code, 'unsupported');
  const nodoc = path.join(d, 'z.docx'); writeFileSync(nodoc, writeZip([makeEntry('a.txt', Buffer.from('x'))]));
  assert.equal((await call('doc.docx', { path: nodoc })).error.code, 'bad_input');
  rmSync(d, { recursive: true });
});

test('zip safety: zip-slip names and CRC corruption are rejected', async () => {
  const d = tmp();
  const evil = path.join(d, 'evil.docx');
  writeFileSync(evil, writeZip([makeEntry('../evil.txt', Buffer.from('x')), makeEntry('word/document.xml', Buffer.from(body('')))]));
  assert.equal((await call('doc.docx', { path: evil })).error.code, 'unsafe_input');
  const f = mkdocx(d, 'a.docx');
  const b = readFileSync(f);
  const ents = readZip(b);
  const broken = writeZip(ents.map((e) => (e.name === 'word/document.xml' ? { ...e, crc: e.crc ^ 1 } : e)));
  const q = path.join(d, 'crc.docx'); writeFileSync(q, broken);
  assert.equal((await call('doc.docx', { path: q })).error.code, 'bad_input');
  rmSync(d, { recursive: true });
});

test('zip output is a valid archive for external tools', async (t) => {
  if (!which('unzip')) return t.skip('unzip not installed');
  const d = tmp();
  const out = path.join(d, 'o.docx');
  await call('doc.docx', { path: mkdocx(d, 'a.docx'), op: 'replace', find: 'quick', replace_with: 'slow', output: out });
  const r = await runBin('unzip', ['-t', out]);
  assert.equal(r.code, 0, r.stdout);
  rmSync(d, { recursive: true });
});

test('real backend: LibreOffice-generated docx round trip, opens in LibreOffice', async (t) => {
  if (!which('soffice') || !which('pdftotext')) return t.skip('soffice/pdftotext not installed');
  const d = tmp();
  writeFileSync(path.join(d, 'a.html'), '<html><body><p>The quick <b>brown</b> fox <i>jumps</i> over.</p><p>Other para.</p></body></html>');
  const prof = `-env:UserInstallation=file://${d}/prof`;
  await runBin('soffice', [prof, '--headless', '--convert-to', 'docx:MS Word 2007 XML', '--outdir', d, path.join(d, 'a.html')], { timeout: 120000 });
  const f = path.join(d, 'a.docx');
  const out = path.join(d, 'o.docx');
  const r = await call('doc.docx', { path: f, op: 'replace', find: 'quick brown fox', replace_with: 'slow cat', output: out });
  assert.equal(r.ok, true, JSON.stringify(r));
  const back = path.join(d, 'back');
  const c = await runBin('soffice', [prof, '--headless', '--convert-to', 'txt:Text', '--outdir', back, out], { timeout: 120000 });
  assert.equal(c.code, 0, c.stderr);
  const txt = readFileSync(path.join(back, 'o.txt'), 'utf8');
  assert.match(txt, /slow cat jumps over/);
  rmSync(d, { recursive: true });
});
