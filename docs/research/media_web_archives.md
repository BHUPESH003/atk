# Agent failures and wasted effort on media, images, web content, archives

Method note: about 9 searches, no deep fetches. Evidence is mostly search-result summaries of third-party posts and issue trackers. Tool license and effort facts not tied to a link are from background knowledge and are marked (bk) under Inferences. Archives (7z/zip inspection) and PDF-from-page got little direct evidence.

## 1. Which tasks do agents most often get wrong or burn tokens on?

### Takeaway
Highest-signal pain: (a) images — oversized screenshots break whole Claude Code sessions and cost tokens; (b) JS-rendered web pages returning empty content from plain fetch; (c) ffmpeg flag order/verification; (d) browser-snapshot token bloat (largely mitigated in newer Playwright MCP). Archives: the real risk is safe extraction (tar CVE), not agent confusion.

### Cited Findings
- Image failure: Anthropic docs say requests with more than 20 images need every image at or under 2000 px per side; the hard limit is 8000x8000 — [Anthropic vision docs](https://platform.claude.com/docs/en/build-with-claude/vision)
- Many duplicate Claude Code issues titled "Image dimensions exceed max size for many-image requests" (#11287, #12011, #14412, #16241, #21900) — [claudeissues.com 21900](https://claudeissues.com/issue/21900-bug-anthropic-api-error-image-dimensions-exceed-max-size-for-many-image-requests)
- One report says an oversized image (>2000px) poisons later image handling in the session, with a misleading error and token waste — [claudeissues.com 66141](https://claudeissues.com/issue/66141-oversized-image-2000px-poisons-all-later-image-processing-in-a-session-misleadin). User-filed, not confirmed by Anthropic. A 2162x322 toolbar screenshot reportedly triggered it — [claudeissues.com 9375](https://claudeissues.com/issue/9375-bug-anthropic-api-error-image-dimension-exceeds-2000px-limit)
- Docs recommend pre-resizing or cropping images to control tokens and legibility — [Anthropic vision docs](https://platform.claude.com/docs/en/build-with-claude/vision)
- Web: WebFetch does a plain GET with no JS execution, so SPAs return a shell — [claudelab.net](https://claudelab.net/en/articles/claude-code/claude-code-webfetch-403-empty-page-fix), [ScrapingAnt](https://scrapingant.com/blog/claude-code-cant-scrape-javascript-sites). The API web fetch tool docs state JS-rendered sites are unsupported — [Anthropic web fetch docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool)
- 403/Cloudflare also yields empty fetches (not JS-related) — [claudelab.net](https://claudelab.net/en/articles/claude-code/claude-code-webfetch-403-empty-page-fix)
- Browser tokens: Playwright team figure ~114K tokens (MCP) vs ~27K (CLI) on one task — [Playwright CLI vs MCP, DEV](https://dev.to/aswani25/playwright-cli-vs-playwright-mcp-which-should-you-use-with-claude-code-1olh), [ITNEXT](https://itnext.io/why-does-playwright-mcp-use-so-many-tokens-da56b6dbd2db). Checkly found newer MCP and CLI-skill flows roughly equal after snapshots moved to disk — [Checkly](https://www.checklyhq.com/blog/mcp-vs-cli-token-efficiency/)
- ffmpeg: ELLMPEG paper builds retrieve-docs, generate, self-critique loops; reports 78% average command accuracy for augmented Qwen2.5 on its datasets (one paper, not independent) — [arXiv 2602.00028](https://arxiv.org/html/2602.00028v1)
- ffmpeg flag order (input options before -i, output options after; -ss placement) is a documented gotcha for LLM-written commands — [rendi ffmpeg skill](https://skillsmp.com/skills/rendi-api-ffmpeg-llm-skills-ffmpeg-command-skill-md)
- Agent debugging an A/V sync problem tried eleven fixes and wrote a confident summary while output was still broken — [DEV: why agents can't fix video sync](https://dev.to/wcamon/why-ai-agents-cant-fix-video-sync-issues-yet-a-surgeons-midnight-debugging-session-4j5k)
- HN commenters on an LLM-to-ffmpeg tool worried about hallucinated commands doing damage and suggested restricting to ffmpeg only — [Show HN: LLMpeg](https://hn.svelte.dev/item/42706637)
- Archives: CVE-2025-4517 lets Python tarfile `filter="data"`/`"tar"` extraction write outside the target dir; fixed in 3.9.23, 3.10.18, 3.11.13, 3.12.11, 3.13.4, 3.14.0b3+; 3.14 made "data" the default — [NVD](https://nvd.nist.gov/vuln/detail/CVE-2025-4517), [Red Hat](https://access.redhat.com/security/cve/CVE-2025-4517), [Snyk](https://security.snyk.io/vuln/SNYK-UNMANAGED-PYTHON-10360246)

### Inferences
- Ranking by agent pain: image sizing/session-poisoning, JS page fetch, ffmpeg correctness+verification, browser token bloat, then archives (low frequency, high severity).
- Common root causes are missing preflight checks and missing post-verification, which a JSON CLI can supply (probe, dimension check, dry-run, output validation).

### Gaps
- No quantitative frequency data on agent ffmpeg error rates in general-purpose agents.
- No direct evidence found of agents failing at 7z/zip inspection; zip-slip evidence is generic.
- No evidence gathered on EXIF, image diff, or visual regression agent failures.

## 2. Task-by-task: best OSS, thin CLI shape, MCP overlap, effort

### Takeaway
Best wrap candidates: `media probe/trim/frames/convert` (ffmpeg+ffprobe), `img info/fit/diff/exif`, `archive ls/extract-safe`. Web fetch and browser screenshots already have many MCP options; add value only via a single tiered fetch (static, then trafilatura, then headless fallback) with JSON.

### Cited Findings
- ffmpeg MCP servers exist but are small and mixed-maturity: mcp-ffmpeg (PyPI), PedroMarianoAlmeida/ffmpeg-mcp (npm, cut/convert/silence removal), ash_j1997/ffmpeg-mcp-server (MIT), video-dev/ffmpeg-mcp-comp (README says exploration only, not for production), video-creator/ffmpeg-mcp (last push May 2025) — [PyPI mcp-ffmpeg](https://pypi.org/project/mcp-ffmpeg/), [ffmpeg-mcp-comp](https://www.github.com/video-dev/ffmpeg-mcp-comp), [Socket](https://socket.dev/npm/package/@ash_j1997/ffmpeg-mcp-server)
- Local transcription MCPs: whisper-transcribe-mcp (faster-whisper local, optional OpenAI), Chain-P whisper-mcp (faster-whisper + ffmpeg, srt, burn captions), video-transcriber-mcp (Rust, whisper.cpp), Tapiocapioca whisper-mcp-server (MIT) — [PyPI](https://pypi.org/project/whisper-transcribe-mcp), [Chain-P](https://images.glama.ai/mcp/servers/Chain-P/whisper-mcp), [docs.rs](https://docs.rs/crate/video-transcriber-mcp/latest), [Tapiocapioca](https://github.com/Tapiocapioca/whisper-mcp-server)
- Image/metadata MCPs: exiftool-mcp (joshmsimpson, MIT, needs exiftool installed), exif-mcp (stass, exifr, offline), image-tools-mcp-server (ImageMagick), image-process-mcp-server and mcp-image-optimizer (sharp), ImageSorcery (OpenCV/Pillow/Tesseract, 17 tools), AeyeOps mcp-imagemagick (only 2 tools, RAW to WebP) — [dev.to roundup](https://dev.to/grove_chatforest/photography-mcp-servers-lightroom-photoshop-gimp-stock-photos-image-optimization-camera-13ih), [stass/exif-mcp](https://raw.githubusercontent.com/stass/exif-mcp/HEAD/README.md), [mcpservers.org](https://mcpservers.org/servers/AeyeOps/mcp-imagemagick)
- Web-to-markdown MCPs: web-to-markdown-mcp (Cloudflare markdown, then trafilatura, then patchright Chromium fallback, clean context so no logins); fetcher-mcp (Playwright + Readability); markfetch (Readability, no JS, returns extraction_failed on JS pages); agentfetch (SPA detect, trafilatura/newspaper3k/readability-lxml chain) — [PyPI](https://pypi.org/project/web-to-markdown-mcp), [fetcher-mcp](https://unpkg.com/fetcher-mcp@0.3.9/README.md), [markfetch](https://raw.githubusercontent.com/vasylenko/markfetch/HEAD/README.md), [agentfetch](https://glama.ai/mcp/servers/SID1ART/agentfetch)
- Playwright MCP and Playwright CLI are both official; the CLI keeps state on disk and avoids big tool schemas — [Playwright CLI](https://playwright.dev/agent-cli/introduction), [Playwright MCP](https://playwright.dev/mcp/introduction)

### Inferences (licenses/effort from background knowledge, (bk); verify before publishing)
| Task | Best OSS (license, bk) | Thin CLI JSON shape | MCP overlap | Effort |
|---|---|---|---|---|
| Probe/metadata A/V | ffprobe (LGPL/GPL build-dependent) | `media probe f` returns duration, streams, codecs, fps, tags | ffmpeg MCPs cover it | S |
| Trim/convert/extract frames | ffmpeg | `media trim f --start --end --copy`, `frames f --every 5s --max 20 --width 768`; returns output paths, size, verified duration | ffmpeg MCPs, immature | M (safe arg whitelist, verify output with ffprobe, put -ss correctly) |
| Transcribe | faster-whisper (MIT) or whisper.cpp (MIT) | `media transcribe f --model small --format json` returns segments, timestamps, language; chunk long audio | several local MCPs | M (model download, GPU/CPU image size) |
| Image info/EXIF | exiftool (Perl Artistic/GPL), Pillow (HPND) | `img info f` returns w,h,format,exif subset, token estimate | exiftool-mcp, exif-mcp | S |
| Resize/convert/fit-for-LLM | libvips (LGPL-2.1+), sharp (Apache-2.0), ImageMagick (Apache-style) | `img fit f --max-side 1568` returns new path, dims | sharp/IM MCPs | S |
| Image diff/visual regression | ImageMagick compare, pixelmatch (ISC), odiff | `img diff a b` returns diff ratio, bbox of changed region, diff image path | few/none | S-M |
| Page to markdown | trafilatura (Apache-2.0), Readability (Apache-2.0), pandoc (GPL-2.0+) | `web md URL --render auto` returns title, markdown, method used, bytes, truncated flag | many MCPs (fetch MCP, fetcher-mcp, etc.) | M |
| Screenshot/PDF/links | Playwright (Apache-2.0) | `web shot URL --full --max-side 1600`, `web pdf URL`, `web links URL --same-origin` | Playwright MCP covers screenshot/PDF flags; links via evaluate | S-M |
| Archive inspect/extract | 7-Zip (LGPL + unRAR), libarchive bsdtar (BSD), Python zipfile/tarfile | `archive ls f` returns entries, sizes, ratio; `archive extract f --to dir` refuses `..`/absolute/symlink escapes, caps size/count (zip-bomb) | little found | S-M |

- Where MCP is good enough: Playwright MCP/CLI for interactive browsing and screenshots; existing fetch/fetcher MCPs for page-to-markdown; local whisper MCPs for transcription. Weak/missing: image fit-for-LLM guard, image diff, safe archive extraction, verified ffmpeg ops.
- Docker wrapping is cheap for ffmpeg, vips, exiftool, 7z, trafilatura (no GPU, no network, read-only mount). Costlier: Playwright (browser image, network egress policy) and whisper (models, GPU).
- Safe extraction should not rely on Python tarfile filters on unpatched versions; use patched runtime or 7z/bsdtar in a no-network container with output dir quotas.

### Gaps
- Licenses and effort estimates above not verified against upstream pages in this pass.
- No issue-tracker mining of the individual MCP repos (maintenance, open bugs).
- No data on PDF-from-page, 7z-specific agent failures, or visual-regression tooling adoption by agents.
