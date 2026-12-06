# MCP design patterns for large tool catalogs (tool-count bloat, progressive discovery, CLI vs MCP, connector requirements)

## 1. At what tool count does selection degrade, and what is its measured cost?

### Takeaway
Anthropic's docs say selection degrades past roughly 30-50 tools, and a typical 5-server setup costs about 55K tokens in definitions. Independent evidence is thinner and confounded: RAG-MCP shows failures rising from about 30 to 100+ distractors, but no clean count-only curve exists. Degradation is driven by count and by semantic overlap between tools.

### Cited Findings
- Anthropic (stable docs): "Claude's ability to pick the right tool degrades once you exceed 30-50 available tools". A GitHub+Slack+Sentry+Grafana+Splunk setup consumes about 55K tokens before any work. Tool search typically cuts that by over 85%, loading 3-5 tools per request. — [Tool search tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool)
- Per-server definition costs: GitHub 35 tools about 26K tokens; Slack 11 tools about 21K; Sentry 5 about 3K; Grafana 5 about 3K; Splunk 2 about 2K; Jira alone about 17K. Anthropic saw definitions reach 134K tokens before optimization. — [Anthropic, Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- Tool search: about 8.7K total context versus about 77K traditional (an 85% reduction). Accuracy on Anthropic's MCP eval: Opus 4 49% to 74%, Opus 4.5 79.5% to 88.1%. These are vendor internal evals. — [Anthropic, Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- RAG-MCP (arXiv 2505.03275, May 2025 preprint): selection accuracy 43.13% with retrieval versus 13.62% when all tools are in the prompt. Prompt tokens fell from about 2134 to 1084. Stress test (qualitative, Figure 3): above 90% success under about 30 MCPs, intermittent failures at about 31-70 as description overlap grows, failures dominate beyond about 100. The paper gives no exact accuracy-versus-count numbers. — [arXiv 2505.03275](https://arxiv.org/html/2505.03275v1)
- LangChain ReAct benchmark (Feb 2025), via StackOne: going from 1 domain to 7+ domains dropped GPT-4o to about 2% and Llama-3.3-70B to 0% on the same task, while o1 held roughly steady. The variable was domain count, not raw tool count. — [StackOne, agent tool count ceiling](https://www.stackone.com/blog/agent-tool-count-ceiling/)
- AppSelectBench (arXiv 2511.19957, Nov 2025): application-level selection across 100 desktop apps reached only GPT-5 63.3% and GPT-4o-mini 60.3%. — [StackOne summary](https://www.stackone.com/blog/agent-tool-count-ceiling/)
- Provider cap: OpenAI reportedly limits function definitions to about 128 per request. This is secondhand (StackOne) and unverified against OpenAI docs. — [StackOne](https://www.stackone.com/blog/agent-tool-count-ceiling/)
- Playwright MCP (48 tools) cost about 5.9K tokens and GitHub MCP about 17.8K in the 2025 baseline. — [Checkly](https://www.checklyhq.com/blog/mcp-vs-cli-token-efficiency/)
- Search-based commentary notes degradation may come from near-duplicate tool descriptions rather than raw count. This is blog commentary, not a controlled study. — search result summary of [DEV/HackerNoon posts](https://hackernoon.com/ai-agents-pick-the-wrong-tool-more-often-as-you-add-tools-and-research-shows-why)

### Inferences
- A safe working threshold is about 30 always-loaded tools. Beyond about 50 expect measurable degradation on weaker models. Frontier models degrade later (AppSelectBench commentary), but the token cost applies regardless.
- Confusable siblings (for example `list_x` / `search_x` / `find_x`) hurt more than unrelated tools. Catalog design should minimize overlap, not only count.

### Gaps
- No peer-reviewed benchmark isolates tool count as the single variable with 2026 frontier models. Most cited numbers are vendor evals or blogs.
- Blog claims (e.g. "accuracy drops from 95% to 71% at 40 tools") were not verified, so I excluded them.

## 2. Patterns and recommended shape for a ~200+ tool catalog

### Takeaway
For 200+ tools, use search-first progressive discovery: a few always-loaded core tools plus deferred/searchable rest, or a "search + execute" pair. Anthropic supports up to 10,000 deferred tools per request. Static category toolsets (GitHub-style) are a good complement for human-configured scoping. Code-execution/Code Mode gives the largest token cuts but needs a sandbox.

### Cited Findings
- Tool search tool: `defer_loading: true` excludes tools from the prompt. The model searches (regex or BM25 variant) and gets 5 results by default (limit up to 10,000). Maximum 10,000 deferred tools. At least one tool must be non-deferred. Keep the 3-5 most-used tools loaded. It searches names, descriptions, argument names and argument descriptions. — [Tool search docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool)
- Anthropic recommends tool search for 10+ tools, over 10K tokens of definitions, or aggregating multiple MCP servers (200+ tools). Tips: consistent prefix namespacing (`github_`, `slack_`), keywords matching how users describe tasks, and a system-prompt line listing available categories. You can implement custom (embedding) search by returning `tool_reference` blocks. — [Tool search docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool)
- OpenAI Responses API MCP: `defer_loading` with tool search (model still sees server label/description), `allowed_tools` filter, and `mcp_list_tools` caching. The docs say dozens of tools raise cost and latency. — [OpenAI MCP guide](https://developers.openai.com/api/docs/guides/tools-connectors-mcp)
- Claude Code/harnesses now keep only tool names until a tool is called (deferred loading), which removed most of the 2025 MCP token penalty. — [Checkly](https://www.checklyhq.com/blog/mcp-vs-cli-token-efficiency/) (author works for a vendor of both CLI and MCP)
- Code execution with MCP (Anthropic, 4 Nov 2025): present servers as a filesystem of TypeScript files (`./servers/<server>/<tool>.ts`); the agent lists the directory and reads only needed files. An optional `search_tools` takes a detail-level parameter (name only / name+description / full schema). One example workflow fell from about 150,000 to 2,000 tokens (98.7%). That is one worked example, not a benchmark. Costs: sandboxing, resource limits, monitoring. Benefits: filtering in code (agent sees 5 rows, not 10,000), PII tokenization, saved skills. — [Anthropic](https://www.anthropic.com/engineering/code-execution-with-mcp)
- Programmatic tool calling (Anthropic): average tokens 43,588 to 27,297 (-37%) on complex research tasks. Knowledge retrieval 25.6% to 28.5%. — [Anthropic, Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- Cloudflare Code Mode MCP (20 Feb 2026): whole Cloudflare API (2,500+ endpoints) exposed through two tools, `search()` and `execute()`, at about 1,000 tokens. The native-tool equivalent would be about 1.17M tokens. `search` runs JS against the OpenAPI spec inside a sandbox. — [Cloudflare blog](https://blog.cloudflare.com/code-mode-mcp/), via [search summary](https://infoq.com/news/2026/04/cloudflare-code-mode-mcp-server)
- StackOne (vendor, unverified): search-based selection 91.6% first-try accuracy and 78% token savings. About 500 definitions is roughly 150K tokens versus about 900 for a search+execute pair (illustrative). Recommends grouping by task rather than by system, an allowlist below a few dozen actions, and a search surface above that. — [StackOne](https://www.stackone.com/blog/agent-tool-count-ceiling/)
- GitHub MCP server toolsets: `--toolsets` / `GITHUB_TOOLSETS` env var. 23 local toolsets (context, repos, issues, pull_requests, actions, code_security, projects, etc.), the remote adds a few more. Default set is context, repos, issues, pull_requests, users. `all` enables everything. `--tools` enables individual tools by exact name. `--read-only` drops write tools. Stated rationale: enabling only needed toolsets "can help the LLM with tool choice and reduce the context size". — [github/github-mcp-server](https://github.com/github/github-mcp-server). (Dynamic toolset discovery was not covered in the part of the page I read.)
- Tool design: consolidate around workflows (`schedule_event`, not list_users + list_events + create_event). Namespace by service/resource and test prefix vs suffix. Return high-signal fields (names over UUIDs). Add a `response_format` concise/detailed enum (about one-third the tokens in the Slack example). Paginate and truncate with hints (Claude Code caps responses at 25K tokens). Write actionable errors. Write descriptions like onboarding a new hire and use unambiguous param names. — [Anthropic, Writing tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents)
- Tool-use examples (`input_examples`, 1-5 per tool) raised complex-parameter accuracy from 72% to 90% in Anthropic's internal tests. — [Anthropic, Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- OpenAI Apps SDK guidance: prefer focused tools (`list_projects`, `get_project`, `update_project`) over one tool with many modes. Descriptions should say when to use the tool. Define input and output schemas. Keep names/schemas backward compatible. Put key server-instruction details in the first 512 characters. — [OpenAI Apps SDK MCP server docs](https://developers.openai.com/apps-sdk/build/mcp-server)
- MCP spec 2025-11-25 added guidance on tool names (SEP-986), icons, and a rule that input validation errors should be returned as tool execution errors so the model can self-correct (SEP-1303). — [MCP changelog 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/changelog)

### Inferences
- Recommended shape for ~200+ tools:
  1. A small always-loaded core: 3-5 most-used tools plus one `search_tools` (name / one-line description / category, with a detail-level parameter).
  2. Everything else behind search. Rely on client-side deferred loading where available (Claude API/Claude Code, OpenAI `defer_loading`), and expose a server-side `search_tools` + `call_tool` (or `describe_tool`) fallback for clients that load all tools eagerly.
  3. A shallow 2-level taxonomy (category prefix, then verb_noun) used for naming and search metadata, not as nested meta-tools. A 2-level category meta-tool tree adds an extra round trip and hides schemas. I found no benchmark comparing 2-level trees against search-first. The sources favor search or code-execution at this scale, and static toolsets at the dozens scale.
  4. Optional toolset/allowlist flags (GitHub style) so operators can pre-scope a deployment to under about 30 tools.
  5. If outputs are large or workflows chain many calls, add a code-execution or Code Mode path, accepting the sandbox cost.
- Namespaced prefixes (`domain_verb_noun`) serve both regex and BM25 search and human grouping.

### Gaps
- No head-to-head benchmark of "2-level meta-tool tree" versus "search-first" was found. The recommendation is inferred.
- Whether claude.ai (not the API or Claude Code) applies deferred tool loading to custom connectors was not confirmed from primary docs.
- Hacker News and Reddit discussions were not fetched. The research budget went to primary sources.

## 3. CLI versus MCP tradeoffs (including skills / AGENTS.md)

### Takeaway
There is no consistent winner. The best controlled comparison (Scale Labs, 113-140 tools) found CLI helps weaker models on retrieval-heavy tasks, makes no difference for frontier models, and costs more turns. The "CLI is far cheaper" claims mostly date from 2025, before deferred tool loading. A hybrid or feature-fit choice is the practical advice.

### Cited Findings
- Scale Labs: 50 long-horizon tasks, 8 servers with 113 and 140 tools, MCP vs CLI (generated from the same MCP schemas) vs both vs hybrid. Opus 4.6/4.8 and GPT-5.4/5.5. CLI used far more turns (Opus 4.8: 42.2 vs 16.0) and was 20-40% slower. Cost per solved task flipped by model/harness: Opus 4.8 MCP $18.9 vs CLI $25.1, GPT-5.5 MCP $25.2 vs CLI $12.8. Conclusion: CLI is not better by default, it mainly reduces tool-use errors for weaker models, and models given both mostly defaulted to MCP. — [Scale Labs](https://labs.scale.com/blog/mcp-vs-cli)
- Checkly (mid-2026, 1 task, 3 runs, vendor-affiliated author): Playwright MCP sessions ended at 48-50K tokens vs 45-48K for playwright-cli plus skill, a gap of about 5%. Deferred tool loading and resource links (snapshots written to disk) removed most of the old gap. Skill descriptions cost about 30-50 tokens each. — [Checkly](https://www.checklyhq.com/blog/mcp-vs-cli-token-efficiency/)
- Informal and vendor figures favoring CLI (single measurements, mostly 2025-26 blogs): `--help` pages of about 200-550 tokens. Scalekit reportedly measured CLI 10-32x cheaper, but that was relayed secondhand. Treat as low confidence. — [PubNub](https://www.pubnub.com/blog/mcp-vs-cli-context-window-cost-blocks-ai), search summary of DEV posts
- Anthropic's own Skills approach is a middle path: a SKILL.md and saved scripts form progressive disclosure on a filesystem, and the code-execution article proposes SKILL.md files on top of saved functions. — [Anthropic code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp)

### Inferences
- CLI discovery (`--help`, skills, AGENTS.md) is effectively the same progressive-disclosure idea as tool search. Its advantages are composability (pipes, jq, files) and no schema upfront. Its costs are extra turns and no remote/cloud-connector story.
- Cloud connectors (claude.ai, ChatGPT) cannot run a local CLI, so a catalog meant for those surfaces needs MCP. A CLI can be a thin second front-end over the same core for coding agents.

### Gaps
- Hacker News and Reddit sentiment not collected. The Scale Labs table's Opus 4.6 numbers were ambiguous in the fetched summary, so I did not quote them.

## 4. Operational: transports, auth, and what cloud connectors require

### Takeaway
Remote servers for claude.ai and ChatGPT must use Streamable HTTP over public HTTPS, with OAuth 2.x (Claude supports DCR; the spec now recommends CIMD) or a static header. stdio is for local clients only. Claude's tool results are capped at about 150K characters in claude.ai, and file transfer is a beta, directory-listing-gated extension.

### Cited Findings
- Spec versions: 2025-11-25 added Client ID Metadata Documents as a recommended registration mechanism (SEP-991), OIDC discovery support, incremental scope consent, experimental Tasks (SEP-1686), URL elicitation, and JSON Schema 2020-12 default. Streamable HTTP servers must return 403 for invalid Origin. — [MCP changelog 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/changelog)
- A newer MCP revision, 2026-07-28, is referenced by Claude's file-transfer docs (`server/discover`, `resultType` fields, `_meta` client capabilities). I did not read its changelog. — [Claude files docs](https://claude.com/docs/connectors/building/files)
- Claude connectors: remote servers over Streamable HTTP (legacy HTTP+SSE being deprecated). Auth is OAuth 2.0, a static header credential, or none. Claude follows the 2025-03-26, 2025-06-18 and 2025-11-25 authorization specs. DCR supported. Callback `https://claude.ai/api/mcp/auth_callback` plus a loopback redirect for Claude Code. Token refresh is required. Optional lazy auth. Tools, prompts and resources supported. Resource subscriptions and sampling are not supported. — [Claude connector building docs](https://www.claude.com/docs/connectors/building)
- Claude limits: tool result about 150,000 characters (claude.ai/Desktop) or 25,000 tokens (Claude Code, `MAX_MCP_OUTPUT_TOKENS`). Tool call timeout 240 seconds (claude.ai/Desktop). Long jobs should use MCP tasks. Tools need good names, descriptions and annotations to pass directory review. — [Claude connector building docs](https://www.claude.com/docs/connectors/building)
- Conflict: another search snippet cites a 300-second claude.ai timeout. The primary docs page above says 240 seconds, so use 240. — [search summary of claude.com docs](https://claude.com/docs/connectors/building.md)
- Claude file transfer (beta, experimental extension `io.modelcontextprotocol/files`): only for connectors added from the Connectors Directory with a matching URL, needs MCP 2026-07-28 over Streamable HTTP, and Anthropic-approved storage hosts (up to 50). Upload is a two-call flow: the first call returns `upload_required` with a signed target, then Anthropic's servers PUT the bytes, then a second call. Limits: 10 files per call, 60 s per call response, about 200 s total per upload in chat, responses under 1,000,000 bytes (file bytes excluded). Some orgs (HIPAA, ZDR, CMEK, IP allowlist) cannot use it. No fixed per-file size cap was stated, because you declare `maxSize` yourself. — [Claude files docs](https://claude.com/docs/connectors/building/files)
- Claude connections come from Anthropic's cloud, not the user's device, so a private server needs a public endpoint. Known user-reported OAuth/callback failures exist on `anthropics/claude-ai-mcp` (issues 410, 476, 506), which are unverified user reports. — [support.claude.com](https://support.claude.com/en/articles/11175166-custom-connectors), [GitHub issue 410](https://github.com/anthropics/claude-ai-mcp/issues/410)
- OpenAI API: remote MCP via Streamable HTTP or HTTP/SSE, OAuth token passed in `authorization` on every request (not stored), `require_approval` default asks before sending data, `allowed_tools`, private servers via Secure MCP Tunnel (`tunnel_id`). `connector_id` is deprecated for models released after 1 Sep 2026. — [OpenAI MCP guide](https://developers.openai.com/api/docs/guides/tools-connectors-mcp)
- ChatGPT Apps SDK: streamable HTTP endpoint (typically `/mcp`). Public submission needs a stable public HTTPS endpoint (tunnels and local endpoints do not qualify). OAuth 2.1 for user auth, enforced server-side per request. If using an IP allowlist, include the published ChatGPT connector ranges. Annotations `readOnlyHint` / `destructiveHint` / `openWorldHint`. Company knowledge expects standard `search` and `fetch` tools. Test locally with MCP Inspector. The docs state no file/payload size limits. — [OpenAI Apps SDK MCP server docs](https://developers.openai.com/apps-sdk/build/mcp-server)

### Inferences
- Ship stdio for local/dev/Claude Code and Streamable HTTP for connectors, with the same tool core. Put OAuth (DCR now, CIMD for forward compatibility) in front of the HTTP transport.
- Keep each tool result well under 25K tokens (about 100K characters is a conservative common limit) and return files as signed-URL links or resource links, not inline base64.
- Size `defer`/search design against ChatGPT's `search`/`fetch` convention if targeting company knowledge.

### Gaps
- ChatGPT custom-connector (developer mode) specifics, including payload/file size limits, plan availability, and whether it supports DCR or CIMD, were not found in primary docs fetched.
- Claude's directory review criteria page (character limits, required annotations) was not read.
- Whether claude.ai applies tool search to remote connectors with many tools is unconfirmed.
