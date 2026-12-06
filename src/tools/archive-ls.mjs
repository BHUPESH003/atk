// List an archive's entries and analyse them for extraction hazards (zip-slip, links, bombs). Never extracts.
import { ok, fail } from '../lib/run.mjs';
import { analyze, listArchive } from '../lib/archive-core.mjs';

export const meta = {
  id: 'archive.ls',
  summary: 'List a zip/7z/tar/rar/gz archive without extracting, with a safety analysis (path traversal, absolute paths, symlinks, devices, zip-bomb ratio) and safe_to_extract verdict',
  input: {
    path: { type: 'string', description: 'Archive file' },
    max_entries: { type: 'number', description: 'Max entries to list (default 200); analysis always covers all entries' },
  },
  needs: [{ bin: '7z', hint: 'apt install 7zip (or p7zip-full)', license: 'LGPL (+unRAR restriction), subprocess only' }],
};

export async function run({ path: p, max_entries = 200 } = {}) {
  const l = await listArchive(p);
  if (l.error) return l.error;
  const n = max_entries > 0 ? Math.floor(max_entries) : 200;
  const a = analyze(l.entries, { archiveSize: l.archiveSize });
  const shown = l.entries.slice(0, n).map(({ name, size, packed, is_dir, is_symlink, mtime, link_target }) => ({ name, size, packed_size: packed, is_dir, is_symlink, mtime, ...(link_target ? { link_target } : {}) }));
  const warnings = [];
  if (l.truncated) { warnings.push('7z output exceeded the cap; listing and analysis are incomplete'); a.safe_to_extract = false; a.reasons.push('listing_incomplete'); }
  const truncated = l.entries.length > n || l.truncated;
  if (l.entries.length > n) warnings.push(`showing ${n} of ${l.entries.length} entries; retry with max_entries=${l.entries.length}`);
  return ok({ engine: l.engine, type: l.type, archive_bytes: l.archiveSize, ...a, entries: shown }, { warnings, truncated });
}
