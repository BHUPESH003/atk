// Safe static GET: manual redirects with re-validation per hop, byte cap, content-type gate, deadline.
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { fail } from './run.mjs';
import { checkUrl, makeLookup } from './web-ssrf.mjs';

export const TYPE_OK = /^(text\/html|application\/xhtml\+xml|text\/plain|application\/json|text\/xml|application\/xml|[\w.+-]+\/[\w.+-]+\+(json|xml))$/i;
export const typeKind = (ct) => { const t = (ct || '').split(';')[0].trim().toLowerCase(); return /html/.test(t) ? 'html' : /json/.test(t) ? 'json' : /xml/.test(t) ? 'xml' : 'text'; };
const REDIRECT = new Set([301, 302, 303, 307, 308]);

function once(url, { allowPrivate, maxBytes, deadline, resolver }) {
  return new Promise((resolve) => {
    const mod = url.protocol === 'https:' ? https : http;
    let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const left = deadline - Date.now();
    if (left <= 0) return resolve(fail('timeout', 'deadline exceeded'));
    const req = mod.request(url, {
      method: 'GET', agent: false, lookup: makeLookup(allowPrivate, resolver),
      headers: { 'User-Agent': 'atk-web/0.1', Accept: 'text/html,application/xhtml+xml,text/plain,application/json,application/xml;q=0.9,*/*;q=0.1', 'Accept-Encoding': 'identity' },
    }, (res) => {
      const status = res.statusCode, headers = res.headers;
      if (REDIRECT.has(status) && headers.location) { res.resume(); return finish({ status, headers, redirect: headers.location }); }
      const ct = headers['content-type'] ?? '';
      if (ct && !TYPE_OK.test(ct.split(';')[0].trim())) { res.destroy(); return finish(fail('unsupported', `content type ${ct.split(';')[0].trim()} is not supported (html, xhtml, plain, json, xml only)`, { content_type: ct, status })); }
      if (+headers['content-length'] > maxBytes) { res.destroy(); return finish(fail('too_large', `content-length ${headers['content-length']} exceeds ${maxBytes} bytes`)); }
      let src = res;
      const enc = (headers['content-encoding'] || '').toLowerCase();
      if (enc) {
        const dec = enc === 'gzip' || enc === 'x-gzip' ? zlib.createGunzip() : enc === 'deflate' ? zlib.createInflate() : enc === 'br' ? zlib.createBrotliDecompress() : null;
        if (!dec) { res.destroy(); return finish(fail('unsupported', `content-encoding ${enc} not supported`)); }
        dec.on('error', (e) => finish(fail('tool_failed', `decompression failed: ${e.message}`)));
        src = res.pipe(dec); // cap applies to decompressed bytes, so a zip bomb stops at maxBytes
      }
      const chunks = []; let n = 0;
      src.on('data', (c) => {
        n += c.length;
        if (n > maxBytes) { res.destroy(); req.destroy(); finish(fail('too_large', `body exceeds ${maxBytes} bytes`)); return; }
        chunks.push(c);
      });
      src.on('end', () => finish({ status, headers, body: Buffer.concat(chunks) }));
      src.on('error', (e) => finish(fail('tool_failed', `read failed: ${e.message}`)));
      res.on('error', (e) => finish(fail('tool_failed', `read failed: ${e.message}`)));
    });
    const timer = setTimeout(() => { finish(fail('timeout', 'request timed out')); req.destroy(); }, left);
    req.on('error', (e) => finish(e.code === 'ATK_BLOCKED' ? fail('unsafe_input', e.message) : fail('tool_failed', `request failed: ${e.code ?? ''} ${e.message}`)));
    req.end();
  });
}

// allowPrivate: boolean or (url, hopIndex) => boolean. resolver: dns.lookup-compatible (tests).
export async function fetchSafe(urlStr, { timeoutMs = 20_000, maxBytes = 5 * 1024 * 1024, maxRedirects = 5, allowPrivate = false, resolver } = {}) {
  const allow = typeof allowPrivate === 'function' ? allowPrivate : () => allowPrivate;
  const deadline = Date.now() + timeoutMs;
  let base;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const ap = !!allow(base, hop);
    const c = checkUrl(urlStr, base, ap);
    if (c.error) return fail(c.code ?? 'unsafe_input', hop === 0 ? c.error : `redirect refused (hop ${hop}): ${c.error}`);
    const r = await once(c.url, { allowPrivate: ap, maxBytes, deadline, resolver });
    if (r.ok === false) return r;
    if (r.redirect) {
      if (hop === maxRedirects) return fail('tool_failed', `more than ${maxRedirects} redirects`);
      base = c.url; urlStr = r.redirect; continue;
    }
    return { ...r, finalUrl: c.url.href, redirects: hop };
  }
}
