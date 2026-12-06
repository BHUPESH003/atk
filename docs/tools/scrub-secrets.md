# scrub.secrets

## Problem
Agents read `.env` files, logs and config into context and leak them into transcripts and git. Highest reaction counts in
`docs/REPORT.md`: claude-code [#32733](https://github.com/anthropics/claude-code/issues/32733) (219 reactions) and
[#401](https://github.com/anthropics/claude-code/issues/401); codex [#36079](https://github.com/openai/codex/issues/36079),
[#31015](https://github.com/openai/codex/issues/31015).

## Engine and licence
gitleaks, MIT (`docs/research/licence_verification.md`), called as a subprocess. Not bundled.

## Usage
```
atk scrub secrets --path ./repo                      # scan, findings only
atk scrub secrets --path ./config.env --mode redact  # redacted text of one file
echo "$LOG" | atk scrub secrets --mode redact        # text via stdin
```
Result shape (shape only; no real run was possible, see below):
```
{ok:true, data:{engine:"gitleaks 8.30.1", mode:"scan", total_findings:1,
  findings:[{rule:"aws-access-token", description:"AWS Access Key", file:"<text>", line:2, end_line:2,
             column:8, end_column:27, entropy:3.68, preview:"AK***[len=20]"}]}, warnings:[], truncated:false}
```
Inputs: `path` or `text` (exactly one), `mode` scan|redact, `max_findings` (100), `max_chars` (20000, redacted text cap).
`redact` returns `redacted_text` with each span replaced by `[REDACTED:<rule>]`; for a directory it returns findings and a warning.

## Limits and safety
- Never emits a full secret. gitleaks runs with `--redact`, so its own report holds no secrets; previews are the first
  2 chars + length (values under 8 chars show length only); backend stderr is stripped of 20+ char token-like strings.
- Preview is taken from the *match* span of the source (gitleaks `--redact` hides the secret itself), so for rules whose
  match includes context (`key = "..."`) the 2 chars are of the match, not the secret.
- Redact replaces the whole match span, widened by 1 char each side, so it may over-redact.
- Version via `gitleaks version`: v8.19+ uses `dir`, older uses `detect --no-git --source=`. `--exit-code 2` separates
  "leaks found" (2) from errors (1). Text input is written to a 0600 temp file in a private temp dir, deleted afterwards.
- A rejected flag or any other non-0/2 exit returns `tool_failed` with sanitised stderr and the argument list.
- Caps: 5 MB per file/text, 120 s timeout. No network.
- **A scrubber gives no guarantee of completeness.** Rules miss novel or oddly formatted secrets; treat output as risk
  reduction, not proof that nothing remains.

## Verified vs unverified
- Verified: argument construction, version branching, JSON parsing, masking, redaction, truncation, error paths, and
  missing-binary handling, against a **stub `gitleaks` script** that writes canned v8-shaped reports (`test/scrub.test.mjs`).
- **Unverified: behaviour of the real gitleaks binary** (not installed). Specifically: flag names/acceptance,
  `--exit-code 2` semantics, and whether `StartColumn`/`EndColumn` are 1-based with inclusive end (assumed; first-line
  columns may be off by one, which the 1-char widening in redact mode is meant to absorb). First step on a machine with
  gitleaks: run on a file with a known fake key and check the redacted output.

## Measured
Not measured: no real gitleaks here, so no baseline comparison or token numbers.
