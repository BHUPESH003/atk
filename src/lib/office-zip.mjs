// Minimal zip reader/writer for OOXML (docx/xlsx) editing. Pure node:zlib, no dependencies.
// Reader: central directory, stored + deflate, CRC verified. Writer: unchanged entries are copied as their
// ORIGINAL compressed bytes (so they stay byte-identical); changed entries are deflated.
// Safety: caps on entry count and total declared size, zip-slip names rejected, zip64/encrypted refused.
import zlib from 'node:zlib';

export class ZipError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function safeName(name) {
  return !(name === '' || name.includes('\0') || name.includes('\\') || name.startsWith('/') || /^[A-Za-z]:/.test(name)
    || name.split('/').includes('..'));
}

export function readZip(buf, { maxEntries = 5000, maxTotal = 200 * 1024 * 1024 } = {}) {
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  }
  if (e < 0) throw new ZipError('bad_input', 'not a zip file (no end-of-central-directory record)');
  const n = buf.readUInt16LE(e + 10), cdSize = buf.readUInt32LE(e + 12), cdOff = buf.readUInt32LE(e + 16);
  if (n === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) throw new ZipError('unsupported', 'zip64 archives are not supported');
  if (n > maxEntries) throw new ZipError('too_large', `zip has ${n} entries (cap ${maxEntries})`);
  const entries = [];
  let p = cdOff, total = 0;
  for (let k = 0; k < n; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new ZipError('bad_input', 'corrupt zip central directory');
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10);
    const time = buf.readUInt16LE(p + 12), date = buf.readUInt16LE(p + 14);
    const crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    p += 46 + nl + el + cl;
    if (flags & 1) throw new ZipError('unsupported', 'encrypted zip entries are not supported');
    if (method !== 0 && method !== 8) throw new ZipError('unsupported', `zip compression method ${method} is not supported`);
    if (!safeName(name)) throw new ZipError('unsafe_input', `unsafe zip entry name: ${JSON.stringify(name)}`);
    total += usize;
    if (total > maxTotal) throw new ZipError('too_large', `zip declares more than ${maxTotal} uncompressed bytes`);
    if (lho + 30 > buf.length || buf.readUInt32LE(lho) !== 0x04034b50) throw new ZipError('bad_input', 'corrupt zip local header');
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
    if (start + csize > buf.length) throw new ZipError('bad_input', 'zip entry runs past end of file');
    entries.push({ name, method, time, date, crc, csize, usize, raw: buf.subarray(start, start + csize) });
  }
  return entries;
}

export function inflateEntry(en) {
  let data;
  try {
    data = en.method === 0 ? en.raw : zlib.inflateRawSync(en.raw, { maxOutputLength: en.usize + 1 });
  } catch (err) { throw new ZipError('bad_input', `cannot inflate ${en.name}: ${err.message}`); }
  if (data.length !== en.usize || zlib.crc32(data) !== en.crc) throw new ZipError('bad_input', `size/CRC mismatch in ${en.name}`);
  return Buffer.from(data);
}

// New entry from data, borrowing timestamp from `like` (an existing entry) when given.
export function makeEntry(name, data, like) {
  const raw = zlib.deflateRawSync(data);
  return { name, method: 8, time: like?.time ?? 0, date: like?.date ?? 0x21, crc: zlib.crc32(data), csize: raw.length, usize: data.length, raw };
}

export function writeZip(entries) {
  const list = [...entries].sort((a, b) => (b.name === '[Content_Types].xml') - (a.name === '[Content_Types].xml')); // stable
  const parts = [], central = [];
  let off = 0;
  for (const en of list) {
    const name = Buffer.from(en.name, 'utf8');
    const flags = /^[\x00-\x7f]*$/.test(en.name) ? 0 : 0x0800;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6); lh.writeUInt16LE(en.method, 8);
    lh.writeUInt16LE(en.time, 10); lh.writeUInt16LE(en.date, 12); lh.writeUInt32LE(en.crc, 14);
    lh.writeUInt32LE(en.csize, 18); lh.writeUInt32LE(en.usize, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flags, 8);
    ch.writeUInt16LE(en.method, 10); ch.writeUInt16LE(en.time, 12); ch.writeUInt16LE(en.date, 14); ch.writeUInt32LE(en.crc, 16);
    ch.writeUInt32LE(en.csize, 20); ch.writeUInt32LE(en.usize, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    central.push(ch, name);
    parts.push(lh, name, en.raw);
    off += 30 + name.length + en.raw.length;
  }
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(list.length, 8); eocd.writeUInt16LE(list.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, eocd]);
}
