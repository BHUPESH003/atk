import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { call } from '../src/registry.mjs';
import { classifyIp, makeLookup, checkUrl } from '../src/lib/web-ssrf.mjs';
import { fetchSafe } from '../src/lib/web-fetch.mjs';

const ARTICLE = `<!doctype html><html><head><title>Test &amp; Page</title><meta name="author" content="By Ada Lovelace"></head><body>
<nav><a href="/home">Home</a></nav><header><div class="site">SITE</div></header>
<main><h1>Static Title</h1><p>First paragraph with <b>bold</b>, <em>em</em>, <code>x&lt;y</code> and &#169; &mdash; <a href="/rel/page">a link</a>.</p>
<ul><li>one</li><li>two<ul><li>nested</li></ul></li></ul><ol><li>first</li><li>second</li></ol>
<table><tr><th>Name</th><th>Qty</th></tr><tr><td>apple</td><td>3</td></tr></table>
<pre><code class="language-js">const a = 1;
  if (a) b();</code></pre><p>${'Filler sentence to pass the length threshold. '.repeat(5)}</p></main>
<aside>related stuff</aside><form><input name=q></form><footer>copyright footer</footer><script>alert('x')</script><style>p{}</style></body></html>`;
const SHELL = `<!doctype html><html><head><title>App</title><script src="/bundle.js"></script><script>${'var a=1;'.repeat(4000)}</script></head><body><div id="root"></div><noscript>You need to enable JavaScript to run this app.</noscript></body></html>`;
const CF = `<html><head><title>Just a moment...</title></head><body><h1>Just a moment...</h1><script src="/cdn-cgi/challenge-platform/h/b/orchestrate"></script><div id="cf-chl-widget"></div></body></html>`;

let srv, port, saved;
before(async () => {
  saved = process.env.ATK_ALLOW_PRIVATE_NET;
  process.env.ATK_ALLOW_PRIVATE_NET = '1';
  srv = http.createServer((req, res) => {
    const u = req.url;
    const send = (code, type, body, h = {}) => { res.writeHead(code, { 'content-type': type, ...h }); res.end(body); };
    if (u === '/static') return send(200, 'text/html; charset=utf-8', ARTICLE);
    if (u === '/shell') return send(200, 'text/html', SHELL);
    if (u === '/cf') return send(403, 'text/html', CF);
    if (u === '/json') return send(200, 'application/json', '{"a":[1,2]}');
    if (u === '/png') return send(200, 'image/png', Buffer.from([137, 80, 78, 71]));
    if (u === '/big') { res.writeHead(200, { 'content-type': 'text/html' }); const c = Buffer.alloc(1024 * 1024, 'a'); for (let i = 0; i < 7; i++) res.write(c); return res.end(); }
    if (u === '/bomb') return send(200, 'text/plain', zlib.gzipSync(Buffer.alloc(8 * 1024 * 1024, 'a')), { 'content-encoding': 'gzip' });
    if (u === '/gz') return send(200, 'text/plain', zlib.gzipSync('zipped ok'), { 'content-encoding': 'gzip' });
    if (u === '/r1') return send(302, 'text/html', '', { location: '/static' });
    if (u.startsWith('/loop')) return send(302, 'text/html', '', { location: '/loop' + Math.random() });
    if (u === '/to-meta') return send(302, 'text/html', '', { location: 'http://169.254.169.254/latest/meta-data/' });
    if (u === '/to-file') return send(302, 'text/html', '', { location: 'file:///etc/passwd' });
    if (u === '/to-cred') return send(302, 'text/html', '', { location: 'http://user:pw@example.com/' });
    if (u === '/to-v6') return send(302, 'text/html', '', { location: 'http://[::ffff:7f00:1]/' });
    if (u === '/to-local') return send(302, 'text/html', '', { location: `http://localhost:${port}/static` });
    if (u === '/slow') return; // never answers
    if (u === '/long') return send(200, 'text/html', `<main><p>${'word '.repeat(5000)}</p><p>tail</p></main>`);
    if (u === '/ua') return send(200, 'text/plain', `${req.headers['user-agent']}|${req.headers.cookie ?? 'nocookie'}`);
    send(404, 'text/html', '<html><body><main><p>Not found here, sorry about that, really. '.padEnd(200, 'x') + '</p></main></body></html>');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  port = srv.address().port;
});
after(() => { srv.close(); srv.closeAllConnections?.(); if (saved === undefined) delete process.env.ATK_ALLOW_PRIVATE_NET; else process.env.ATK_ALLOW_PRIVATE_NET = saved; });
const W = (p, extra = {}) => call('web.md', { url: `http://127.0.0.1:${port}${p}`, ...extra });

test('static page: markdown, title, byline, boilerplate removed, links', async () => {
  const r = await W('/static', { links: true });
  assert.equal(r.ok, true);
  const d = r.data, m = d.markdown;
  assert.equal(d.title, 'Test & Page'); assert.equal(d.byline, 'Ada Lovelace');
  assert.equal(d.engine, 'builtin-html2md');
  assert.match(m, /^# Static Title/);
  assert.ok(m.includes('**bold**') && m.includes('*em*') && m.includes('`x<y`') && m.includes('© —'));
  assert.ok(m.includes(`[a link](http://127.0.0.1:${port}/rel/page)`));
  assert.ok(m.includes('- one\n- two\n  - nested') && m.includes('1. first\n2. second'));
  assert.ok(m.includes('| Name | Qty |\n| --- | --- |\n| apple | 3 |'));
  assert.ok(m.includes('```js\nconst a = 1;\n  if (a) b();\n```'));
  for (const bad of ['copyright footer', 'related stuff', 'alert(', 'Home', 'SITE']) assert.ok(!m.includes(bad), bad);
  assert.deepEqual(d.links.map((l) => l.text), ['a link']);
  assert.equal(d.diagnostics.status, 200); assert.equal(d.diagnostics.looks_js_rendered, false); assert.equal(d.diagnostics.blocked_suspected, false);
  assert.equal(d.diagnostics.content_type, 'text/html; charset=utf-8');
});

test('JS shell page is flagged, never pretended', async () => {
  const r = await W('/shell');
  assert.equal(r.ok, true);
  assert.equal(r.data.diagnostics.looks_js_rendered, true);
  assert.equal(r.data.recommend, 'use a browser tool');
  assert.ok(r.warnings.some((w) => w.includes('JS-rendered')));
});

test('Cloudflare challenge page: blocked_suspected', async () => {
  const r = await W('/cf');
  assert.equal(r.data.diagnostics.blocked_suspected, true);
  assert.ok(r.data.diagnostics.blocked_signals.includes('status 403'));
  assert.match(r.data.recommend, /browser/);
});

test('404 is returned with a warning, json pretty-printed, wrong type refused', async () => {
  const n = await W('/missing'); assert.equal(n.data.diagnostics.status, 404); assert.ok(n.warnings[0].includes('404'));
  const j = await W('/json'); assert.equal(j.data.engine, 'raw'); assert.equal(JSON.parse(j.data.markdown).a[1], 2);
  const p = await W('/png'); assert.equal(p.error.code, 'unsupported'); assert.equal(p.error.content_type, 'image/png');
});

test('oversized body and decompression bomb hit the 5 MB cap', async () => {
  assert.equal((await W('/big')).error.code, 'too_large');
  assert.equal((await W('/bomb')).error.code, 'too_large');
  assert.equal((await W('/gz')).data.markdown, 'zipped ok');
});

test('redirects followed (max 5), generic UA, no cookies', async () => {
  const r = await W('/r1'); assert.equal(r.data.diagnostics.redirects, 1); assert.ok(r.data.final_url.endsWith('/static'));
  const l = await W('/loop'); assert.equal(l.error.code, 'tool_failed'); assert.match(l.error.message, /redirects/);
  const u = await W('/ua'); assert.equal(u.data.markdown, 'atk-web/0.1|nocookie');
});

test('max_chars truncation is declared; bad inputs; timeout', async () => {
  const r = await W('/long', { max_chars: 1000 });
  assert.equal(r.truncated, true); assert.ok(r.data.markdown.length <= 1000); assert.ok(r.warnings.some((w) => w.includes('max_chars')));
  assert.equal((await call('web.md', {})).error.code, 'bad_input');
  assert.equal((await call('web.md', { url: 'not a url' })).error.code, 'bad_input');
  assert.equal((await W('/static', { render: 'maybe' })).error.code, 'bad_input');
  assert.equal((await W('/static', { max_chars: 5 })).error.code, 'bad_input');
  assert.equal((await W('/slow', { timeout_s: 0.3 })).error.code, 'timeout');
});

test('env flag off: loopback is refused before any connection', async () => {
  delete process.env.ATK_ALLOW_PRIVATE_NET;
  try {
    const r = await W('/static'); assert.equal(r.error.code, 'unsafe_input');
    const h = await call('web.md', { url: `http://localhost:${port}/static` }); assert.equal(h.error.code, 'unsafe_input'); // port check, and would resolve to loopback
    assert.equal((await call('web.md', { url: 'http://169.254.169.254/latest/meta-data/' })).error.code, 'unsafe_input');
    const lh = await call('web.md', { url: 'http://localhost/' }); // hostname resolved by the lookup guard (no network needed)
    assert.equal(lh.error.code, 'unsafe_input'); assert.match(lh.error.message, /blocked/);
  } finally { process.env.ATK_ALLOW_PRIVATE_NET = '1'; }
});

test('redirect hops are re-validated (first hop allowed, redirect target must be refused)', async () => {
  const first = (prev, hop) => hop === 0; // only the first hop (local test server) may be private
  for (const [p, why] of [['/to-meta', /169\.254/], ['/to-file', /scheme/], ['/to-cred', /credentials/], ['/to-v6', /IPv4-mapped loopback/], ['/to-local', /port|blocked/]]) {
    const r = await fetchSafe(`http://127.0.0.1:${port}${p}`, { allowPrivate: first });
    assert.equal(r.ok, false, p); assert.equal(r.error.code, 'unsafe_input', p); assert.match(r.error.message, why, p);
    assert.match(r.error.message, /redirect refused/);
  }
});

test('lookup guard: refuses if ANY resolved address is blocked; connects only to validated set', async () => {
  const mk = (addrs) => (h, o, cb) => cb(null, addrs);
  const run1 = (allow, addrs) => new Promise((res) => makeLookup(allow, mk(addrs))('x.test', { all: true }, (e, a) => res([e, a])));
  const pub = [{ address: '93.184.216.34', family: 4 }], priv = { address: '10.0.0.5', family: 4 };
  let [e, a] = await run1(false, pub); assert.equal(e, null); assert.deepEqual(a, pub);
  [e] = await run1(false, [...pub, priv]); assert.equal(e.code, 'ATK_BLOCKED');       // rebinding-style mixed answer
  [e] = await run1(false, [{ address: '::1', family: 6 }]); assert.equal(e.code, 'ATK_BLOCKED');
  [e, a] = await run1(true, [priv]); assert.equal(e, null);
  const single = await new Promise((res) => makeLookup(false, mk(pub))('x.test', {}, (e, addr, fam) => res([addr, fam])));
  assert.deepEqual(single, ['93.184.216.34', 4]);
});

test('checkUrl: schemes, credentials, ports', () => {
  for (const u of ['file:///etc/passwd', 'ftp://example.com/', 'gopher://x/', 'http://u:p@example.com/', 'http://user@example.com/', 'http://example.com:22/', 'http://example.com:6379/', 'http://127.0.0.1/', 'http://[::1]/', 'http://2130706433/', 'http://0x7f.1/', 'http://0177.0.0.1/', 'http://[::ffff:169.254.169.254]/', 'http://0.0.0.0/'])
    assert.ok(checkUrl(u, undefined, false).error, u);
  for (const u of ['http://example.com/', 'https://example.com:443/x', 'http://example.com:8080/', 'https://8.8.8.8/', 'https://[2606:4700:4700::1111]/'])
    assert.ok(checkUrl(u, undefined, false).url, u);
  assert.ok(checkUrl('http://127.0.0.1:1234/', undefined, true).url);
});

test('classifyIp table', () => {
  const blocked = ['0.0.0.0', '0.1.2.3', '10.0.0.1', '10.255.255.255', '100.64.0.1', '100.127.255.255', '127.0.0.1', '127.255.255.254', '169.254.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255',
    '192.0.0.1', '192.0.2.5', '192.168.0.1', '192.168.255.255', '198.18.0.1', '198.19.255.255', '198.51.100.1', '203.0.113.9', '224.0.0.1', '239.255.255.255', '240.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.1.2.3', '::ffff:a9fe:a9fe', '::ffff:192.168.1.1', '::ffff:0:0', '[::1]', '0:0:0:0:0:0:0:1', '0000:0000:0000:0000:0000:ffff:7f00:0001',
    '::127.0.0.1', '64:ff9b::7f00:1', '64:ff9b::a00:1', '64:ff9b:1::1', '100::1', '2001::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001:db8::1', '2002:7f00:1::', '2002:a9fe:a9fe::1',
    'fc00::1', 'fd12:3456:789a::1', 'fdff:ffff::', 'fe80::1', 'fe80::1%eth0', 'febf::1', 'fec0::1', 'ff02::1', 'ff00::', 'not-an-ip', '1.2.3', '256.1.1.1', '1.2.3.4.5', ':::', '1::2::3', '12345::1', 'g::1'];
  for (const ip of blocked) assert.ok(classifyIp(ip), `should block ${ip}`);
  const pub = ['1.1.1.1', '8.8.8.8', '93.184.216.34', '100.63.255.255', '100.128.0.1', '126.255.255.255', '128.0.0.1', '169.253.255.255', '169.255.0.1', '172.15.255.255', '172.32.0.1', '192.0.1.1', '192.167.255.255',
    '192.169.0.1', '198.17.255.255', '198.20.0.1', '223.255.255.255', '2606:4700:4700::1111', '2001:4860:4860::8888', '2a00:1450:4001:81b::200e', '::ffff:8.8.8.8', '::ffff:808:808', '64:ff9b::808:808', '2002:808:808::1', '2001:200::1', 'fbff::1', '2400:cb00::1'];
  for (const ip of pub) assert.equal(classifyIp(ip), null, `should allow ${ip}`);
});

test('tier 3 trafilatura wiring (CANNED: fake python3 on PATH, real trafilatura not installed here)', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'fakepy-'));
  const oldPath = process.env.PATH;
  try {
    writeFileSync(path.join(dir, 'python3'), '#!/bin/sh\ncase "$*" in *"-c import trafilatura"*) exit 0;; esac\ncat >/dev/null\nprintf "# From trafilatura\\n\\nbody text"\n');
    chmodSync(path.join(dir, 'python3'), 0o755);
    process.env.PATH = dir + path.delimiter + oldPath;
    const r = await W('/static');
    assert.equal(r.data.engine, 'trafilatura'); assert.equal(r.data.markdown, '# From trafilatura\n\nbody text');
    const n = await W('/static', { render: 'never' }); assert.equal(n.data.engine, 'builtin-html2md');
  } finally { process.env.PATH = oldPath; rmSync(dir, { recursive: true, force: true }); }
  // no python3 / no trafilatura: silent builtin, engine reported
  process.env.PATH = '/nonexistent';
  try { assert.equal((await W('/static')).data.engine, 'builtin-html2md'); } finally { process.env.PATH = oldPath; }
});
