# Community evidence: what AI coding/desktop agents do badly, and what utility tools developers want

Method note: HN (Algolia API), GitHub issue search API and two web searches. Reddit threads could NOT be opened (search returned only blog/DEV/secondhand mentions) -> Reddit evidence is snippet-only/secondhand. Counts below are from GitHub reactions/comments and HN points at fetch time (Dec 2026). Complaint counts are issue hits from title-keyword searches, not a systematic census.

## What are the 10 most frequently repeated complaints/wishes a deterministic local tool could fix?

### Takeaway
The recurring, fixable themes are: (1) document/PDF/Office reading and token blowup, (2) .env/secret exposure and missing redaction, (3) tool-schema/tool-output token bloat, (4) pasted Office content arriving as images, (5) large/duplicated binary payloads, (6) PDF text extraction failures, (7) docx editing, (8) image handling, (9) repeated throwaway scripts, (10) browser/UI verification at lower context cost. Secrets and Office/PDF have the strongest GitHub reaction counts; HN rewards token-saving CLI/skill alternatives.

### Cited Findings
1. Secrets in agent environment / secrets management
   - "Claude loads my projects .env into its bash environment": 64 comments, 54 reactions, opened 2025-03-08, closed completed 2026-04-17; reporter's Laravel tests hit the dev DB — [anthropics/claude-code#401](https://github.com/anthropics/claude-code/issues/401)
   - "Secure secrets injection for Claude Code on the web": 12 comments, 219 reactions, 2026-03-10 — [#32733](https://github.com/anthropics/claude-code/issues/32733)
   - "Built-in secrets management with optional third-party integrations": 52 reactions, 2026-03-01 — [#29910](https://github.com/anthropics/claude-code/issues/29910)
   - 1Password op:// references in settings env: 26 reactions, 2026-02-06 — [#23642](https://github.com/anthropics/claude-code/issues/23642)
   - Codex: local pre-submit DLP/redaction request (2026-06-01) — [openai/codex#25585](https://github.com/openai/codex/issues/25585); nested MCP secrets stored unredacted in transcripts (2026-07-30) — [#36079](https://github.com/openai/codex/issues/36079); PostToolUse cannot redact output (2026-07-03) — [#31015](https://github.com/openai/codex/issues/31015); "Codex leaked production secrets" (2026-08-24, user report, unverified) — [#40378](https://github.com/openai/codex/issues/40378)
2. PDF handling: WebFetch passes raw PDF bytes to summarizer with no extraction or "unreadable" signal (2026-08-28) — [#90416](https://github.com/anthropics/claude-code/issues/90416); Read tool misreports unencrypted PDFs as password-protected when pages param set (2026-11-05) — [#107466](https://github.com/anthropics/claude-code/issues/107466); WebFetch silently keeps fetched PDFs on disk, 216 MB in 4 weeks (2026-10-22) — [#104178](https://github.com/anthropics/claude-code/issues/104178)
3. Large payloads: sessions of 20-48 MB, mostly duplicated base64 images/PDFs, open blank on resume (2026-10-27) — [#105417](https://github.com/anthropics/claude-code/issues/105417). Subagent used full untruncated bash output causing large token fees (2026-01-06) — [#16423](https://github.com/anthropics/claude-code/issues/16423)
4. Office files: ".docx editing with track changes" 28 comments, 31 reactions (2025-10-16) — [#9631](https://github.com/anthropics/claude-code/issues/9631); ".docx support request" (2025-06-17) — [#2213](https://github.com/anthropics/claude-code/issues/2213); docx/pptx/xlsx skills fail on Windows, soffice socket error (2026-09-15) — [#94619](https://github.com/anthropics/claude-code/issues/94619)
5. Pasted Word/Excel arrives as image instead of text: 9 reactions (2026-04-07) — [#44604](https://github.com/anthropics/claude-code/issues/44604); VS Code variant (2026-06-27) — [#71793](https://github.com/anthropics/claude-code/issues/71793)
6. Cline asks for more file types (PDF, Excel, PowerPoint) (2025-05-06) — [cline#3323](https://github.com/cline/cline/issues/3323)
7. Image problems in Cline: base64 images returned only as metadata (2025-04-24) — [#3101](https://github.com/cline/cline/issues/3101); "too many images and documents" API failure (2025-02-18) — [#1844](https://github.com/cline/cline/issues/1844); vision support request (2026-02-16) — [#9340](https://github.com/cline/cline/issues/9340)
8. Tool-schema token overhead: mcp2cli Show HN "96-99% fewer tokens than native MCP", 146 points/100 comments (2026-03-09) — [HN 47305149](https://news.ycombinator.com/item?id=47305149); also Callmux, Ctx (low traction: 2 and 8 points) — [HN 47866891](https://news.ycombinator.com/item?id=47866891), [HN 48559559](https://news.ycombinator.com/item?id=48559559)
9. Throwaway scripts / token cost (secondhand, search snippets only): write-up on an agent writing a small script per search/edit; PDF table extraction via X/Y coordinates burning tokens — [claudeissues.com/issue/43067](https://claudeissues.com/issue/43067-bug) (not opened); a DEV post measured ~97k tokens inline for a 2MB PDF vs ~8k via conversion/retrieval, vendor-promoted so treat with caution — [dev.to](https://dev.to/mkturner74/i-gave-my-ai-agent-a-2mb-pdf-heres-what-happened-to-my-token-count-4dd1) (snippet-only); CLAUDE.md tip to use CLI PDF extractor because Read loads PDFs as images (snippet-only, source not identified)
10. UI verification with less context: Playwright Skill for Claude Code, 189 points/45 comments (2025-10-20) — [HN 45642911](https://news.ycombinator.com/item?id=45642911); ProofShot "eyes to verify UI", 161 points/106 comments (2026-03-24) — [HN 47499672](https://news.ycombinator.com/item?id=47499672)

### Inferences
- A local deterministic layer would cover: secret redaction/denylisting of .env and transcripts, PDF/Office to text/CSV conversion with truncation and size summaries, image resize/dedupe, output truncation. Secrets has the highest reaction counts found (219).
- Doc-type Show HNs I found (Hyper Elements 4 pts; macos-vision-mcp 1 pt; Tycoslide 1 pt) got little traction, so demand in issues does not translate to HN upvotes on its own.

### Gaps
- No Reddit thread (r/ClaudeAI, r/cursor, r/LocalLLaMA, r/ChatGPTCoding) opened; no counts. Cursor, Aider and Gemini CLI issues not searched. "I wish there was an MCP" phrasing was not found verbatim in any opened source. No systematic frequency counts.

## What did successful launches do differently from ignored ones?

### Takeaway
High-scoring launches (Browser MCP 616, Ghidra MCP 298, Anna's Archive 256, Playwright Skill 189, mcp2cli 146) solve one vivid, concrete, demoable problem or give a measurable token win vs a named incumbent. Ignored ones are generic ("saves tokens", "context engine", registries, coordination layers) with 1-2 points.

### Cited Findings
- High: Browser MCP 616 pts/217 comments (2025-04-07) — [HN 43613194](https://news.ycombinator.com/item?id=43613194); Ghidra MCP "110 tools" 298/68 (2026-02-04) — [HN 46882389](https://news.ycombinator.com/item?id=46882389); Anna's Archive MCP 256/79 — [HN 44514753](https://news.ycombinator.com/item?id=44514753); WhatsApp MCP 229/138 — [HN 43532967](https://news.ycombinator.com/item?id=43532967); Playwright Skill 189/45 — [HN 45642911](https://news.ycombinator.com/item?id=45642911); Webctl "CLI instead of MCP" 134/38 (2026-01-14) — [HN 46616481](https://news.ycombinator.com/item?id=46616481); MCP-Shield 134/39 — [HN 43689178](https://news.ycombinator.com/item?id=43689178)
- Playwright Skill post framed itself against the incumbent ("Less context than playwright-MCP") and kept scripts reusable in CI — [HN 45642911](https://news.ycombinator.com/item?id=45642911)
- Low (1-2 pts, 0-2 comments): "MCP server gives your agent a budget" 6 pts — [HN 47780622](https://news.ycombinator.com/item?id=47780622); Bot Browser "saves 90% of tokens" 1 pt — [HN 47181451](https://news.ycombinator.com/item?id=47181451); DevProjex "40% fewer tokens than Repomix" 1 pt — [HN 50721020](https://news.ycombinator.com/item?id=50721020); Vexp local-first context engine 1 pt — [HN 47123966](https://news.ycombinator.com/item?id=47123966); skills-sync CLI 1 pt — [HN 47252593](https://news.ycombinator.com/item?id=47252593)
- mcp2cli had a head-to-head claim and got engagement but commenters demanded accuracy evidence and asked "why the fifth similar project this week" — [HN 47305149](https://news.ycombinator.com/item?id=47305149)

### Inferences
- Pattern: named incumbent + measured delta + concrete scenario beat abstract token-savings claims. Star counts were not collected, only HN points. Post timing/authors/ranking luck were not analyzed, so causality is unproven.

### Gaps
- GitHub star counts, Reddit launch reactions and Product Hunt data not gathered.

## What criticism do people give utility-toolbox MCP servers (e.g. "just use the shell")?

### Takeaway
Main objections: MCP is redundant with CLIs, token savings unproven vs accuracy, tool-schema bloat, crowded field of near-duplicates, security of running generated code, and skills being less deterministic than MCP.

### Cited Findings
- In the mcp2cli thread: "just build a CLI" (rvz), MCP called a dead end (otabdeveloper4), irony of wrapping MCP into CLIs (Doublon), token savings must prove tool-call performance holds (stephantul), "fifth similar project this week" (jofzar), loading all schemas each turn called a bug (acchow), "per turn" framing misleading (ryanschaefer), prose looks AI-generated (liminal-dev) — [HN 47305149](https://news.ycombinator.com/item?id=47305149)
- Defenders: MCP suits non-technical chat users (rakamotog); MCP-as-Bash makes tools composable (philipp-gayret) — same thread
- Playwright Skill thread criticisms: skills less deterministic than MCPs, sends page/console content to Anthropic, generated Node code is an injection risk, agents loop on failures — [HN 45642911](https://news.ycombinator.com/item?id=45642911)
- Webctl and mcp2cli both launched as "CLI instead of MCP", and both scored >130 points, indicating the shell-first preference is itself a selling point — [HN 46616481](https://news.ycombinator.com/item?id=46616481)
- Secondhand: Claude doesn't always pick the right tool when several fit; tool search defers MCP definitions (snippet-only, [search result](https://dev.to/sahil_kat/cut-claude-code-token-usage-98-with-purpose-built-mcps-4h0c))

### Inferences
- A toolbox positioned as a single static CLI with deterministic, documented subcommands (not MCP-only) pre-empts "just use the shell"; the value must be what the shell lacks (format parsing, redaction, truncation) with benchmarks showing accuracy parity.

### Gaps
- No generic "toolbox of utilities MCP" launch with comments was specifically located; no Reddit criticism opened.
