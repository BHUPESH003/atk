// Test-only: hand-built minimal PDFs (no deps). pages = array of text-line arrays; image=true makes text-less pages
// that each hold a gray image XObject (a "scanned-like" PDF).
export function makePdf(pages, { image = false } = {}) {
  const objs = [];
  const add = (s) => objs.push(s) && objs.length;
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(`<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((lines, i) => {
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >>${image ? ` /XObject << /Im ${4 + pages.length * 2} 0 R >>` : ''} >> >>`);
    const body = image ? 'q 400 0 0 400 100 200 cm /Im Do Q'
      : `BT /F1 11 Tf 50 750 Td 13 TL ${lines.map((l) => `(${l.replace(/[()\\]/g, '\\$&')}) Tj T*`).join(' ')} ET`;
    add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
  });
  if (image) {
    const hex = `${'00 80 ff 40 '.repeat(16).trim()}>`;
    add(`<< /Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length ${hex.length} >>\nstream\n${hex}\nendstream`);
  }
  let out = '%PDF-1.4\n';
  const off = [];
  objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

export const loremPages = (n, linesPer = 40) => Array.from({ length: n }, (_, p) =>
  Array.from({ length: linesPer }, (_, l) => `Page ${p + 1} line ${l + 1}: the quick brown fox jumps over the lazy dog${l === 3 && p === 2 ? ' NEEDLE-42' : ''}`));

// Test-only helpers. writeFake(dir,name,shellScript) creates an executable stub; withPath runs fn with PATH replaced.
import { writeFileSync, chmodSync } from 'node:fs';
import path from 'node:path';
export function writeFake(dir, name, script) {
  const p = path.join(dir, name);
  writeFileSync(p, `#!/bin/sh\n${script}\n`);
  chmodSync(p, 0o755);
}
export async function withPath(newPath, fn) {
  const old = process.env.PATH;
  process.env.PATH = newPath;
  try { return await fn(); } finally { process.env.PATH = old; }
}
