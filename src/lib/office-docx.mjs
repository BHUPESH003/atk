// WordprocessingML helpers: targeted string operations on word/document.xml (NO parse/serialise round trip, which can
// drop namespace declarations). Scope: body paragraphs, text runs, tracked ins/del. Everything else is left untouched.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unesc = (s) => s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, g) =>
  g[0] === '#' ? String.fromCodePoint(g[1] === 'x' ? parseInt(g.slice(2), 16) : +g.slice(1)) : ENT[g]);
export const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => esc(s).replace(/"/g, '&quot;');

// Outermost <w:p> elements: [{start,end,xml,nested}] (nested = contains another paragraph, e.g. a text box).
export function paragraphs(doc) {
  const re = /<(\/?)w:p(?=[\s>/])[^>]*?(\/?)>/g;
  const out = [];
  let depth = 0, cur = null, m;
  while ((m = re.exec(doc))) {
    const close = m[1] === '/', self = m[2] === '/';
    if (close) {
      if (--depth === 0) { cur.end = re.lastIndex; cur.xml = doc.slice(cur.start, cur.end); out.push(cur); }
    } else if (self) {
      if (depth === 0) out.push({ start: m.index, end: re.lastIndex, xml: m[0], nested: false });
      else cur.nested = true;
    } else {
      if (depth++ === 0) cur = { start: m.index, nested: false }; else cur.nested = true;
    }
  }
  return out;
}

const RUN = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>|<w:r\s*\/>/g;
const stripMoveFrom = (x) => x.replace(/<w:moveFrom\b[^>]*>[\s\S]*?<\/w:moveFrom>/g, '');
const TOK = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t\s*\/>|<w:tab\s*\/>|<w:br(?:\s[^>]*)?\/>|<w:cr\s*\/>|<w:lastRenderedPageBreak\s*\/>/g;

// Run model: attrs (opening-tag attributes), rPr (string), chars (accepted text, one char per entry; tab/br = \t/\n),
// opaque (run holds something other than rPr + text/tab/br: drawing, field char, footnote ref...).
export function parseRun(xml) {
  const open = /^<w:r((?:\s[^>]*?)?)\/?>/.exec(xml);
  const attrs = open[1] ?? '';
  let body = /^<w:r(?:\s[^>]*)?>/.test(xml) ? xml.replace(/^<w:r(?:\s[^>]*)?>/, '').replace(/<\/w:r>$/, '') : '';
  const rm = /^\s*(<w:rPr>[\s\S]*?<\/w:rPr>|<w:rPr\s*\/>)/.exec(body);
  const rPr = rm ? rm[1] : '';
  if (rm) body = body.slice(rm[0].length);
  let chars = '';
  for (const t of body.matchAll(TOK)) {
    if (t[0].startsWith('<w:tab')) chars += '\t';
    else if (t[0].startsWith('<w:t')) chars += unesc(t[1] ?? '');
    else if (t[0].startsWith('<w:br') || t[0].startsWith('<w:cr')) chars += '\n';
  }
  const opaque = body.replace(TOK, '').trim() !== '';
  return { attrs, rPr, chars: [...chars], opaque };
}

export function paraText(pxml) {
  let s = '';
  for (const r of stripMoveFrom(pxml).matchAll(RUN)) s += parseRun(r[0]).chars.join('');
  return s;
}

export const TRACK = /<w:(?:ins|del|moveFrom|moveTo|rPrChange|pPrChange|sectPrChange|tblPrChange|trPrChange|tcPrChange)[\s>/]/;
const FLAGGED = /<w:(?:hyperlink|fldSimple|sdt|smartTag|customXml|oMath|oMathPara|dir|bdo|fldChar|txbxContent)[\s>/]/;

export function styleOf(pxml) {
  return /<w:pStyle\s+w:val="([^"]*)"/.exec(pxml)?.[1] ?? null;
}

export function listChanges(doc) {
  const out = [];
  const ps = paragraphs(doc);
  ps.forEach((p, i) => {
    for (const m of p.xml.matchAll(/<w:(ins|del)\s([^>]*?)(?<!\/)>([\s\S]*?)<\/w:\1>/g)) {
      const a = (n) => new RegExp(`w:${n}="([^"]*)"`).exec(m[2])?.[1];
      const text = [...m[3].matchAll(/<w:(?:t|delText)(?:\s[^>]*)?>([\s\S]*?)<\/w:(?:t|delText)>/g)].map((x) => unesc(x[1])).join('');
      out.push({ type: m[1] === 'ins' ? 'insertion' : 'deletion', paragraph: i, author: a('author') ?? null, date: a('date') ?? null, id: a('id') ?? null, text });
    }
  });
  const other = (doc.match(/<w:(?:moveFrom|moveTo|rPrChange|pPrChange|sectPrChange|tblPrChange|trPrChange|tcPrChange)[\s>/]/g) ?? []).length;
  return { changes: out, other };
}

function runXml(run, chars, deleted) {
  // chars: array of single chars; groups plain text into one w:t / w:delText, tab and newline as elements.
  const tag = deleted ? 'delText' : 't';
  let s = '', buf = '';
  const flush = () => { if (buf) { s += `<w:${tag} xml:space="preserve">${esc(buf)}</w:${tag}>`; buf = ''; } };
  for (const c of chars) {
    if (c === '\t') { flush(); s += '<w:tab/>'; } else if (c === '\n') { flush(); s += '<w:br/>'; } else buf += c;
  }
  flush();
  return s ? `<w:r${run.attrs}>${run.rPr}${s}</w:r>` : '';
}

// Plan + apply replacements. Returns {xml, found, replaced, touched} or {error:{code,message}}.
export function replaceInDoc(doc, { find, replaceWith, tracked, author, date, max }) {
  const ps = paragraphs(doc);
  const findChars = [...find];
  let nextId = Math.max(0, ...[...doc.matchAll(/\bw:id="(\d+)"/g)].map((m) => +m[1])) + 1;
  const edits = []; // {start,end,xml}
  let found = 0, replaced = 0;
  for (let pi = 0; pi < ps.length && replaced < max; pi++) {
    const p = ps[pi];
    const text = paraText(p.xml);
    if (!text.includes(find)) continue;
    const hasTrack = TRACK.test(p.xml);
    if (hasTrack) return { error: { code: 'unsupported', message: `paragraph ${pi} containing the text already has tracked changes; refusing to edit it (accept or reject them first)` } };
    if (p.nested || FLAGGED.test(p.xml)) return { error: { code: 'unsupported', message: `paragraph ${pi} containing the text has a hyperlink, field, content control, equation or text box; refusing to edit it` } };
    // runs with absolute char offsets in the paragraph text
    const runs = [];
    let off = 0;
    for (const r of p.xml.matchAll(RUN)) {
      const pr = parseRun(r[0]);
      runs.push({ ...pr, xs: r.index, xe: r.index + r[0].length, cs: off, ce: off + pr.chars.length });
      off += pr.chars.length;
    }
    const all = [...text];
    const matches = [];
    for (let i = 0; i + findChars.length <= all.length;) {
      if (findChars.every((c, k) => all[i + k] === c)) { matches.push([i, i + findChars.length]); i += findChars.length; } else i++;
    }
    found += matches.length;
    const take = matches.slice(0, max - replaced);
    // touched runs must be plain text runs
    for (const [s, e] of take) {
      for (const r of runs) if (r.cs < e && r.ce > s && r.opaque) {
        return { error: { code: 'unsupported', message: `match in paragraph ${pi} overlaps a run holding non-text content (image, field, footnote...); refusing to edit it` } };
      }
    }
    // build per-run replacement strings
    const patch = new Map(); // run index -> new xml
    const piecesFor = (ri) => patch.get(ri) ?? { head: null, parts: [] };
    for (const [s, e] of take) {
      const first = runs.findIndex((r) => r.cs < e && r.ce > s && r.ce > r.cs);
      const lastI = runs.map((r, i) => (r.cs < e && r.ce > s && r.ce > r.cs ? i : -1)).filter((i) => i >= 0).pop();
      const insId = nextId++;
      const insXml = () => {
        if (replaceWith === '') return '';
        const a = `w:id="${insId}" w:author="${escAttr(author)}" w:date="${date}"`;
        const fr = runs[first];
        return tracked ? `<w:ins ${a}>${runXml(fr, [...replaceWith], false)}</w:ins>` : runXml(fr, [...replaceWith], false);
      };
      for (let ri = first; ri <= lastI; ri++) {
        const r = runs[ri];
        if (!(r.cs < e && r.ce > s) || r.ce === r.cs) continue;
        const a = Math.max(s, r.cs) - r.cs, b = Math.min(e, r.ce) - r.cs;
        const st = piecesFor(ri);
        st.parts.push({ a, b, del: true, ins: ri === lastI ? insXml() : '', delId: nextId++ });
        patch.set(ri, st);
      }
    }
    // render patched runs
    let pxml = p.xml;
    const order = [...patch.keys()].sort((x, y) => y - x);
    for (const ri of order) {
      const r = runs[ri], st = patch.get(ri);
      let out = '', pos = 0;
      for (const part of st.parts) {
        if (part.a > pos) out += runXml(r, r.chars.slice(pos, part.a), false);
        const gone = r.chars.slice(part.a, part.b);
        if (tracked) {
          out += `<w:del w:id="${part.delId}" w:author="${escAttr(author)}" w:date="${date}">${runXml(r, gone, true)}</w:del>`;
        }
        out += part.ins;
        pos = part.b;
      }
      if (pos < r.chars.length) out += runXml(r, r.chars.slice(pos), false);
      // offsets stay valid because later runs are patched first
      pxml = pxml.slice(0, r.xs) + out + pxml.slice(r.xe);
    }
    // verify: accepted text of rewritten paragraph equals old text with matches substituted
    let expected = '';
    let at = 0;
    for (const [s, e] of take) { expected += all.slice(at, s).join('') + replaceWith; at = e; }
    expected += all.slice(at).join('');
    if (paraText(pxml) !== expected) return { error: { code: 'tool_failed', message: `internal check failed on paragraph ${pi}; nothing written` } };
    edits.push({ start: p.start, end: p.end, xml: pxml });
    replaced += take.length;
  }
  let xml = doc;
  for (const e of edits.reverse()) xml = xml.slice(0, e.start) + e.xml + xml.slice(e.end);
  return { xml, found, replaced, paragraphs: edits.length };
}
