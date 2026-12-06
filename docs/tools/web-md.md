# web.md

## Problem
Plain-GET fetchers return an empty shell for JS-rendered pages and get 403 from Cloudflare-style protection
(`docs/research/media_web_archives.md`; REPORT.md item 9, evidence A/B). The category is crowded (fetcher-mcp,
web-to-markdown-mcp, markfetch), so this tool differs on three points only: tiered fetch with honest diagnostics,
bounded output, and SSRF safety by default.

## Engine and licence
Built-in: node `http`/`https`/`dns`/`zlib` plus a dependency-free HTML to Markdown extractor (`src/lib/web-html.mjs`).
Optional tier 3: `trafilatura` (Apache-2.0, `docs/research/licence_verification.md`), run as a python3 subprocess,
declared optional in `meta.needs`; `engine` in the result says which one ran. **No headless-browser tier exists.**

## Usage
`atk call web.md --url https://example.com/post --links true --max_chars 4000`
Result data: `title`, `byline`, `markdown`, `chars`, `engine` (`builtin-html2md` | `trafilatura` | `raw`), `extraction`
(`main` | `article` | `densest-block` | `body`), optional `links` (max 50) and `recommend`, and
`diagnostics`: `status`, `final_url`, `redirects`, `bytes`, `content_type`, `looks_js_rendered`, `blocked_suspected`,
`blocked_signals`, `script_bytes`. Inputs: `url`, `render` (auto|never|always), `max_chars` (20000), `links`, `timeout_s` (20).
Real output for a canned local fixture page (from the test server, not an external site):
```
{"title":"Test & Page","byline":"Ada Lovelace","engine":"builtin-html2md","markdown":"# Static Title\n\nFirst paragraph with **bold** ...",
 "diagnostics":{"status":200,"redirects":0,"looks_js_rendered":false,"blocked_suspected":false}}
```
For a JS shell the result is still `ok` with a warning and `recommend: "use a browser tool"`. HTTP 4xx/5xx are returned
as `ok` with the error body plus a warning, and `blocked_suspected` when status is 403/429/503 or challenge markers
('Just a moment', `cf-chl`, captcha widgets) appear on a short page. This tool never tries to bypass bot protection.

## Limits and safety
- Fetch: GET only, `User-Agent: atk-web/0.1`, no cookies, no `Accept-Encoding` beyond identity (gzip/deflate/br are still
  decoded if a server sends them, with the 5 MB cap applied to decompressed bytes). Max 5 redirects, followed manually;
  max body 5 MB (`too_large`); content types html, xhtml, plain, json, xml only (`unsupported` with the type); overall deadline `timeout_s`.
- SSRF (always on): http/https only; URLs with credentials rejected; ports limited to 80, 443, 8080, 8443 (my choice:
  blocks pivots to ssh/redis/db ports, costs reaching legitimate pages on odd ports). The hostname is resolved with `dns.lookup`
  (all A/AAAA) inside the connection's own `lookup` hook and the request is refused if **any** address is blocked; the socket
  connects to the validated set, so there is no second resolution for a rebinding server to change. IP-literal URLs
  are classified before connecting (the URL parser already normalises `2130706433`, `0x7f.1`, `0177.0.0.1`). Every redirect
  hop repeats all checks. Blocked: 0/8, 10/8, 100.64/10, 127/8, 169.254/16 (cloud metadata), 172.16/12, 192.0.0/24,
  192.0.2/24, 192.88.99/24, 192.168/16, 198.18/15, documentation ranges, 224/4, 240/4; IPv6 `::`, `::1`, IPv4-mapped,
  IPv4-compatible, NAT64 (embedded v4 checked), 6to4 (embedded v4 checked), Teredo/IETF 2001::/23, 2001:db8::/32,
  fc00::/7, fe80::/10, fec0::/10, ff00::/8, 100::/64. Unparseable addresses are blocked.
- `ATK_ALLOW_PRIVATE_NET=1` (process env, not an input) lifts the address and port checks; only for tests.
- Residual risk: HTTPS certificate checks use the original hostname (default), HTTP proxies are not used. A public
  hostname that returns both public and private records is refused outright, not filtered. Pages can still be hostile
  content (prompt injection in the returned text); the output is data. Not protected: a public server that legitimately
  serves different content per client; IPv6 transition ranges not listed above.
- Extractor is a tolerant heuristic, not an HTML5-compliant parser. Images are dropped. Layout tables nested in tables are
  flattened as text. Output is cut at `max_chars` on a paragraph boundary (`truncated: true`; retry with larger `max_chars`).

## Verified vs unverified
Ran against a real local `node:http` server (not an external site): static page, JS shell, 403 challenge page, 404, JSON,
image refusal, 7 MB body, 8 MB gzip bomb, redirect chain and loop, timeout, UA and cookie headers, redirect-to-blocked
(169.254.169.254, `file:`, credentials, `[::ffff:7f00:1]`, `localhost`) with the env flag off for hops after the first;
`localhost` hostname resolution via real `dns.lookup` is refused. The IP classifier has an exhaustive canned table (about 120
addresses). The rebinding guard is tested with a fake resolver returning mixed public/private answers. **Not verified:**
any real external site, real Cloudflare behaviour, real JS-rendered sites, HTTPS (no TLS test server), IPv6 connectivity.
Tier 3 trafilatura was tested only with a **canned fake `python3`** on PATH (wiring); real trafilatura is not installed
here, and its `output_format='markdown'` call is unverified against the real library.

## Measured
Not measured against real pages (no external network in the test environment, by rule). No baseline comparison was run.
