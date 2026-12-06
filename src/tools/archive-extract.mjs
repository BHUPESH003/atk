// Safe extraction: analyse first (refuse on traversal/links/devices/limits), extract into a fresh dir, then verify the tree.
import { ok } from '../lib/run.mjs';
import { extractSafe } from '../lib/archive-core.mjs';

export const meta = {
  id: 'archive.extract',
  summary: 'Safely extract an archive into a fresh directory; refuses path traversal, absolute paths, escaping links, devices, zip bombs; verifies the result',
  input: {
    path: { type: 'string', description: 'Archive file' },
    output_dir: { type: 'string', description: 'REQUIRED. Must not exist or be an empty directory' },
    max_total_bytes: { type: 'number', description: 'Default 524288000 (500 MB)' },
    max_entries: { type: 'number', description: 'Default 10000' },
    max_ratio: { type: 'number', description: 'Max uncompressed/compressed ratio, default 200' },
    only: { type: 'string', description: 'Comma-separated exact entry names to extract (no wildcards)' },
  },
  needs: [{ bin: '7z', hint: 'apt install 7zip (or p7zip-full)', license: 'LGPL (+unRAR restriction), subprocess only' }],
};

const SHOW = 200;
export async function run(input = {}) {
  const r = await extractSafe(input);
  if (!r.ok) return r;
  const warnings = [...r.warnings];
  if (r.files.length === 1 && /\.tar$/i.test(r.files[0].name)) warnings.push('result is a tar inside a compressed wrapper; run archive.extract again on it');
  const truncated = r.files.length > SHOW;
  if (truncated) warnings.push(`listing ${SHOW} of ${r.files.length} files`);
  return ok({ engine: r.engine, type: r.type, output_dir: r.output_dir, file_count: r.files.length, total_bytes: r.total_bytes, files: r.files.slice(0, SHOW) }, { warnings, truncated });
}
