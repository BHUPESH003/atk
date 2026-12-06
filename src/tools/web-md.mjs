// Tiered fetch of a web page as bounded Markdown with honest diagnostics and SSRF protection.
// Tier 1 static GET (node http/https, validated IPs), tier 2 built-in extractor, optional tier 3 trafilatura.
// No headless-browser tier exists: JS-rendered pages are reported, never faked.
import { ok, fail, run as sh, which, cap } from '../lib/run.mjs';
import { fetchSafe, typeKind } from '../lib/web-fetch.mjs';
import { parse, selectMain, metaOf, toMarkdown, diagnose } from '../lib/web-html.mjs';

export const meta = {
  id: 'web.md',
  summary: 'Fetch a URL and return clean bounded Markdown (title, byline, links) with diagnostics for JS-rendered shells and bot-blocked pages; blocks private/internal addresses (SSRF)',
  input: {
    url: { type: 'string', description: 'http(s) URL to fetch' },
    render: { type: 'string', description: 'auto (default) | never | always. auto/always use trafilatura for extraction if installed; no browser tier exists' },
    max_chars: { type: 'number', description: 'Cap on returned markdown chars (default 20000)' },
    links: { type: 'boolean', description: 'Also return up to 50 links from the extracted content' },
    timeout_s: { type: 'number', description: 'Overall timeout in seconds (default 20, max 120)' },
  },
  needs: [{ py: 'trafilatura', optional: true, hint: 'pip install trafilatura', license: 'Apache-2.0, subprocess only' }],
};

const PY_SRC = "import sys,trafilatura\nh=sys.stdin.read()\nr=trafilatura.extract(h,output_format='markdown',include_links=True,include_tables=True,url=sys.argv[1])\nsys.stdout.write(r or '')";

async function trafilatura(html, url) {
  if (!which('python3')) return null;
  const chk = await sh('python3', ['-I', '-c', 'import trafilatura'], { timeout: 20_000 });
  if (chk.missing || chk.code !== 0) return null;
  const r = await sh('python3', ['-I', '-c', PY_SRC, url], { input: html, timeout: 60_000, maxBytes: 5_000_000 });
  return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : undefined; // undefined = installed but extracted nothing
}

function decodeBody(buf, ct) {
  let cs = /charset=["']?([\w-]+)/i.exec(ct ?? '')?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.subarray(0, 2048).toString('latin1'))?.[1] ?? 'utf-8';
  try { return new TextDecoder(cs).decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}

export async function run(input = {}) {
  const { url } = input;
  if (typeof url !== 'string' || !url.trim()) return fail('bad_input', 'url is required');
  const render = input.render ?? 'auto';
  if (!['auto', 'never', 'always'].includes(render)) return fail('bad_input', 'render must be auto | never | always');
  const num = (v, d, lo, hi) => (v === undefined || v === '' ? d : Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : NaN);
  const maxChars = num(input.max_chars, 20000, 100, 500000), timeoutS = num(input.timeout_s, 20, 0.1, 120);
  if (Number.isNaN(maxChars)) return fail('bad_input', 'max_chars must be 100..500000');
  if (Number.isNaN(timeoutS)) return fail('bad_input', 'timeout_s must be 0.1..120');
  const wantLinks = input.links === true || input.links === 'true';

  const r = await fetchSafe(url.trim(), { timeoutMs: timeoutS * 1000, allowPrivate: process.env.ATK_ALLOW_PRIVATE_NET === '1' });
  if (r.ok === false) return r;
  const ct = r.headers['content-type'] ?? '';
  const kind = ct ? typeKind(ct) : null;
  const body = decodeBody(r.body, ct);
  const sniffHtml = !ct && /^\s*<(!doctype|html|head|body|\w)/i.test(body);
  const warnings = [];
  const diag = { status: r.status, final_url: r.finalUrl, redirects: r.redirects, bytes: r.body.length, content_type: ct || null };
  const base = { url: url.trim(), final_url: r.finalUrl };
  if (r.status >= 400) warnings.push(`HTTP status ${r.status}; content below is the error response, not the requested page`);

  if (!(kind === 'html' || sniffHtml)) { // json / xml / text: no extraction, just bound it
    let text = body;
    if (kind === 'json') { try { text = JSON.stringify(JSON.parse(body), null, 1); } catch {} }
    const c = cap(text, maxChars);
    if (c.truncated) warnings.push(`output cut at max_chars=${maxChars} of ${text.length}; retry with a larger max_chars`);
    return ok({ ...base, title: null, byline: null, markdown: c.text, chars: c.text.length, engine: 'raw', diagnostics: { ...diag, looks_js_rendered: false, blocked_suspected: [403, 429, 503].includes(r.status), blocked_signals: [] } }, { warnings, truncated: c.truncated });
  }

  const root = parse(body);
  const { node, how } = selectMain(root);
  const links = [];
  let md = toMarkdown(node, r.finalUrl, links);
  const { title, byline } = metaOf(root);
  let engine = 'builtin-html2md';
  if (render !== 'never') {
    const t = await trafilatura(body, r.finalUrl);
    if (t) { md = t; engine = 'trafilatura'; }
    else if (t === undefined) warnings.push('trafilatura is installed but extracted nothing; used the built-in extractor');
  }
  if (title && !/^#\s/.test(md)) md = `# ${title}\n\n${md}`.trim();
  const d = diagnose(body, root, md.length, r.status);
  const out = { ...base, title, byline, markdown: '', chars: 0, engine, extraction: engine === 'builtin-html2md' ? how : undefined };
  if (d.looks_js_rendered) { warnings.push('page looks JS-rendered: little server-side text, so the content above is likely incomplete'); out.recommend = 'use a browser tool'; }
  if (d.blocked_suspected) { warnings.push(`bot protection or block suspected (${d.blocked_signals.join(', ')}); this tool does not bypass it`); out.recommend ??= 'use a browser tool or another source'; }
  const c = cap(md, maxChars);
  let text = c.text;
  if (c.truncated) { const k = text.lastIndexOf('\n\n'); if (k > maxChars * 0.5) text = text.slice(0, k); warnings.push(`output cut at max_chars=${maxChars} of ${md.length}; retry with a larger max_chars`); }
  out.markdown = text; out.chars = text.length;
  if (wantLinks) { const seen = new Set(); const uniq = links.filter((l) => !seen.has(l.href + l.text) && seen.add(l.href + l.text)); out.links = uniq.slice(0, 50); out.links_total = uniq.length; }
  out.diagnostics = { ...diag, ...d };
  return ok(out, { warnings, truncated: c.truncated });
}
