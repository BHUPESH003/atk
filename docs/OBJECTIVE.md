# Objective

Give AI agents reliable, bounded, checked answers on tasks they demonstrably fail at or waste tokens on,
by wrapping existing open-source software in one CLI (`atk`) with structured JSON output.
MCP and remote connectors are thin adapters over the same core.

Working name: `atk` (placeholder, rename before first public release).

## What this is not

Not a Jellykit clone and not a utility toolbox. Research (`docs/REPORT.md`) found that tiny "deterministic toolbox" MCP
servers (5-10 stars) stalled: frontier models with a shell already do hashing, counting, regex and diff. We do not
build those unless the shell is unavailable or the output must be bounded.

## Admission filter: a tool is added only if ALL hold

1. **Documented failure.** A real issue, benchmark or thread shows agents failing or burning tokens at this task. Link it.
   Evidence quality A (primary issue/paper), B (vendor/secondary), C (inference). C-only tools need a benchmark first.
2. **Reliable existing software** does the work. We write the CLI, schema, limits and verification, not the engine.
3. **Not already covered** by the agent's shell, built-in tools, or a healthy existing MCP server. Check `docs/REPORT.md`
   "Categories to skip" and re-search the registry before building.
4. **Licence is clean.** Permissive: bundle OK. GPL/AGPL (poppler, pandoc, exiftool, Ghostscript, LibreOffice,
   PyMuPDF, TruffleHog): subprocess only, optional, user-installed, never linked. Verify against the repo LICENSE file
   and record it in `docs/research/licence_verification.md`.
5. **Measured.** Ships with a demo and a comparison against the shell baseline (accuracy AND tokens), written to
   `docs/nightly/<date>.md`. No measured delta, no claim.

## Positioning

"Fixes for named, documented agent failures", for example "Read errors on a 2 MB PDF", "image over 2000 px poisons the
session", "secrets in context". Launches that did well on HN solved one vivid, demoable problem with a measured win;
generic "saves tokens" posts got 1-6 points. CLI-first is a selling point (CLI-instead-of-MCP launches scored 130+).

## Tool tree (inference, not benchmarked)

Two levels: `atk <domain> <tool>`. About 8 domains, 35-40 leaves at most.

| Domain | Leaves (candidates) |
|---|---|
| `scrub` | secrets, pii (later: pdf, image) |
| `doc` | probe, text, outline, grep, tables, ocr, split, merge, form, xlsx, docx, pptx |
| `img` | info, fit, diff, exif |
| `media` | probe, frames, trim, transcribe |
| `data` | profile, query |
| `web` | md, shot |
| `archive` | ls, extract (safe) |
| `exact` | time, measure (can be cut) |

Every command returns `{ok, data, warnings, truncated}`, takes size/page/row limits, refuses unsafe input, and exits
non-zero with a machine-readable error if a wrapped binary is missing.

## Exposure without tool-count bloat

Evidence: selection degrades past ~30-50 tools (Anthropic docs); search-first loading cut context ~85% (vendor numbers).
No benchmark compares a 2-level tree to search-first, so the following is design judgement:

- **CLI:** discovery by `atk list`, `atk <domain> --help`, `atk search <query>`; plus a short skill/AGENTS.md.
- **MCP:** three always-loaded tools only: `atk_domains`, `atk_search`, `atk_run`. Optional toolset flags
  (`--domains doc,scrub`) to expose leaves directly for small deployments. No nested meta-tool hierarchy.
- **Remote connectors:** later phase. Needs Streamable HTTP + OAuth, 240 s call timeout, ~150K char results, and a file
  transfer story (beta, directory-gated). Hardest unsolved part; do not promise it early.

## Keeping this alive (the anti-side-project rules)

- Success metric is **measured demos shipped and issues closed**, not tool count.
- One tool a night via the loop (`docs/LOOP.md`), each on its own branch, each human-reviewed before merge.
- Every tool needs a one-line launch hook and a demo; the loop drafts the post, the human sends it.
- Retire tools nobody uses; the loop may propose removals, never perform them.
- Public release only after the first 3 tools (`scrub`, `doc probe/text`, `img fit`) each have a measured comparison.

## Known evidence gaps (do not paper over)

No Reddit evidence; Cursor/Aider/Gemini issues not searched; many benchmarks test models without tools; effort ratings
are judgement; licence facts verified 2026-12-05 from repo pages but no legal review. See `docs/REPORT.md`.
