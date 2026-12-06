# Data files, exact text ops, time/unit/arithmetic: where LLM agents fail

Method note: ~10 searches/fetches only. Search-tool summaries were used for several papers (flagged). Tool license/CLI facts marked "(background knowledge, not fetched this session)" are NOT sourced and should be verified before publication.

## Q1. Which of these do agents get wrong most / solve with one-off scripts?

### Takeaway
Character-level counting, exact arithmetic on long operands, hashing, and civil-time (DST/offset) math are all documented weak spots for model-only reasoning; large/messy spreadsheets also drop accuracy sharply. Agents with code execution already fix most of these by writing throwaway Python/bash, so the gap is mostly reliability and ergonomics, not capability.

### Cited Findings
- CharBench: average accuracy about 50.3% over models on character counting/position tasks; positional tasks 43.6% and 32.4%; accuracy falls with the length of the token holding the character — [CharBench, arXiv 2508.02591](https://arxiv.org/pdf/2508.02591v2) (via search summary; abstract fetch cited 43.6% average and 32.3% min, minor mismatch between summaries)
- Letter-counting paper: models recognize letters but fail at counting; errors correlate with letter/token count — [arXiv 2412.18626](https://arxiv.org/abs/2412.18626v1)
- Role of tokenization is disputed in the literature (significant vs insignificant) — [arXiv 2412.18626 / search summary](https://arxiv.org/html/2412.18626v1)
- ChatGPT fixed "strawberry" but still miscounted "cranberry" — [TechRadar](https://www.techradar.com/au/ai-platforms-assistants/chatgpt-just-announced-it-can-finally-pass-the-simple-how-many-rs-in-strawberry-test-but-users-are-still-tripping-it-up-by-switching-to-cranberry) (suggests narrow patches)
- Number Cookbook (ICLR 2025): 41 numeric tasks; performance drops sharply for multiplication, modulo, digit-based operations; models answered without tools — [arXiv 2411.03766](https://arxiv.org/pdf/2411.03766v3)
- Multiplication: models often get first digit right but not last digit — [Gambardella et al., arXiv 2406.02356](https://arxiv.org/abs/2406.02356)
- Multimodal multiplication benchmark: accuracy falls sharply as digit complexity grows, near zero past C>100 — [ACL Findings 2026](https://aclanthology.org/2026.findings-acl.2025/) (search summary only)
- Civil-time: CivilTime-Bench (DST skips/repeats, non-hour offsets, date line, ISO weeks; 10,500 eval examples; 7 LLMs). Fine-tuned models reach 74.6-86.6% EM on synthetic set but only 36.6-45.2% on human-written HumanTime-500; no separate DST breakdown on abstract page — [arXiv 2611.29972](https://arxiv.org/abs/2611.29972)
- Test of Time: timezone arithmetic accuracy 74% (Claude-3-Sonnet), 88% (GPT-4), 90% (Gemini 1.5 Pro); duration questions much worse — [arXiv 2406.09170](https://arxiv.org/pdf/2406.09170) (search summary; older models)
- Time Puzzles: best model 55.3% without tools vs ~80% estimated human — [arXiv 2601.07148](https://arxiv.org/html/2601.07148v3)
- Cross-calendar SPAN benchmark: average 34.5%, none above 80% — [arXiv 2511.09993](https://arxiv.org/abs/2511.09993v1)
- MultiTempBench: accuracy collapses for rarer date formats/low-resource languages where tokenization fragments dates — [arXiv 2603.19017](https://arxiv.org/pdf/2603.19017)
- Spreadsheets: SpreadsheetBench real-world manipulation, Copilot in Excel ~20%, GPT-4o ~17% — [arXiv 2406.14991](https://arxiv.org/pdf/2406.14991)
- Financial spreadsheets: best model 82.4%; hardest file 48.6% mean vs 86.2% easiest; merged cells, multi-row headers, footnotes hurt — [arXiv 2603.07316](https://arxiv.org/pdf/2603.07316)
- SheetBench: vanilla GPT-4.1 passed 34/69 vs agent (SheetBrain) 55/69 — [arXiv 2510.19247](https://arxiv.org/pdf/2510.19247v1)
- Radar: 5,353 tasks; brittle to inconsistent/imperfect tables, size and artifacts matter — [arXiv 2506.08249](https://arxiv.org/html/2506.08249v2)
- Large files in Claude Code: read errors like "28375 tokens exceeds maximum allowed tokens (25000)", workaround offset/limit or grep — [claude-code issue 4002 mirror](https://claudeissues.com/issue/4002-error-file-content-28375-tokens-exceeds-maximum-allowed-tokens-25000-please-use); related [issue 14876](https://claudeissues.com/issue/14876-bug-file-content-exceeds-maximum-token-limit-with-large-files)
- Hashing/Base64: no authoritative benchmark found; practitioner claim that a hash has one correct output so a model only guesses; Base64 often right but errors compound in chained decode — [dev.to](https://dev.to/ryo_suwito/ai-can-guess-base64-encoding-and-that-changes-everything-15bc), [devtools blog](https://devtoolsonline-ky7.pages.dev/blog/why-ai-agents-need-real-tools) (vendor/blog quality, weak)

### Inferences
- Ranking of likely failure frequency without tools: (1) char/word counting and position edits, (2) long-number arithmetic, (3) hashing and exact byte-level encodings, (4) DST/offset/duration math, (5) analytics over large or messy tabular files. Items 1-3 are near-certain failures; 4-5 are partial.
- Most benchmarks tested models without tools or are older-model; with code execution, failure shifts from computation to wrong specification (e.g. wrong timezone assumption, header misparse). No 2026 numbers found for tool-using agents on counting/hash/DST.

### Gaps
- No DST-specific accuracy numbers (CivilTime-Bench full tables not read).
- No measured rate of how often agents choose to write a script vs answer directly.
- No benchmark for regex execution, Unicode normalization, line/column edits, yaml/toml/xml conversion fidelity found.

## Q2. Tool call vs shell command the agent already has (honest assessment)

### Takeaway
Agents with bash already cover nearly all of this (wc, sha256sum, base64, jq, duckdb, python, date). A dedicated tool wins only where (a) shell is unavailable/sandboxed, (b) output must be bounded and structured, (c) correct tool selection/flag use is error-prone (timezones, file profiling), or (d) permission prompts make ad hoc scripts costly.

### Cited Findings
- Reference MCP `time` server exposes get_current_time and convert_time with IANA zones, via uvx/pip/docker; PyPI release 2026.1.26 — [PyPI mcp-server-time](https://pypi.org/project/mcp-server-time/)
- DuckDB MCP servers exist: read-only SQL over CSV/Parquet/JSON/Excel with preview/schema/profile tools; one server disables the Excel extension so .xlsx unsupported; mcp-tabular truncates results to 200 rows by default; Pipetable claims 2GB file limit; profiling very large files can hit time limits — [Glama duck-mcp](https://glama.ai/mcp/servers/lab1702/duck-mcp), [Pipetable](https://mcpservers.org/servers/melihbirim/pipetable), [MotherDuck blog](https://motherduck.com/blog/faster-data-pipelines-with-mcp-duckdb-ai/)
- Crypto/encoding MCP packages exist (e.g. mcp-crypto-tools, karmolab-mcp) — [socket.dev](https://socket.dev/npm/package/@rog0x/mcp-crypto-tools)
- A TU Delft thesis on crypto CTFs: tool availability alone insufficient without strong prompting to use it — [TU Delft repository](https://repository.tudelft.nl/file/File_c4b823da-0d14-4e6b-938c-2c60801dd671?preview=1) (search summary only)

### Inferences
- Shell already suffices: counting (`wc -m/-w`, `python len`), hashing (`sha256sum`), base64, regex (`grep -P`, python re), diff, sed line edits, jq/yq conversions. A tool wrapping these adds little except JSON output and guaranteed use.
- Genuine tool-call value: (1) a bounded "profile this file" call (rows, schema, nulls, top values, samples) so the agent never pulls a 50MB CSV into context; (2) timezone/DST conversion with explicit ambiguity/gap reporting (agents commonly use naive `date` or datetime without zoneinfo); (3) grapheme/codepoint/UTF-8 byte/token counting reporting all units at once (agents confuse chars vs bytes vs graphemes vs tokens); (4) exact decimal/bigint arithmetic and unit conversion with a defined result schema; (5) environments without bash (chat apps, locked-down MCP-only clients).
- Overlap risk: time and duckdb MCP servers already exist; building another is low value unless it adds DST ambiguity reporting or Excel support.

### Gaps
- No evidence quantifying tool-call vs bash success rates.

## Q3. Per-task catalog: best OSS, license, thin JSON CLI, MCP overlap, effort

All license/install facts below are background knowledge, not fetched this session; verify.

| Task | Best OSS (license) | Thin CLI + JSON shape | Existing MCP overlap | Effort |
|---|---|---|---|---|
| Data profiling/query (CSV/TSV/JSON/Parquet/XLSX), big files | DuckDB (MIT), qsv (MIT/Unlicense), Miller (BSD-2), xsv (MIT/Unlicense, unmaintained), csvkit (MIT), sqlite (public domain) | `profile file --max-rows N` -> `{rows, columns:[{name,type,nulls,distinct,min,max,top}], sample}`; `query file "SQL" --limit 200` -> `{columns, rows, truncated, total}` | Several DuckDB MCP servers (high) | S |
| Excel specifics | DuckDB excel extension, openpyxl (MIT), calamine | sheet listing, merged-cell/header detection in JSON | Partial (some servers exclude xlsx) | M |
| Char/word/byte/grapheme/token counting | coreutils wc (GPL-3), Python unicodedata/`regex` (PSF/Apache), ICU (Unicode license), tiktoken (MIT) | `count --text/--file` -> `{bytes, codepoints, graphemes, words, lines, tokens:{model:n}}` | Few | S |
| Hashing/encoding (sha/md5, base64, hex, url) | coreutils, OpenSSL (Apache-2), Python hashlib | `hash --algo sha256 --file` -> `{algo, hex}` | Several small crypto MCPs | S |
| Unicode normalization / confusables | ICU, Python unicodedata | `normalize --form NFC` -> `{text, changed, codepoints}` | Rare | S |
| Regex execution | Python re/regex, PCRE2, RE2 | `regex --pattern --flags --text` -> `{matches:[{start,end,groups}]}` | Rare | S |
| Diff / line-col edits | GNU diffutils (GPL-3), git diff, patch | `diff a b --format json` -> hunks | Rare; editors built into agent harnesses | S |
| Format conversion (yaml/json/toml/xml) | jq (MIT), yq (MIT), dasel (MIT), xmltodict, tomli | `convert --from yaml --to json` -> `{ok, text, warnings}` (flag lossy: comments, anchors, attributes) | Few | S |
| Date/time/TZ/DST math | Python zoneinfo + dateutil (Apache/BSD), Temporal (Rust/JS, MIT/Apache), ICU, GNU date (GPL-3) | `time convert --at ... --from tz --to tz`, `time add --duration` -> `{result, offset, dst:{gap,ambiguous,resolution}}` | Reference `time` MCP server (basic only) | M |
| Units / numeric precision | pint (BSD-3), Python decimal/fractions (PSF), GNU units (GPL-3), bc | `calc "expr"` exact decimal; `convert 5 mi km` -> `{value, unit, exact}` | Several calculator MCPs | S |

### Inferences
- Ordering by value-per-effort for a bundled "exact ops" tool: bounded file profile/query (highest), time with DST ambiguity reporting, multi-unit text counting, then everything else (thin shell wrappers; agent bash already suffices).
- Single-binary distribution (DuckDB or Python stdlib) keeps it local and deterministic.

### Gaps
- Licenses, current versions and maintenance status not verified; xsv maintenance status especially.
- No data on how often agents mis-handle yaml/toml/xml round-trips, regex dialect differences, or Unicode normalization.
