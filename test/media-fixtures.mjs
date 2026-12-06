// Shared test helpers (not a test file): build EXIF/TIFF bytes, splice into JPEG, generate media with ffmpeg.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

export const has = (b) => spawnSync('which', [b]).status === 0;
export const ff = (args) => { const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]); if (r.status) throw new Error(r.stderr.toString()); };

const be16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const be32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
export const ascii = (tag, s) => ({ tag, type: 2, count: s.length + 1, data: Buffer.from(s + '\0', 'latin1') });
export const short = (tag, n) => ({ tag, type: 3, count: 1, data: be16(n) });
export const long = (tag, n) => ({ tag, type: 4, count: 1, data: be32(n) });
export const rats = (tag, list) => ({ tag, type: 5, count: list.length, data: Buffer.concat(list.flatMap(([n, d]) => [be32(n), be32(d)])) });
export const bytes1 = (tag, n) => ({ tag, type: 1, count: 1, data: Buffer.from([n, 0, 0, 0]) });

// IFD at absolute TIFF offset `off`; out-of-line values are placed right after the entry table.
function ifd(entries, off, next = 0) {
  const tableLen = 2 + entries.length * 12 + 4;
  const table = Buffer.alloc(tableLen), blobs = [];
  table.writeUInt16BE(entries.length, 0);
  let dataOff = off + tableLen;
  entries.forEach((e, i) => {
    const p = 2 + i * 12;
    table.writeUInt16BE(e.tag, p); table.writeUInt16BE(e.type, p + 2); table.writeUInt32BE(e.count, p + 4);
    if (e.data.length <= 4) e.data.copy(table, p + 8);
    else { table.writeUInt32BE(dataOff, p + 8); blobs.push(e.data); dataOff += e.data.length + (e.data.length & 1); if (e.data.length & 1) blobs.push(Buffer.alloc(1)); }
  });
  table.writeUInt32BE(next, tableLen - 4);
  return Buffer.concat([table, ...blobs]);
}

// Returns an APP1 payload (TIFF, big-endian) with IFD0 + ExifIFD + optional GPS IFD + IFD1 (thumbnail pointer).
export function buildTiff({ orientation = 1, gps = true, thumbnail = true } = {}) {
  const ex = [rats(0x829a, [[1, 250]]), rats(0x829d, [[28, 10]]), short(0x8827, 400), rats(0x920a, [[500, 10]]), ascii(0x9003, '2024:05:17 10:30:00')];
  const g = [ascii(1, 'N'), rats(2, [[48, 1], [51, 1], [3000, 100]]), ascii(3, 'W'), rats(4, [[2, 1], [21, 1], [0, 1]]), bytes1(5, 0), rats(6, [[350, 10]])];
  const mk = (exOff, gOff, i1Off) => [ascii(0x010f, 'TestCam'), ascii(0x0110, 'Model X'), short(0x0112, orientation), ascii(0x0131, 'atk-test'), long(0x8769, exOff), ...(gps ? [long(0x8825, gOff)] : [])];
  const i0len = ifd(mk(0, 0), 8).length, exLen = ifd(ex, 0).length, gLen = gps ? ifd(g, 0).length : 0;
  const exOff = 8 + i0len, gOff = exOff + exLen, i1Off = gOff + gLen;
  const parts = [ifd(mk(exOff, gOff), 8, thumbnail ? i1Off : 0), ifd(ex, exOff)];
  if (gps) parts.push(ifd(g, gOff));
  if (thumbnail) parts.push(ifd([long(0x0201, 0), long(0x0202, 0)], i1Off));
  return Buffer.concat([Buffer.from('MM\0*', 'latin1'), be32(8), ...parts]);
}

// Insert an APP1 Exif segment right after SOI (+ JFIF APP0 if present).
export function spliceExif(jpeg, tiff) {
  let at = 2;
  if (jpeg[2] === 0xff && jpeg[3] === 0xe0) at = 4 + jpeg.readUInt16BE(4);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  return Buffer.concat([jpeg.subarray(0, at), Buffer.from([0xff, 0xe1]), be16(body.length + 2), body, jpeg.subarray(at)]);
}

export function makeJpeg(file, { size = '64x32', exif } = {}) {
  ff(['-f', 'lavfi', '-i', `testsrc=size=${size}:duration=1:rate=1`, '-frames:v', '1', file]);
  if (exif) writeFileSync(file, spliceExif(readFileSync(file), buildTiff(exif)));
}
