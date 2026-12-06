// SSRF guard: IP classifier + a dns lookup override that validates every resolved address at connect time.
import dns from 'node:dns';

const v4int = (s) => {
  const p = s.split('.');
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || +x > 255)) return null;
  return (((+p[0] * 256 + +p[1]) * 256 + +p[2]) * 256 + +p[3]);
};
const V4 = [
  ['0.0.0.0', 8, 'unspecified/this-network'], ['10.0.0.0', 8, 'private 10/8'], ['100.64.0.0', 10, 'CGNAT 100.64/10'],
  ['127.0.0.0', 8, 'loopback'], ['169.254.0.0', 16, 'link-local/cloud metadata'], ['172.16.0.0', 12, 'private 172.16/12'],
  ['192.0.0.0', 24, 'IETF reserved'], ['192.0.2.0', 24, 'documentation'], ['192.88.99.0', 24, '6to4 relay'],
  ['192.168.0.0', 16, 'private 192.168/16'], ['198.18.0.0', 15, 'benchmarking'], ['198.51.100.0', 24, 'documentation'],
  ['203.0.113.0', 24, 'documentation'], ['224.0.0.0', 4, 'multicast'], ['240.0.0.0', 4, 'reserved/broadcast'],
].map(([b, bits, why]) => [v4int(b), bits, why]);
const class4 = (n) => { for (const [b, bits, why] of V4) if (n >>> (32 - bits) === b >>> (32 - bits)) return why; return null; };

export function parseV6(s) {
  s = s.split('%')[0];
  if (s.includes('.')) {
    const i = s.lastIndexOf(':'), v = v4int(s.slice(i + 1));
    if (v === null) return null;
    s = s.slice(0, i + 1) + (v >>> 16).toString(16) + ':' + (v & 0xffff).toString(16);
  }
  const d = s.split('::');
  if (d.length > 2) return null;
  const part = (x) => (x === '' ? [] : x.split(':'));
  const a = part(d[0]), b = d.length === 2 ? part(d[1]) : [];
  if (d.length === 1 ? a.length !== 8 : a.length + b.length > 7) return null;
  const all = [...a, ...(d.length === 2 ? Array(8 - a.length - b.length).fill('0') : []), ...b];
  if (all.some((x) => !/^[0-9a-f]{1,4}$/i.test(x))) return null;
  return all.map((x) => parseInt(x, 16));
}
const emb4 = (hi, lo) => class4(hi * 65536 + lo);
function class6(g) {
  const z = (from, to) => g.slice(from, to).every((x) => x === 0);
  if (z(0, 8)) return 'unspecified ::';
  if (z(0, 7) && g[7] === 1) return 'loopback ::1';
  if (z(0, 5) && g[5] === 0xffff) { const r = emb4(g[6], g[7]); return r ? `IPv4-mapped ${r}` : null; }
  if (z(0, 6)) return 'IPv4-compatible ::/96';
  if (g[0] === 0x64 && g[1] === 0xff9b && z(2, 6)) { const r = emb4(g[6], g[7]); return r ? `NAT64 ${r}` : null; }
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return 'NAT64 local-use';
  if (g[0] === 0x100 && z(1, 4)) return 'discard 100::/64';
  if (g[0] === 0x2001 && g[1] < 0x200) return 'IETF reserved 2001::/23 (incl. Teredo)';
  if (g[0] === 0x2001 && g[1] === 0xdb8) return 'documentation 2001:db8::/32';
  if (g[0] === 0x3fff && g[1] < 0x1000) return 'documentation 3fff::/20';
  if (g[0] === 0x2002) { const r = emb4(g[1], g[2]); return r ? `6to4 ${r}` : null; }
  if ((g[0] & 0xfe00) === 0xfc00) return 'unique-local fc00::/7';
  if ((g[0] & 0xffc0) === 0xfe80) return 'link-local fe80::/10';
  if ((g[0] & 0xffc0) === 0xfec0) return 'site-local fec0::/10';
  if (g[0] >> 8 === 0xff) return 'multicast ff00::/8';
  return null;
}
// Returns null if the address is public, else a reason string. Unparseable input is blocked.
export function classifyIp(ip) {
  ip = String(ip).trim().replace(/^\[|\]$/g, '');
  if (ip.includes(':')) { const g = parseV6(ip); return g ? class6(g) : 'unparseable IPv6'; }
  const n = v4int(ip);
  return n === null ? 'unparseable address' : class4(n);
}

// lookup() for http(s).request: resolve all addresses, refuse if ANY is blocked, connect to exactly the validated set.
// The socket connects to the addresses returned here, so there is no second resolution a rebinding server could change.
export function makeLookup(allowPrivate, resolver = dns.lookup) {
  return (host, opts, cb) => {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    resolver(host, { all: true, family: opts.family, hints: opts.hints }, (err, addrs) => {
      if (err) return cb(err);
      if (!allowPrivate) for (const a of addrs) {
        const why = classifyIp(a.address);
        if (why) { const e = new Error(`blocked: ${host} resolves to ${a.address} (${why})`); e.code = 'ATK_BLOCKED'; return cb(e); }
      }
      if (opts.all) return cb(null, addrs);
      cb(null, addrs[0].address, addrs[0].family);
    });
  };
}

const SAFE_PORTS = new Set(['', '80', '443', '8080', '8443']);
// Returns {url} or {error: string}. allowPrivate lifts address AND port restrictions (tests only, via env).
export function checkUrl(u, base, allowPrivate) {
  let url;
  try { url = new URL(u, base); } catch { return { error: `not a valid URL: ${String(u).slice(0, 200)}`, code: 'bad_input' }; }
  if (url.href.length > 8192) return { error: 'URL longer than 8192 chars' };
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: `scheme ${url.protocol} not allowed (http/https only)` };
  if (url.username || url.password) return { error: 'URLs with credentials are not allowed' };
  if (!url.hostname) return { error: 'URL has no host', code: 'bad_input' };
  if (!allowPrivate && !SAFE_PORTS.has(url.port)) return { error: `port ${url.port} not allowed (80, 443, 8080, 8443 only)` };
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!allowPrivate && (host.includes(':') || /^[\d.]+$/.test(host))) { // IP literal: no DNS lookup will happen, classify now
    const why = classifyIp(host);
    if (why) return { error: `blocked address ${host} (${why})` };
  }
  return { url };
}
