// Pure-Node image header + EXIF parsing, shared by img.* and media.frames. Never reads more than HEAD_BYTES of a file.
// Returns {error:'unsupported'|'bad_input', message} instead of throwing on hostile/truncated input.
import { openSync, readSync, closeSync, statSync } from 'node:fs';

export const HEAD_BYTES = 256 * 1024; // JPEG SOF can sit behind EXIF (<=64 KB) + ICC/XMP segments

export function readHead(p, n = HEAD_BYTES) {
  const fd = openSync(p, 'r');
  try {
    const buf = Buffer.alloc(n);
    const got = readSync(fd, buf, 0, n, 0);
    return buf.subarray(0, got);
  } finally { closeSync(fd); }
}

const bad = (message) => ({ error: 'bad_input', message });
const unsupported = (message) => ({ error: 'unsupported', message });

// ---------- EXIF (TIFF inside JPEG APP1) ----------
const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

function tiffReader(t) {
  const le = t.toString('latin1', 0, 2) === 'II';
  if (!le && t.toString('latin1', 0, 2) !== 'MM') return null;
  const u16 = (o) => (o >= 0 && o + 2 <= t.length ? (le ? t.readUInt16LE(o) : t.readUInt16BE(o)) : null);
  const u32 = (o) => (o >= 0 && o + 4 <= t.length ? (le ? t.readUInt32LE(o) : t.readUInt32BE(o)) : null);
  const s32 = (o) => (o >= 0 && o + 4 <= t.length ? (le ? t.readInt32LE(o) : t.readInt32BE(o)) : null);
  if (u16(2) !== 42) return null;
  // Reads one IFD into {tag: value}. Bounded: max 256 entries, every access bounds-checked.
  const ifd = (off) => {
    const out = {};
    const n = u16(off);
    if (n === null) return { tags: out, next: 0 };
    for (let i = 0; i < Math.min(n, 256); i++) {
      const e = off + 2 + i * 12;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
      const sz = TYPE_SIZE[type];
      if (tag === null || !sz || count === null || count > 65536) continue;
      const len = sz * count;
      const vo = len <= 4 ? e + 8 : u32(e + 8);
      if (vo === null || vo + len > t.length) continue;
      const vals = [];
      for (let k = 0; k < Math.min(count, 16); k++) {
        const o = vo + k * sz;
        if (type === 3) vals.push(u16(o));
        else if (type === 4) vals.push(u32(o));
        else if (type === 9) vals.push(s32(o));
        else if (type === 5) { const d = u32(o + 4); vals.push(d ? u32(o) / d : null); out[`_r${tag}_${k}`] = [u32(o), d]; }
        else if (type === 10) { const d = s32(o + 4); vals.push(d ? s32(o) / d : null); }
        else vals.push(t[o]);
      }
      out[tag] = type === 2 ? t.toString('latin1', vo, vo + len).replace(/\0.*$/s, '').trim() : count === 1 || type === 7 ? (type === 7 ? t.subarray(vo, vo + Math.min(len, 8)).toString('latin1') : vals[0]) : vals;
    }
    const nx = u32(off + 2 + Math.min(n, 256) * 12);
    return { tags: out, next: nx ?? 0 };
  };
  return { ifd, u32 };
}

function fmtExposure(r) {
  if (!r || !r[1]) return undefined;
  const [n, d] = r;
  return n === 1 ? `1/${d}` : n < d ? `1/${Math.round(d / n)}` : `${Math.round((n / d) * 10) / 10}`;
}

// buf: the first bytes of a JPEG file. Returns {has_exif, ...fields} (never throws).
export function parseExif(buf) {
  const seg = findApp1Exif(buf);
  if (!seg) return { has_exif: false };
  const r = tiffReader(seg);
  if (!r) return { has_exif: true, parse_error: 'bad TIFF header' };
  const first = r.u32(4);
  const i0 = r.ifd(first ?? 0);
  const t0 = i0.tags;
  const ex = t0[0x8769] ? r.ifd(t0[0x8769]).tags : {};
  const gps = t0[0x8825] ? r.ifd(t0[0x8825]).tags : {};
  const i1 = i0.next ? r.ifd(i0.next).tags : {};
  const str = (v) => (typeof v === 'string' && v ? v : undefined);
  const out = {
    has_exif: true,
    make: str(t0[0x010f]), model: str(t0[0x0110]), software: str(t0[0x0131]),
    date_time_original: str(ex[0x9003]),
    orientation: typeof t0[0x0112] === 'number' && t0[0x0112] >= 1 && t0[0x0112] <= 8 ? t0[0x0112] : undefined,
    exposure_time: fmtExposure(ex._r33434_0),
    f_number: typeof ex[0x829d] === 'number' ? Math.round(ex[0x829d] * 10) / 10 : undefined,
    iso: typeof ex[0x8827] === 'number' ? ex[0x8827] : Array.isArray(ex[0x8827]) ? ex[0x8827][0] : undefined,
    focal_length_mm: typeof ex[0x920a] === 'number' ? Math.round(ex[0x920a] * 10) / 10 : undefined,
    thumbnail_present: i1[0x0201] !== undefined,
  };
  const dms = (v) => (Array.isArray(v) && v.length >= 3 && v.every((x) => typeof x === 'number') ? v[0] + v[1] / 60 + v[2] / 3600 : null);
  const lat = dms(gps[2]), lon = dms(gps[4]);
  if (lat !== null && lon !== null) {
    out.gps = {
      latitude: Math.round(lat * (gps[1] === 'S' ? -1 : 1) * 1e6) / 1e6,
      longitude: Math.round(lon * (gps[3] === 'W' ? -1 : 1) * 1e6) / 1e6,
    };
    if (typeof gps[6] === 'number') out.gps.altitude_m = Math.round(gps[6] * (gps[5] === 1 ? -1 : 1) * 10) / 10;
  }
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

// Returns the TIFF payload Buffer of the first APP1 "Exif" segment, or null.
function findApp1Exif(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let o = 2;
  while (o + 4 <= b.length && b[o] === 0xff) {
    const m = b[o + 1];
    if (m === 0xff) { o++; continue; }
    if (m === 0xda || m === 0xd9) return null; // scan/EOI: no more headers
    const len = b.readUInt16BE(o + 2);
    if (len < 2) return null;
    if (m === 0xe1 && b.toString('latin1', o + 4, o + 10) === 'Exif\0\0') return b.subarray(o + 10, Math.min(o + 2 + len, b.length));
    o += 2 + len;
  }
  return null;
}

// ---------- header parsing ----------
// buf = leading bytes of the file. Returns {format,width,height,...} or {error,message}.
export function parseImage(buf) {
  if (buf.length < 4) return bad('file too short to be an image');
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return png(buf);
  if (buf[0] === 0xff && buf[1] === 0xd8) return jpeg(buf);
  const s6 = buf.toString('latin1', 0, 6);
  if (s6 === 'GIF87a' || s6 === 'GIF89a') return gif(buf);
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return webp(buf);
  if (buf[0] === 0x42 && buf[1] === 0x4d) return bmp(buf);
  return unsupported('not a PNG, JPEG, GIF, WebP or BMP file (by magic bytes)');
}

function png(b) {
  if (b.length < 33 || b.toString('latin1', 12, 16) !== 'IHDR') return bad('truncated PNG: no IHDR');
  const colorType = b[25];
  const names = { 0: 'grayscale', 2: 'rgb', 3: 'palette', 4: 'grayscale+alpha', 6: 'rgba' };
  let alpha = colorType === 4 || colorType === 6;
  // palette images carry transparency in a tRNS chunk that precedes IDAT
  for (let o = 33; colorType === 3 && o + 8 <= b.length;) {
    const len = b.readUInt32BE(o), type = b.toString('latin1', o + 4, o + 8);
    if (type === 'tRNS') { alpha = true; break; }
    if (type === 'IDAT') break;
    o += 12 + len;
  }
  return {
    format: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20), bit_depth: b[24],
    color_type: names[colorType] ?? `unknown(${colorType})`, interlaced: b[28] === 1, has_alpha: alpha,
  };
}

function jpeg(b) {
  let o = 2, app0 = false;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) return bad('corrupt JPEG: expected marker');
    const m = b[o + 1];
    if (m === 0xff) { o++; continue; }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { o += 2; continue; }
    if (m === 0xd9 || m === 0xda) return bad('corrupt JPEG: no frame header before image data');
    const len = b.readUInt16BE(o + 2);
    if (len < 2) return bad('corrupt JPEG: bad segment length');
    if (m === 0xe0 && b.toString('latin1', o + 4, o + 8) === 'JFIF') app0 = true;
    const sof = m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
    if (sof) {
      if (o + 10 > b.length) return bad('truncated JPEG frame header');
      const exif = parseExif(b);
      const r = {
        format: 'jpeg', width: b.readUInt16BE(o + 7), height: b.readUInt16BE(o + 5), bit_depth: b[o + 4],
        components: b[o + 9], progressive: m === 0xc2, has_jfif: app0, has_exif: exif.has_exif, has_alpha: false,
      };
      if (exif.orientation) r.orientation = exif.orientation;
      if (!r.width || !r.height) return bad('JPEG reports zero dimensions');
      return r;
    }
    o += 2 + len;
  }
  return bad(`truncated JPEG: no frame header in first ${b.length} bytes`);
}

function gif(b) {
  if (b.length < 10) return bad('truncated GIF');
  return { format: 'gif', width: b.readUInt16LE(6), height: b.readUInt16LE(8), has_alpha: null, frame_count: null };
}

function webp(b) {
  if (b.length < 30) return bad('truncated WebP');
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') {
    return { format: 'webp', variant: 'VP8X', width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3), has_alpha: !!(b[20] & 0x10), animated: !!(b[20] & 0x02) };
  }
  if (kind === 'VP8L') {
    if (b[20] !== 0x2f) return bad('corrupt WebP lossless header');
    const v = b.readUInt32LE(21);
    return { format: 'webp', variant: 'VP8L', width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1, has_alpha: !!((v >> 28) & 1), animated: false };
  }
  if (kind === 'VP8 ') {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return bad('corrupt WebP lossy header');
    return { format: 'webp', variant: 'VP8', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff, has_alpha: false, animated: false };
  }
  return bad(`unknown WebP chunk ${JSON.stringify(kind)}`);
}

function bmp(b) {
  if (b.length < 26) return bad('truncated BMP');
  const hs = b.readUInt32LE(14);
  if (hs === 12) return { format: 'bmp', width: b.readUInt16LE(18), height: b.readUInt16LE(20), has_alpha: false };
  if (b.length < 30) return bad('truncated BMP');
  return { format: 'bmp', width: b.readInt32LE(18), height: Math.abs(b.readInt32LE(22)), has_alpha: null };
}

// Read a file's header and parse it; adds byte size. File must already be validated (inputFile).
export function probeImageFile(p) {
  const r = parseImage(readHead(p));
  if (r.error) return r;
  return { ...r, bytes: statSync(p).size };
}

// Width/height after applying EXIF orientation (5-8 swap axes).
export const orientedDims = (i) => (i.orientation >= 5 ? { width: i.height, height: i.width } : { width: i.width, height: i.height });

// Same bounded scale as everywhere: fit inside max x max, never upscale, keep aspect.
export const scaleFilter = (max) => `scale='min(iw,${max})':'min(ih,${max})':force_original_aspect_ratio=decrease`;
