// Dependency-free HTML to Markdown extractor. Tolerant tokenizer + small DOM; not a spec-compliant HTML5 parser.
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const RAW = new Set(['script', 'style', 'textarea', 'title', 'noscript']);
const DROP = new Set('script style nav footer aside form template svg iframe select button noscript head link meta object canvas dialog'.split(' '));
const BLOCKP = new Set('address article aside blockquote div dl fieldset footer form h1 h2 h3 h4 h5 h6 header hr main nav ol p pre section table ul'.split(' '));
const CLOSES = { li: ['li'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], tr: ['tr', 'td', 'th'], td: ['td', 'th'], th: ['td', 'th'], option: ['option'] };
const BOUNDARY = new Set(['ul', 'ol', 'table', 'dl', 'select', 'div', 'body', 'html']);
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', copy: '©', reg: '®', trade: '™', laquo: '«', raquo: '»',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', euro: '€', pound: '£', yen: '¥', cent: '¢', deg: '°', times: '×', divide: '÷', plusmn: '±', sect: '§', para: '¶', larr: '←', rarr: '→', uarr: '↑', darr: '↓', check: '✓', eacute: 'é', egrave: 'è', agrave: 'à', uuml: 'ü', ouml: 'ö', auml: 'ä', ntilde: 'ñ', szlig: 'ß' };
export const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
  if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1); try { return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : ''; } catch { return ''; } }
  return ENT[e] ?? ENT[e.toLowerCase()] ?? m;
});
function attrs(s) {
  const o = {}; const re = /([^\s=\/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g; let m;
  while ((m = re.exec(s))) o[m[1].toLowerCase()] ??= decode(m[2] ?? m[3] ?? m[4] ?? '');
  return o;
}

export function parse(html) {
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root]; let cur = root;
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[^>]*>|<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  let last = 0, m;
  const text = (t) => { if (t) cur.children.push({ text: t }); };
  while ((m = re.exec(html))) {
    text(html.slice(last, m.index)); last = re.lastIndex;
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) { for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; cur = stack[i - 1]; break; } continue; }
    if (cur.tag === 'p' && BLOCKP.has(tag)) { stack.pop(); cur = stack.at(-1); }
    if (CLOSES[tag]) {
      let idx;
      for (let i = stack.length - 1; i > 0 && !BOUNDARY.has(stack[i].tag) && !(tag.startsWith('t') && stack[i].tag === 'table'); i--) if (CLOSES[tag].includes(stack[i].tag)) idx = i;
      if (idx) { stack.length = idx; cur = stack[idx - 1]; }
    }
    const node = { tag, attrs: attrs(m[3]), children: [] };
    cur.children.push(node);
    if (VOID.has(tag) || m[3].trimEnd().endsWith('/')) continue;
    if (RAW.has(tag)) {
      const er = new RegExp(`</${tag}\\s*>`, 'ig'); er.lastIndex = re.lastIndex;
      const em = er.exec(html);
      node.children.push({ text: html.slice(re.lastIndex, em ? em.index : html.length), raw: true });
      re.lastIndex = last = em ? er.lastIndex : html.length;
      continue;
    }
    if (stack.length < 400) { stack.push(node); cur = node; }
  }
  text(html.slice(last));
  return root;
}

const dropped = (n) => DROP.has(n.tag) || n.attrs.hidden !== undefined || n.attrs['aria-hidden'] === 'true' || /display\s*:\s*none/i.test(n.attrs.style ?? '');
const memo = new WeakMap();
function tlen(n) { // visible text length
  if (n.text !== undefined) return n.raw ? 0 : decode(n.text).replace(/\s+/g, ' ').trim().length;
  if (memo.has(n)) return memo.get(n);
  const v = dropped(n) ? 0 : n.children.reduce((a, c) => a + tlen(c), 0);
  memo.set(n, v); return v;
}
const walkAll = (n, f) => { if (n.tag) { f(n); n.children.forEach((c) => walkAll(c, f)); } };
const find = (n, pred) => { let r = null; walkAll(n, (x) => { if (!r && pred(x)) r = x; }); return r; };
const rawText = (n) => (n.text !== undefined ? decode(n.text) : n.tag === 'br' ? '\n' : n.children.map(rawText).join(''));

export function selectMain(root) {
  const body = find(root, (n) => n.tag === 'body') ?? root;
  const total = tlen(body);
  let main = find(body, (n) => (n.tag === 'main' || n.attrs.role === 'main') && !dropped(n));
  if (!main) { const arts = []; walkAll(body, (n) => { if (n.tag === 'article' && !dropped(n)) arts.push(n); }); if (arts.length) { arts.sort((a, b) => tlen(b) - tlen(a)); if (tlen(arts[0]) >= total * 0.5) main = arts[0]; } }
  if (main && tlen(main) >= 100) return { node: main, how: main.tag === 'article' ? 'article' : 'main' };
  let cur = body;
  for (;;) {
    const kids = cur.children.filter((c) => c.tag && !dropped(c));
    const best = kids.sort((a, b) => tlen(b) - tlen(a))[0];
    if (best && tlen(best) >= 0.6 * tlen(cur) && tlen(best) > 0 && !['p', 'ul', 'ol', 'table', 'pre'].includes(best.tag)) cur = best; else break;
  }
  return { node: cur, how: cur === body ? 'body' : 'densest-block' };
}

export function metaOf(root) {
  const head = find(root, (n) => n.tag === 'title');
  let title = head ? decode(head.children.map((c) => c.text ?? '').join('')).replace(/\s+/g, ' ').trim() : '';
  if (!title) { const h1 = find(root, (n) => n.tag === 'h1'); if (h1) title = rawText(h1).replace(/\s+/g, ' ').trim(); }
  let byline = null;
  const m = find(root, (n) => n.tag === 'meta' && /^(author|article:author)$/i.test(n.attrs.name ?? n.attrs.property ?? '') && n.attrs.content);
  if (m) byline = m.attrs.content;
  else { const e = find(root, (n) => n.tag && !dropped(n) && n.tag !== 'html' && n.tag !== 'body' && (n.attrs.rel === 'author' || n.attrs.itemprop === 'author' || /(^|[\s_-])(byline|author)([\s_-]|$)/i.test(n.attrs.class ?? '')) && tlen(n) > 0 && tlen(n) <= 100); if (e) byline = rawText(e).replace(/\s+/g, ' ').trim(); }
  if (byline) byline = byline.replace(/^by\s+/i, '').trim().slice(0, 100) || null;
  return { title: title || null, byline };
}

const BLOCKS = new Set('address article aside blockquote body dd details div dl dt fieldset figcaption figure footer h1 h2 h3 h4 h5 h6 header hr main ol p pre section summary table tbody thead tfoot ul center'.split(' '));
export function toMarkdown(node, baseUrl, links = []) {
  const nl = (b, n) => { b.s = b.s.replace(/[ \t]+$/, ''); if (!b.s) return; const have = b.s.match(/\n*$/)[0].length; if (have < n) b.s += '\n'.repeat(n - have); };
  const addText = (b, s) => { s = s.replace(/[\s ]+/g, ' '); if (!b.s || /\s$/.test(b.s)) s = s.replace(/^ /, ''); b.s += s; };
  const sub = (n, st) => { const b = { s: '' }; n.children.forEach((c) => walk(c, b, st)); return b.s; };
  const abs = (h) => { try { const u = new URL(h, baseUrl); return /^(https?|mailto):$/.test(u.protocol) ? u.href : null; } catch { return null; } };
  function table(n, b, st) {
    const rows = []; const gather = (x) => x.children.forEach((c) => { if (c.tag === 'tr') rows.push(c); else if (['thead', 'tbody', 'tfoot'].includes(c.tag)) gather(c); });
    gather(n);
    let nested = false; walkAll(n, (x) => { if (x !== n && x.tag === 'table') nested = true; });
    if (!rows.length || nested) { n.children.forEach((c) => walk(c, b, st)); return; }
    const grid = rows.map((r) => r.children.filter((c) => c.tag === 'td' || c.tag === 'th').map((c) => sub(c, st).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim()));
    const w = Math.max(...grid.map((r) => r.length));
    if (!w) return;
    const line = (r) => '| ' + Array.from({ length: w }, (_, i) => r[i] ?? '').join(' | ') + ' |';
    nl(b, 2);
    b.s += [line(grid[0]), line(Array(w).fill('---')), ...grid.slice(1).map(line)].join('\n');
    nl(b, 2);
  }
  function walk(n, b, st) {
    if (n.text !== undefined) { if (n.raw) return; if (st.pre) b.s += decode(n.text); else addText(b, decode(n.text)); return; }
    if (dropped(n)) return;
    const t = n.tag;
    if (/^h[1-6]$/.test(t)) { const x = sub(n, st).replace(/\s+/g, ' ').trim(); if (x) { nl(b, 2); b.s += '#'.repeat(+t[1]) + ' ' + x; nl(b, 2); } return; }
    switch (t) {
      case 'br': b.s = b.s.replace(/[ \t]+$/, '') + '\n'; return;
      case 'hr': nl(b, 2); b.s += '---'; nl(b, 2); return;
      case 'img': return;
      case 'ul': case 'ol': { nl(b, st.list.length ? 1 : 2); const s2 = { ...st, list: [...st.list, { ol: t === 'ol', i: 0 }] }; n.children.forEach((c) => walk(c, b, s2)); nl(b, st.list.length ? 1 : 2); return; }
      case 'li': { nl(b, 1); const L = st.list.at(-1) ?? { ol: false, i: 0 }; const x = sub(n, st).trim(); if (x) { b.s += '  '.repeat(Math.max(0, st.list.length - 1)) + (L.ol ? `${++L.i}. ` : '- ') + x; nl(b, 1); } return; }
      case 'pre': { const code = rawText(n).replace(/^\n/, '').replace(/\s+$/, ''); const c = find(n, (x) => x.tag === 'code'); const lang = (c?.attrs.class ?? n.attrs.class ?? '').match(/(?:language|lang)-([\w+-]+)/)?.[1] ?? ''; nl(b, 2); b.s += '```' + lang + '\n' + code + '\n```'; nl(b, 2); return; }
      case 'code': case 'kbd': case 'samp': { const x = sub(n, { ...st, pre: false }).trim(); if (x) b.s += '`' + x.replace(/`/g, "'") + '`'; return; }
      case 'strong': case 'b': { const x = sub(n, st).trim(); if (x) b.s += '**' + x + '**'; return; }
      case 'em': case 'i': { const x = sub(n, st).trim(); if (x) b.s += '*' + x + '*'; return; }
      case 'a': {
        const x = sub(n, st); const href = n.attrs.href && !n.attrs.href.startsWith('#') ? abs(n.attrs.href) : null; const label = x.replace(/\s+/g, ' ').trim();
        if (href && label) { b.s += `[${label}](${href})`; links.push({ text: label.slice(0, 200), href }); } else b.s += x;
        return;
      }
      case 'blockquote': { const x = sub(n, st).trim(); if (x) { nl(b, 2); b.s += x.split('\n').map((l) => '> ' + l).join('\n'); nl(b, 2); } return; }
      case 'table': table(n, b, st); return;
      case 'tr': nl(b, 1); n.children.forEach((c) => walk(c, b, st)); nl(b, 1); return;
      case 'td': case 'th': n.children.forEach((c) => walk(c, b, st)); b.s += ' '; return;
      default:
        if (BLOCKS.has(t)) { nl(b, 2); n.children.forEach((c) => walk(c, b, st)); nl(b, 2); } else n.children.forEach((c) => walk(c, b, st));
    }
  }
  const b = { s: '' };
  walk(node, b, { list: [], pre: false });
  return b.s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Heuristics for pages that need a browser or are bot-challenged. Inputs are the raw html and the extracted markdown.
export function diagnose(html, root, mdLen, status) {
  let scriptBytes = 0; let noscriptMsg = false; let emptyRoot = false;
  walkAll(root, (n) => {
    if (n.tag === 'script') scriptBytes += (n.children[0]?.text.length ?? 0) + (n.attrs.src ? 200 : 0);
    if (n.tag === 'noscript' && /enable\s+javascript|requires?\s+javascript|javascript\s+(is\s+)?(required|disabled|must)|turn on javascript/i.test(n.children[0]?.text ?? '')) noscriptMsg = true;
    if (n.tag === 'div' && /^(root|app|__next|__nuxt|svelte|q-app)$/i.test(n.attrs.id ?? '') && tlen(n) === 0) emptyRoot = true;
  });
  const js = mdLen < 500 && (noscriptMsg || emptyRoot || scriptBytes > 20000 || (scriptBytes > 2000 && scriptBytes > 5 * mdLen));
  const signals = [];
  if ([403, 429, 503].includes(status)) signals.push(`status ${status}`);
  const head = html.slice(0, 60000);
  for (const [re, name] of [[/Just a moment\.\.\./i, "'Just a moment...'"], [/cf-chl|__cf_chl|challenge-platform/i, 'cf-chl'], [/Attention Required! \| Cloudflare/i, 'Cloudflare block page'], [/Checking your browser before accessing/i, 'browser check'], [/cf-browser-verification/i, 'cf-browser-verification'], [/Enable JavaScript and cookies to continue/i, 'enable JS and cookies'], [/g-recaptcha|h-captcha|cf-turnstile/i, 'captcha widget'], [/Access Denied[\s\S]{0,200}Reference #/i, 'Akamai access denied']])
    if (re.test(head) && (status >= 400 || mdLen < 1500)) signals.push(name);
  return { looks_js_rendered: js, blocked_suspected: signals.length > 0, blocked_signals: signals, script_bytes: scriptBytes, noscript_requires_js: noscriptMsg };
}
