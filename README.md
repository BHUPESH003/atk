# atk

[![npm](https://img.shields.io/npm/v/@10kdevs/atk)](https://www.npmjs.com/package/@10kdevs/atk) MIT

AI-first toolkit: reliable, bounded, structured-JSON tools for jobs AI agents demonstrably fail at (huge PDFs, scanned
documents, big spreadsheets, secrets in context, hostile archives, DST maths...). Each tool wraps proven open-source
software, caps its output, and returns `{ok, data, warnings, truncated}` or `{ok:false, error:{code,message}}`.
Use it as a CLI, or as an MCP server for your LLM client. Requires Node 22+. Early (0.1): see [what is verified](docs/BACKLOG.md).

## Quick start: give it to your LLM

Paste this into Claude Code, Codex, Cursor or any agent that can run shell commands:

```text
Install atk for me. Run `npx -y @10kdevs/atk init` and follow its output: register the MCP server for the client
you are running in, and append the guidance block to this project's CLAUDE.md (or AGENTS.md). Then run
`npx -y @10kdevs/atk doctor` and tell me which backends are missing and the install commands. From now on, use atk
tools for PDFs, big data files, secrets scrubbing, archives, images, video and timezone maths.
```

Or by hand:

```bash
claude mcp add --scope user atk -- npx -y @10kdevs/atk mcp      # Claude Code
codex mcp add atk -- npx -y @10kdevs/atk mcp                    # Codex
npx -y @10kdevs/atk init --write CLAUDE.md                      # routing rules in the model's context (or AGENTS.md)
npx -y @10kdevs/atk init --skill                                # Claude Code skill in ~/.claude/skills/atk (loads when a task matches)
```

Cursor, Claude Desktop and others (JSON config):

```json
{ "mcpServers": { "atk": { "command": "npx", "args": ["-y", "@10kdevs/atk", "mcp"] } } }
```

**Why LLMs then use it without being told:** the MCP server sends routing guidance (`instructions`) that clients put in the
model's context, and `atk init --write` stores the same text in your project instructions file. Models still default to
native Read sometimes; the instructions file is the strongest nudge.
The MCP server exposes only 3 tools (`atk_domains`, `atk_search`, `atk_run`) however many tools exist, so it does not bloat context.
`atk mcp --domains doc,scrub` also exposes those domains' tools directly.

claude.ai / ChatGPT web chat need a remote HTTPS MCP server; atk is stdio only today. File tools could not see
files uploaded in a web chat anyway. Use a desktop client for local files.

## Install the CLI

```bash
npm i -g @10kdevs/atk       # then: atk ...
npx -y @10kdevs/atk ...     # no install
atk doctor                  # which wrapped programs are installed, with what is missing
```

Backends are separate programs (qpdf, tesseract, poppler, ffmpeg, gitleaks, duckdb, ...). A missing one gives a
`missing_dependency` error that names it; atk never installs or downloads anything.

## Commands

```bash
atk list                          # all tools with inputs
atk search "pdf text"             # find a tool
atk <domain> <tool> --key value   # run (or: --json '{"key":"value"}'; text tools also read stdin)
atk init [--write FILE | --skill [DIR]]   # guidance + MCP registration; write CLAUDE.md block or install a skill
atk <domain> <tool> --help        # inputs and backends of one tool; `atk <domain> --help` lists a domain
atk doctor                        # backend check
atk mcp [--domains a,b]           # stdio MCP server
```

Examples:

```bash
atk doc probe --path report.pdf                       # pages, scanned or text, encrypted, token estimate
atk doc text --path report.pdf --pages 1-3
atk doc grep --path report.pdf --pattern "net income"
atk doc tables --path report.pdf --pages 4
atk doc ocr --path scan.pdf --pages 1-2
atk data profile --path big.csv
atk data query --path big.csv --sql "select region, sum(amount) from t group by 1"
atk scrub secrets --path ./src
echo "call me on +1 415 555 0100" | atk scrub pii --mode redact
npm test 2>&1 | atk exact logsum
atk exact time --op convert --time "2026-03-08T12:30" --zone America/New_York --to Europe/London
atk img fit --path photo.png --output small.jpg
atk archive ls --path upload.zip
atk web md --url https://example.com
```

## Tools

| Domain | Tools | Backend |
|---|---|---|
| `doc` | `probe` `text` `grep` `tables` `ocr` `xlsx` `docx` | qpdf, poppler, pdfplumber, tesseract, openpyxl |
| `data` | `profile` `query` | DuckDB (optional, built-in CSV fallback) |
| `scrub` | `secrets` `pii` | gitleaks, Presidio |
| `img` | `info` `fit` `diff` `exif` | libvips / ImageMagick, ffmpeg |
| `media` | `probe` `frames` `trim` | ffmpeg |
| `archive` | `ls` `extract` | bsdtar, 7-Zip |
| `web` | `md` | built-in, trafilatura optional |
| `exact` | `time` `measure` `logsum` | built-in |

Per-tool notes, with exactly what was and was not verified against real backends, are in [docs/tools/](docs/tools/).

## Project docs

- Why and what gets admitted: [docs/OBJECTIVE.md](docs/OBJECTIVE.md); evidence: [docs/REPORT.md](docs/REPORT.md); raw notes: `docs/research/`
- Roadmap and verification status: [docs/BACKLOG.md](docs/BACKLOG.md)
- Writing a tool: [docs/TOOL_SPEC.md](docs/TOOL_SPEC.md)
