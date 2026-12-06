# Security/privacy tooling for agents, and other agent-failure categories

Method note: 7 web searches only (search snippets, not full-page fetches). Items marked [KNOWLEDGE] are licence/install facts from my training knowledge, not verified this session; verify against each repo's LICENSE before building. Many sources are vendor/blog posts; flagged where so.

## What do developers complain agents do badly, and which security/privacy tools should run automatically?

### Takeaway
Secret leakage via agent config/approval files and .env reads is the best-evidenced security failure; a deterministic pre-LLM secret/PII scrubber (gitleaks-style + Presidio-style) plus a sandboxed "untrusted file" reader is the clearest gap. Token waste from unbounded tool output and whole-file rewrites is the best-evidenced non-security failure.

### Cited Findings
- Apiiro examined 104,185 public `.claude/settings.local.json` files; 1,122 held real secrets, mostly from "don't ask again" approved commands — [Cybernews/Dark Reading coverage](https://darkreading.com/cyber-risk/ai-coding-agents-leak-secrets-github); [Sysdig](https://www.sysdig.com/blog/how-dont-ask-again-in-claude-code-leaks-secrets-on-github-the-click-that-keeps-on-giving) (figures via search summary; secondary).
- Knostic reports Claude Code auto-reads .env files and committed a Gemini key from a test file to a branch — [Knostic](https://www.knostic.ai/blog/claude-cursor-env-file-secret-leakage) (vendor blog).
- Single-blog claim that deny rules for .env may not always hold (unverified) — [eve.gd](https://eve.gd/2026/04/19/claude-code-can-consume-transmit-and-compromise-your-env-files-even-if-you-tell-it-not-to/)
- Claude Code lead reportedly acknowledged the tool historically doesn't scrub secrets — [bdtechtalks](https://bdtechtalks.com/2026/04/27/claude-code-api-token-leak/) (secondary).
- Untrusted repos: CVE-2026-21852 (pre-2.0.65, settings file redirected API traffic before trust prompt, key leak) — [Tenable](https://www.tenable.com/cve/CVE-2026-21852); CVE-2025-59536 trust-dialog code injection (<1.0.111) — [Tenable](https://www.tenable.com/cve/CVE-2025-59536), [Check Point](https://blog.checkpoint.com/research/check-point-researchers-expose-critical-claude-code-flaws/). CVSS scores differ between sources.
- Indirect prompt injection via a "clean" repo README (0DIN PoC, June 2026) — [OECD.AI incident](https://oecd.ai/en/incidents/2026-06-27-014b); Claude Code GitHub Action injection via issue — [TNW](https://thenextweb.com/news/claude-code-github-action-prompt-injection-flaw).
- Unbounded tool output: "ingests all output from tool calls without intelligent truncation" — [issue 12054](https://claudeissues.com/issue/12054-bug-claude-code-ingests-massive-tool-outputs-without-truncation-causing-context); multi-MB Bash stdout stored in session JSONL, resume breaks — [issue 18682 area](https://claudeissues.com/issue/18682-bug-subagent-search-on-claude-causes-multi-gb-log-bloat-and-resume-crash); MCP results over ~25K tokens persisted to file with 2KB preview, not configurable — [issue 45770](https://claudeissues.com/issue/45770-tool-result-size-cap-25k-tokens-blocks-round-tripping-large-mcp-tool-payloads).
- Whole-file rewrites: "incredibly token-intensive", can strip comments/introduce silent bugs — [DEV: AST-aware refactoring](https://dev.to/emma_johnson_5b2ebd8633a7/beyond-text-rewrites-the-shift-to-ast-aware-code-refactoring-for-ai-agents-2agh); 5-strategy benchmark: rewrite-whole-file cost explodes on large files — [DEV benchmark](https://dev.to/ceaksan/i-benchmarked-5-file-editing-strategies-for-ai-coding-agents-heres-what-actually-works-1855).
- Re-reading: agent "reads the same 600 lines 400 times" — [Sonar](https://www.sonarsource.com/blog/stop-the-context-tax/) (vendor).
- Informal ast-grep test: ~2950 tokens without vs ~2550 with, skill load itself ~1800 tokens — [DEV via search](https://dev.to/emma_johnson_5b2ebd8633a7/beyond-text-rewrites-the-shift-to-ast-aware-code-refactoring-for-ai-agents-2agh); small n, treat as anecdote.

### Inferences
- Biggest low-effort win: a `scrub` command run on any file/log/stdout before it enters context (and on files before commit), because leaks happen through agent-written files and tool output, not just reads.
- Existing hooks (PreToolUse/PostToolUse) can invoke the CLI automatically; no MCP needed (MCP tool definitions cost context, e.g. tree-ast-grep ~10.9K tokens per its author).
- Anything touching untrusted files must not execute them and should run in bwrap/container with no network.

### Gaps
- No primary-source Reddit/HN/Cursor/Cline/Codex issue evidence gathered (search budget); Apiiro/Knostic primary reports not fetched.
- No measured PII-in-LLM-context incident rates.

## Tool catalogue (tool, licence, JSON sketch, MCP overlap, effort, risk)

### Takeaway
Wrap mature MIT/Apache tools with thin JSON CLIs; avoid AGPL TruffleHog as a bundled dependency.

### Cited Findings
- Gitleaks MIT, 150+ patterns, fast pre-commit; TruffleHog AGPL-3.0, 800+ detectors, live verification (network calls); Betterleaks MIT launched early 2026 — [AppSecSanta](https://appsecsanta.com/gitleaks-vs-trufflehog), [particula](https://particula.tech/blog/gitleaks-vs-trufflehog-vs-betterleaks) (review sites; verify licences).
- Presidio MIT, analyzer + anonymizer, moved to data-privacy-stack org — [Presidio guide](https://blog.elest.io/self-host-presidio-redact-pii-before-it-ever-reaches-your-llm/), [AWS builder](https://builder.aws.com/content/3KRVrxhWdgefAOkPJtcTPaJBTh4/dont-send-that-to-the-llm-a-practical-guide-to-pii-masking) (secondary).
- ast-grep MCP servers exist: official experimental ast-grep/ast-grep-mcp (find_code), tree-ast-grep (ast_search/ast_replace dry-run/ast_run_rule), thrawn01, Rust port — [mcpservers.org](https://mcpservers.org/servers/ast-grep/ast-grep-mcp), [tree-grep-mcp](https://github.com/justar96/tree-grep-mcp).
- Kiro ships AST-based edits natively — [Kiro](https://kiro.dev/blog/surgical-precision-with-ast/).

Catalogue (licences [KNOWLEDGE] unless cited above):
| Category | Tool (licence) | JSON CLI sketch | MCP overlap | Effort | Risk |
|---|---|---|---|---|---|
| Secret scan (text/dir/stdin) | gitleaks (MIT; cited), betterleaks (MIT; cited), detect-secrets (Apache-2.0) | `scrub scan <path|-> --json` -> `{findings:[{rule,file,line,redacted}]}`; `scrub redact` outputs masked text | Few; some gitleaks MCPs exist (not verified) | S | Reads only; low. No live verification (avoid network) |
| PII redaction text/logs | Presidio (MIT; cited) + spaCy models; regex-only fallback | `scrub pii --entities EMAIL,PHONE --mode mask|hash` -> text + `{map}` reversible optional | Some Presidio MCP/proxies | M (model download, false pos/neg) | Low |
| PII in PDFs/images | OCR (tesseract, Apache-2.0) + Presidio image redactor; PyMuPDF (AGPL, avoid) / pypdf (BSD) | `scrub pdf in.pdf out.pdf --json` list of redacted boxes | Rare | L | Parsing untrusted PDFs: sandbox |
| Dependency vuln | osv-scanner (Apache-2.0), trivy (Apache-2.0), grype | `deps audit --json` | Several | S | Network for DB; offline DB possible |
| Licence check | scancode-toolkit (Apache-2.0), pip-licenses/license-checker (MIT), syft SBOM | `deps licenses --deny GPL-3.0 --json` | Few | S-M | Low |
| SAST/policy | semgrep CE (LGPL-2.1; community rules have separate restrictive licence, verify), bandit (Apache) | `sast --json` | semgrep MCP exists | S | Low |
| Untrusted file handling | bubblewrap/firejail/container, `file`, size/zip-bomb limits, strip active content | `safe-open <file> --max-bytes N` -> text/metadata only, no exec, no net | None known | M | The tool itself is the sandbox; main attack surface |
| Prompt-injection screen | regex/heuristic for instruction-like text in fetched/untrusted docs (no mature deterministic OSS found) | `inject-scan --json` | Few | M, weak signal | Heuristics are bypassable |
| Code search/refactor | ripgrep (MIT/Unlicense), ast-grep (MIT) | `ast-grep run -p ... --json=stream` already JSON | Many ast-grep MCPs | S (skill doc rather than new tool) | Low |
| Log parsing | jq (MIT), lnav (BSD-2), `logsum` custom: dedupe/collapse repeated lines, tail+errors | `logsum file --top-errors 20 --json` | Few | S | Low |
| Large-file navigation | ripgrep -n, `sed -n`, tree-sitter outline (universal-ctags GPL-2; tree-sitter MIT) | `outline file --json` symbols+line ranges | Several code-index MCPs | M | Low |
| API spec / schema validation | spectral (Apache-2.0), openapi-spec-validator (Apache), ajv-cli (MIT), check-jsonschema (Apache) | `validate --schema s --json` | Few | S | Low |
| Diagram rendering | mermaid-cli (MIT; needs headless Chromium), graphviz (EPL), d2 (MPL-2.0) | `render in.mmd out.png --json` incl. parse errors | A few mermaid MCPs | S | Chromium: sandbox, no network |
| Diff / git history | difftastic (MIT), `git log -L/--stat/shortlog`, git-sizer | `gitsum --since ... --json` | git MCPs exist | S | Low |
| Format conversion | pandoc (GPL-2), yq (MIT), xsv/qsv, jq | built-in | Many | S | pandoc on untrusted input: sandbox |

### Inferences
- Do NOT build: ripgrep/grep/glob/read/edit wrappers, plain diffing, plain git queries (built-in Bash + Read suffice); ast-grep/jq already emit JSON, so ship usage guidance not a wrapper; mermaid/schema validation only if agents demonstrably loop on errors (not evidenced here).
- Build candidates ranked by evidence x effort: (1) scrub (secrets+PII, stdin/file, JSON), (2) output-capping/log summariser (`logsum`), (3) safe-open sandbox reader, (4) deps+licence audit, (5) PDF/image PII redaction (hardest).
- Avoid bundling TruffleHog (AGPL, network verification) and PyMuPDF (AGPL).

### Gaps
- Licences of semgrep rules, Betterleaks, mermaid-cli not verified from primary repos.
- MCP directory popularity/missing categories not systematically surveyed (only ast-grep checked).
- No evidence found for diagram, API-spec, or schema-validation failures by agents.
