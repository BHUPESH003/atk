# MCP server and agent-toolkit landscape: overlap and gaps (as of 2026-12-05)

Note: ~14 tool calls, web search/fetch only. Per-category star counts, issue-level complaints, and Hacker News/Reddit threads were NOT systematically collected (see Gaps). Many sources are third-party blogs; treated as directional.

## Which categories are saturated (avoid) vs thin (opportunity)?

### Takeaway
Supply is enormous and mostly a long tail of low-quality, single-version, single-function servers. Head positions are held by vendor-backed dev/browser/docs servers (Playwright, GitHub, Figma, Context7, Chrome DevTools). Generic "wrap an API" and basic file/fetch/git/time/memory are saturated. Evidence on thin categories (PDF/document quality, deterministic utilities with real traction) is suggestive but not proven by hard data.

### Cited Findings
- Official reference repo modelcontextprotocol/servers: ~92.6k stars, 12.0k forks, 29 open issues (fetched Dec 2026). Only 7 active reference servers: Everything, Fetch, Filesystem, Git, Memory, Sequential Thinking, Time. 13 archived (AWS KB, Brave Search, EverArt, GitHub, GitLab, Google Drive, Google Maps, PostgreSQL, Puppeteer, Redis, Sentry, Slack, SQLite). Licence Apache-2.0 for new contributions, MIT for existing. README sends users to the MCP Registry. — [GitHub](https://github.com/modelcontextprotocol/servers)
- Recurring head of popularity lists in 2026: Playwright, GitHub, Figma, Context7, Chrome DevTools MCP. One composite ranking (Sept 2026) put Chrome DevTools MCP first (52.6k stars), Playwright second (37.6k), Context7 third (62.4k); awesome-mcp-servers list ~86.9k stars (May 2026). Sources stress stars are not usage and rankings disagree. — [search roundup incl. dev.to ranking, mcp.directory, zplatform](https://dev.to/nishilbhave/mcp-servers-in-2026-complete-model-context-protocol-guide-52le)
- Context7 (Upstash, live library docs) reported #1 on MCP.Directory and ThoughtWorks Radar "Trial" in Nov 2025; solves a concrete problem (stale training data / hallucinated APIs). — [ChatForest review](https://chatforest.com/reviews/context7-mcp-server/)
- Official registry composition (snapshot 2026-09-10): 30,375 unique servers; 67.2% `io.github.*`; 16,356 of ~18,200 publishers have exactly one server; one publisher has 1,505 mostly single-function micro-tools; 276 entries share identical descriptions; 62% of servers have exactly one version; 40.8% latest version is 1.0.0/0.1.0/0.0.1; ~36% not updated in 3+ months; "the registry adds; it does not prune". Local packages: npm 8,673, PyPI 3,684, mcpb 1,158, OCI 899. 54.8% remote-only. 22.9% link no source repo. — [dev.to "MCP registry by the numbers"](https://dev.to/amareswer/the-mcp-registry-by-the-numbers-38nc)
- Official registry 2026-11-01: 53,075 records; 70 with official publisher evidence; 53,004 unverified affiliation; liveness not tested. — [API Tracker](https://apitracker.io/mcp-statistics/2026-11-01) (counts conflict with the Sept figure above; different counting of versions/records)
- Directory sizes (31 Oct 2026): Glama 113,204 open-source servers + 40,151 remote connectors; PulseMCP 21,614 (submissions paused as of 31 Oct); Smithery ~27,365 and its proxy/connection service shut down 31 Oct 2026, now a plain directory run by Arcade.dev. — [Apideck directories roundup via search](https://www.apideck.com/blog/mcp-server-directories)
- Category: "deterministic utility toolbox" already has several small entrants: DevUtils MCP (36 tools: hash, encoding, UUID, JWT, formatters, CIDR; MIT; GitHub paladini/devutils-mcp-server, 5 stars, 1 fork, 21 commits, 1 open issue) — [GitHub](https://github.com/paladini/devutils-mcp-server), [post](https://dev.to/paladini/stop-letting-ai-agents-guess-hashes-uuids-and-jwts-47l9); Calc MCP (21 tools: math, datetime, hash, regex, cron, luhn, semver, diff, color, convert; MIT; coo-quack/calc-mcp, 10 stars, 2 forks, 442 commits, v1.8.0 per post, npm `@coo-quack/calc-mcp`) — [GitHub](https://github.com/coo-quack/calc-mcp), [post](https://dev.to/chataclaw/i-built-an-mcp-server-to-fix-21-things-llms-are-bad-at-4c9l); Polymath MegaBlaster (16 tools: math, dates, units, subnet, UUID; offline); Monolith; CAIT (37 tools, 9 modules incl. file I/O, Python REPL, doc conversion); `getmcptools`, `mcptoolkit`, `agent-utilities` on PyPI. — [search results](https://pypi.org/project/getmcptools/); [CAIT](https://github.com/jacobbruce/cait)
- Documents/PDF: Microsoft MarkItDown is the dominant converter (aggregators show ~80K-195K stars, figures conflict, likely stale in older ones); its default PDF path is pdfminer.six: no layout analysis, no OCR, no table recognition per one review (Docling preserved tables in same test). Third-party MCP wrappers are tiny (trsdn/markitdown-mcp: 46 stars on Lobehub). — [yage.ai survey Apr 2026](https://yage.ai/share/markitdown-survey-en-20260412.html), [Lobehub](https://lobehub.com/it/mcp/trsdn-markitdown-mcp)
- Security: scan of 67,057 servers from six registries (arXiv, Oct 2025) found many vulnerable to attacks (e.g. 304 to redirection hijacking); 2026 malicious-server detector flagged only 2 of 1,672 marketplace servers; scanners judged insufficient. Clients mostly accept server-provided tool descriptions unvalidated. — [arXiv 2510.16558](https://arxiv.org/html/2510.16558v1), [arXiv 2604.01905](https://arxiv.org/pdf/2604.01905), [arXiv 2603.22489](https://arxiv.org/pdf/2603.22489)

### Inferences
- Saturated (avoid): generic filesystem/fetch/git/time/memory/sequential-thinking (reference servers), GitHub/DB/Slack/SaaS API wrappers (vendors now ship official ones), browser automation (Playwright, Chrome DevTools), docs lookup (Context7), thin one-function micro-tools (registry is flooded).
- Likely thin: high-quality document handling (PDF tables/OCR/layout, Office formats) with a good MCP/CLI front end; trustworthy, audited, offline deterministic tools. Existing toolbox projects have 5-10 stars, so the "toolbox" slot is occupied by tiny projects, not by a strong incumbent. That is opportunity for quality/trust/distribution, not for novelty.
- Security/provenance (verified, sandboxed, no-network) is a differentiator because scanners are weak and 99%+ of registry entries are unverified.

### Gaps
- No per-category star/last-commit/licence table for files, media, web scraping, data/SQL, devtools; no issue-tracker complaint mining (GitHub issue pages not fetched; WebFetch showed no commit dates).
- awesome-mcp-servers, Smithery and PulseMCP category counts not obtained. A dev.to "65 ranked by maintenance" article returned 404.
- Media (ffmpeg/image) and time/units categories not surveyed specifically.

## Are there existing "deterministic utility toolbox" projects, and why do they succeed or stall?

### Takeaway
Yes, several (DevUtils, Calc MCP, Polymath, Monolith, CAIT), all tiny: 5-10 stars, zero comments on launch posts. None found with notable traction. Stall pattern is consistent with discovery failure rather than technical failure.

### Cited Findings
- See repo figures above (DevUtils 5 stars; Calc MCP 10 stars, 442 commits so actively worked). Launch posts show "Top comments (0)". — [DevUtils post](https://dev.to/paladini/stop-letting-ai-agents-guess-hashes-uuids-and-jwts-47l9), [Calc MCP post](https://dev.to/chataclaw/i-built-an-mcp-server-to-fix-21-things-llms-are-bad-at-4c9l)
- Tool-schema context cost is a real objection: MCP loads all tool definitions up front; measurements vary (e.g. 37% more input tokens with 5 tools in one test; 17x per call in another; lazy tool search cut 46 tools to <600 tokens). A 5-8 tool server has minimal overhead; big catalogs (a 36-tool toolbox) are the problem case. — [MindStudio](https://www.mindstudio.ai/blog/mcp-vs-cli-ai-agents-token-costs-when-to-use), [OpenRouter](https://openrouter.ai/blog/insights/mcp-vs-cli-vs-skills), [Checkly](https://www.checklyhq.com/blog/mcp-vs-cli-token-efficiency/), [dev.to 17x](https://dev.to/tim_zhang11/i-measured-mcp-vs-cli-for-agent-tool-use-mcp-used-17x-more-tokens-per-call-3egc)
- Models can already do much of this via code execution (Anthropic code-execution result cited by Firecrawl: 150k to 2k tokens). — [Firecrawl](https://firecrawl.dev/blog/mcp-vs-cli)

### Inferences
- Toolbox projects stall because (a) a frontier model plus a shell/Python tool already computes hashes/UUIDs/dates, so marginal value is small unless the tool does something the shell cannot (reliable PDF/Office/media handling, structured output); (b) 20-36 tools cost context; (c) no distribution beyond npm + a dev.to post.
- A CLI-first design with optional MCP/skill wrapper fits the token-cost trend.

### Gaps
- No download counts (npm/PyPI) for these toolboxes; no Show HN/Reddit reaction data located.

## What adoption channels actually work for a new MCP/CLI tool in 2026, and why do many die?

### Takeaway
Free listing in the official registry and a public repo with the right topic are table stakes but do not produce adoption on their own. Distribution that matters: vendor/ecosystem backing, Claude plugin directory (opened to paid-plan developers 25 Sep 2026), npx zero-install, and solving a named pain. Most servers die from low discovery plus no maintenance.

### Cited Findings
- Registry: names are reverse-DNS tied to GitHub account or verified domain; publishing is free; registry launched as preview Sept 2025. — [MCP blog](https://blog.modelcontextprotocol.io/posts/2025-09-08-mcp-registry-preview/)
- Claude directory submission portal (claude.ai/directory/manage): plugin bundle or MCP connector; plugins read from public GitHub repos; MCPB desktop extension listings deprecated, so local servers must ship in a plugin; open to paid-plan users; portal launched ~25 Sept 2026 (two days after Claude Marketplace announcement 23 Sept); submissions scanned; listings show install counts (a GitHub MCP listing at 319,381 installs). — [Claude docs](https://claude.com/docs/directory/publish), [Mixed](https://mixed-news.com/en/?p=34638), [Unite.ai](https://www.unite.ai/anthropic-opens-directory-submission-portal-for-claude-plugins/)
- Directory churn: Smithery hosting shut down 31 Oct 2026; PulseMCP paused submissions. Channels are unstable. — [Apideck](https://www.apideck.com/blog/mcp-server-directories)
- Builders' accounts: shipping was easy, getting a stranger to find it was the work; visibility came from public repo with `mcp-server` topic plus official registry listing; long tail of personal/internal servers; internal usage far exceeds public. — [LeadDev](https://leaddev.com/ai/lessons-learned-launching-mcp-server), [DZone](https://dzone.com/articles/mcp-servers-are-everywhere-but-most-are-collecting) (DZone fetch returned 403; claim comes from search snippet only)
- Concrete small-project data point: one MCP server with ~2,300 npm downloads in ~6 months, tied to a paid product; the author did not say what drove downloads. — [dev.to](https://dev.to/brianmello/building-an-mcp-server-in-production-lessons-from-2300-npm-downloads-4n38)
- Vendor-backed servers (Microsoft Playwright, GitHub, Figma, Sentry) are the default installs; official integrations create a two-tier market. — [dev.to ecosystem digest](https://dev.to/curatedmcp/mcp-ecosystem-week-17-official-integrations-dominate-as-ecosystem-reaches-64-verified-servers-2hh) (secondary)
- Install ergonomics: small toolboxes use `npx -y pkg` config snippets for Claude Desktop/Cursor/VS Code — [Calc MCP post](https://dev.to/chataclaw/i-built-an-mcp-server-to-fix-21-things-llms-are-bad-at-4c9l)

### Inferences
- Adoption is driven by (1) a named, recurring pain the model cannot fix alone, (2) a trusted publisher/brand, (3) listing in the Claude directory and the official registry (cheap, do both), (4) near-zero install friction (npx/uvx single command), (5) ongoing releases. Projects die as "another side project" when they have one version, no owner story, and no distribution beyond a blog post; 62% of registry servers never ship a second version.
- Third-party directories are volatile; do not depend on any single one.

### Gaps
- No Cursor directory/marketplace data found. No HN/Reddit launch-thread analysis (search found none for Show HN). No hard evidence on conversion from registry listing to installs. Gartner MCP Registry note (30 Jun 2026) only abstract visible.
