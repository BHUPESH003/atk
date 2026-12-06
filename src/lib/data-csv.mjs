// Streaming RFC 4180 CSV/TSV profiler with bounded memory. Not auto-registered.
import { createReadStream } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';

export const DISTINCT_CAP = 10_000; // per column
const CELL_KEEP = 200; // chars kept per distinct value key

export function sniffDelimiter(head) {
  let line = '', q = false;
  for (const ch of head) { if (ch === '"') q = !q; else if (!q && (ch === '\n' || ch === '\r')) break; line += ch; }
  let best = ',', n = -1;
  for (const d of [',', '\t', ';', '|']) { const c = line.split(d).length; if (c > n) { n = c; best = d; } }
  return best;
}

// Calls onRow(fields[]) per record. Handles quotes, escaped "" and newlines inside quotes, CRLF, BOM, no trailing newline.
export async function streamCsv(file, delim, onRow) {
  const dec = new StringDecoder('utf8');
  let field = '', row = [], inQ = false, afterQ = false, first = true, pendingCR = false, any = false;
  const endField = () => { row.push(field); field = ''; afterQ = false; };
  const endRow = () => { endField(); onRow(row); row = []; any = false; };
  const feed = (s) => {
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (pendingCR) { pendingCR = false; if (ch === '\n') continue; }
      if (inQ) {
        if (ch === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else if (i + 1 === s.length) { /* quote at chunk end: decide next char */ inQ = false; afterQ = true; pendingQuote = true; } else { inQ = false; afterQ = true; } }
        else field += ch;
        continue;
      }
      if (pendingQuote) { pendingQuote = false; if (ch === '"') { field += '"'; inQ = true; afterQ = false; continue; } }
      any = true;
      if (ch === '"' && field === '' && !afterQ) inQ = true;
      else if (ch === delim) endField();
      else if (ch === '\n') endRow();
      else if (ch === '\r') { endRow(); pendingCR = true; }
      else field += ch;
    }
  };
  let pendingQuote = false;
  for await (const buf of createReadStream(file)) {
    let s = dec.write(buf);
    if (first && s) { first = false; if (s.charCodeAt(0) === 0xfeff) s = s.slice(1); }
    feed(s);
  }
  feed(dec.end());
  if (inQ || any || field !== '' || row.length) endRow();
}

const RE = {
  int: /^-?(0|[1-9]\d*)$/,
  num: /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/,
  bool: /^(true|false)$/i,
  date: /^\d{4}-\d{2}-\d{2}$/,
  ts: /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/,
};
const trunc = (s, n = 80) => (s.length > n ? s.slice(0, n) + '…' : s);

export async function profileCsv(file, { delimiter, maxColumns, sampleRows }) {
  const delim = delimiter;
  let names = null, cols = [], rows = 0, ragged = 0, width = 0;
  const sample = [];
  await streamCsv(file, delim, (r) => {
    if (!names) {
      width = r.length;
      names = r.map((n, i) => n || `column${i + 1}`);
      cols = names.slice(0, maxColumns).map(() => ({ n: 0, nulls: 0, int: 0, num: 0, bool: 0, date: 0, ts: 0, min: Infinity, max: -Infinity, dmin: null, dmax: null, freq: new Map(), capped: false }));
      return;
    }
    if (r.length === 1 && r[0] === '' && width > 1) return; // blank line
    rows++;
    if (r.length !== width) ragged++;
    if (sample.length < sampleRows) sample.push(r.slice(0, cols.length).map((v) => trunc(v)));
    for (let i = 0; i < cols.length; i++) {
      const v = r[i] ?? '', c = cols[i];
      if (v === '') { c.nulls++; continue; }
      c.n++;
      if (RE.int.test(v)) { c.int++; const x = Number(v); if (x < c.min) c.min = x; if (x > c.max) c.max = x; }
      else if (RE.num.test(v)) { c.num++; const x = Number(v); if (x < c.min) c.min = x; if (x > c.max) c.max = x; }
      else if (RE.bool.test(v)) c.bool++;
      else if (RE.date.test(v) || RE.ts.test(v)) { RE.date.test(v) ? c.date++ : c.ts++; if (c.dmin === null || v < c.dmin) c.dmin = v; if (c.dmax === null || v > c.dmax) c.dmax = v; }
      const k = v.length > CELL_KEEP ? v.slice(0, CELL_KEEP) : v;
      const f = c.freq.get(k);
      if (f !== undefined) c.freq.set(k, f + 1);
      else if (c.freq.size < DISTINCT_CAP) c.freq.set(k, 1);
      else c.capped = true;
    }
  });
  if (!names) return { empty: true };
  const columns = cols.map((c, i) => {
    let type = 'text';
    if (c.n === 0) type = 'empty';
    else if (c.int === c.n) type = 'integer';
    else if (c.int + c.num === c.n) type = 'double';
    else if (c.bool === c.n) type = 'boolean';
    else if (c.date === c.n) type = 'date';
    else if (c.date + c.ts === c.n) type = 'timestamp';
    const o = { name: trunc(names[i]), type, nulls: c.nulls, null_pct: rows ? Math.round((c.nulls / rows) * 1000) / 10 : 0, distinct: c.freq.size, distinct_is_lower_bound: c.capped };
    if (type === 'integer' || type === 'double') { o.min = c.min; o.max = c.max; }
    if (type === 'date' || type === 'timestamp') { o.min = c.dmin; o.max = c.dmax; }
    if (type === 'text' && !c.capped && c.freq.size <= 100)
      o.top_values = [...c.freq].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5).map(([v, n]) => ({ value: trunc(v), count: n }));
    return o;
  });
  return { rows, total_columns: width, names: names.slice(0, maxColumns).map((n) => trunc(n)), columns, sample, ragged };
}
