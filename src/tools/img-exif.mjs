// EXIF reader for JPEG. Pure Node, reads at most 128 KB. Includes a privacy flag when GPS is present.
import { ok, fail, inputFile } from '../lib/run.mjs';
import { readHead, parseExif } from '../lib/media-img.mjs';

export const meta = {
  id: 'img.exif',
  summary: 'Read JPEG EXIF: camera make/model, date, orientation, exposure, ISO, GPS location (flagged), thumbnail presence',
  input: { path: { type: 'string', description: 'JPEG file' } },
};

export async function run({ path }) {
  const f = inputFile(path, { maxBytes: 2 * 1024 ** 3 });
  if (f.error) return f.error;
  let head;
  try { head = readHead(f.path, 128 * 1024); } catch (e) { return fail('bad_input', `cannot read file: ${e.message}`); }
  if (head.length < 4 || head[0] !== 0xff || head[1] !== 0xd8) return fail('unsupported', 'img.exif reads JPEG files only (no SOI marker found)');
  const { gps, ...rest } = parseExif(head);
  const warnings = [];
  const data = { ...rest, contains_location: !!gps };
  if (gps) {
    data.gps = gps;
    warnings.push('PRIVACY: this file embeds GPS coordinates. Do not share them; img.fit strips metadata by default.');
  }
  if (rest.parse_error) warnings.push(`EXIF present but unreadable: ${rest.parse_error}`);
  return ok(data, { warnings });
}
