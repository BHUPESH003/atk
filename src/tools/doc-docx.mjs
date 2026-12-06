// Read a .docx, list tracked changes, or make a TRACKED find/replace by editing word/document.xml in place.
// Validated with LibreOffice only, not Microsoft Word. See docs/tools/doc-docx.md.
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { ok, fail, inputFile } from '../lib/run.mjs';
import { readZip, inflateEntry, makeEntry, writeZip, ZipError } from '../lib/office-zip.mjs';
import { paragraphs, paraText, styleOf, listChanges, replaceInDoc, TRACK } from '../lib/office-docx.mjs';

export const meta = {
  id: 'doc.docx',
  summary: 'Read a Word .docx (text with changes accepted), list tracked changes, or do a tracked find/replace into a new file',
  input: {
    path: { type: 'string', description: 'Input .docx' },
    op: { type: 'string', description: 'read (default) | changes | replace' },
    start: { type: 'number', description: 'read/changes: first paragraph index (default 0)' },
    max_chars: { type: 'number', description: 'read: cap on returned text (default 20000)' },
    limit: { type: 'number', description: 'changes: max entries (default 100, max 1000)' },
    find: { type: 'string', description: 'replace: literal text (case-sensitive, single paragraph, no newline)' },
    replace_with: { type: 'string', description: 'replace: new text (may be empty to delete)' },
    output: { type: 'string', description: 'replace: NEW file path (required; must not exist, never the input)' },
    author: { type: 'string', description: 'replace: tracked-change author (default atk)' },
    tracked: { type: 'boolean', description: 'replace: record as tracked change (default true)' },
    max_replacements: { type: 'number', description: 'replace: 1-100 (default 1)' },
    date: { type: 'string', description: 'replace: ISO timestamp for the change (default now)' },
  },
  needs: [],
};

const MAX_FILE = 100 * 1024 * 1024;
const MAX_XML = 50 * 1024 * 1024;

function load(p) {
  const f = inputFile(p, { maxBytes: MAX_FILE });
  if (f.error) return { err: f.error };
  const buf = readFileSync(f.path);
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0xd0cf11e0) return { err: fail('unsupported', 'legacy .doc (OLE) is not supported; convert to .docx first') };
  let entries;
  try { entries = readZip(buf); } catch (e) {
    if (e instanceof ZipError) return { err: fail(e.code, e.message) };
    throw e;
  }
  const en = entries.find((x) => x.name === 'word/document.xml');
  if (!en) return { err: fail('bad_input', 'no word/document.xml: not a .docx') };
  if (en.usize > MAX_XML) return { err: fail('too_large', 'word/document.xml is too large') };
  let xml;
  try { xml = inflateEntry(en).toString('utf8'); } catch (e) { return { err: fail(e.code ?? 'bad_input', e.message) }; }
  return { f, entries, en, xml };
}

export async function run(input) {
  const op = input.op ?? 'read';
  if (!['read', 'changes', 'replace'].includes(op)) return fail('bad_input', 'op must be read, changes or replace');
  const L = load(input.path);
  if (L.err) return L.err;
  const { xml, entries, en, f } = L;
  const start = Math.max(0, Math.floor(Number(input.start ?? 0)) || 0);

  if (op === 'read') {
    const maxChars = Math.min(200000, Math.max(100, Number(input.max_chars ?? 20000) || 20000));
    const ps = paragraphs(xml);
    const out = [];
    let used = 0, truncated = false, next = null;
    for (let i = start; i < ps.length; i++) {
      const text = paraText(ps[i].xml);
      if (!text) continue;
      if (used + text.length > maxChars) { truncated = true; next = i; break; }
      used += text.length;
      const row = { index: i, text };
      const st = styleOf(ps[i].xml);
      if (st) row.style = st;
      out.push(row);
    }
    const ch = listChanges(xml);
    const data = {
      paragraph_count: ps.length,
      has_tracked_changes: TRACK.test(xml),
      changes: { insertions: ch.changes.filter((c) => c.type === 'insertion').length, deletions: ch.changes.filter((c) => c.type === 'deletion').length, other: ch.other },
      view: 'all changes accepted (pending insertions included, deletions excluded); empty paragraphs omitted; body only (no headers, footers, footnotes)',
      paragraphs: out,
    };
    if (truncated) data.hint = `truncated at ${maxChars} chars; retry with start=${next}`;
    return ok(data, { truncated });
  }

  if (op === 'changes') {
    const limit = Math.min(1000, Math.max(1, Math.floor(Number(input.limit ?? 100)) || 100));
    const { changes, other } = listChanges(xml);
    const sel = changes.filter((c) => c.paragraph >= start);
    const shown = sel.slice(0, limit);
    const data = { total: changes.length, other_formatting_or_move_changes: other, changes: shown };
    if (sel.length > limit) data.hint = `showing ${limit} of ${sel.length}; retry with start=${shown[shown.length - 1].paragraph + 1} or a larger limit`;
    return ok(data, { truncated: sel.length > limit });
  }

  // replace
  const { find, replace_with: rw, output } = input;
  if (typeof find !== 'string' || find === '') return fail('bad_input', 'find is required');
  if (/[\r\n]/.test(find) || /[\r\n]/.test(rw ?? '')) return fail('bad_input', 'find / replace_with must be single-line (paragraph-level replace)');
  if (typeof rw !== 'string') return fail('bad_input', 'replace_with is required (use "" to delete)');
  if (typeof output !== 'string' || !output) return fail('bad_input', 'output (a new file path) is required');
  const max = Math.floor(Number(input.max_replacements ?? 1));
  if (!(max >= 1 && max <= 100)) return fail('bad_input', 'max_replacements must be 1-100');
  const out = path.resolve(output);
  if (out === f.path || existsSync(out)) {
    return fail('bad_input', out === f.path ? 'output must not be the input file' : `output already exists: ${output}`);
  }
  try { if (statSync(path.dirname(out)).isDirectory() === false) throw 0; } catch { return fail('bad_input', 'output directory does not exist'); }
  const author = input.author || 'atk';
  const date = input.date || new Date().toISOString().slice(0, 19) + 'Z';
  const tracked = input.tracked !== false;
  const r = replaceInDoc(xml, { find, replaceWith: rw, tracked, author, date, max });
  if (r.error) return fail(r.error.code, r.error.message);
  if (r.replaced === 0) {
    return ok({ replacements: 0, matches_found: 0, output: null }, { warnings: ['find text not found in any body paragraph (matching is literal, case-sensitive, within one paragraph); nothing written'] });
  }
  const buf = Buffer.from(r.xml, 'utf8');
  const next = entries.map((e) => (e === en ? makeEntry(e.name, buf, e) : e));
  writeFileSync(out, writeZip(next), { flag: 'wx' });
  const warnings = [];
  if (r.found > r.replaced) warnings.push(`${r.found - r.replaced} more match(es) not replaced (max_replacements=${max})`);
  return ok({ replacements: r.replaced, matches_found: r.found, paragraphs_changed: r.paragraphs, tracked, author, output: out, other_parts: 'copied byte-identical' }, { warnings });
}
