# doc.grep

## Problem
Claude Code has a cluster of "PDF too large" issues where the error persists and blocks later reads, with an erratic size threshold ([#13518](https://claudeissues.com/issue/13518-bug-pdf-too-large-error-persists-and-blocks-all-pdf-reading), [#9789](https://claudeissues.com/issue/9789-bug-pdf-too-large), [#15054](https://claudeissues.com/issue/15054-bug-pdf-file-size-limit-prevents-processing-of-large-documents-12mb)); the Read tool also misreports unencrypted PDFs as password-protected when a page range is set ([#107466](https://github.com/anthropics/claude-code/issues/107466)). See `docs/REPORT.md` (Documents). The users' workaround is extracting text first. `doc.grep` finds where something is in a large PDF so the agent reads one page instead of the file.

## Engine and licence
poppler `pdftotext` (GPL; subprocess only) for text; matching is done in Node.

## Usage
```
atk doc.grep --path doc.pdf --pattern KEYTERM-7731
```
Real output on the 49-page test PDF (354 chars): `hits:[{"page":31,"line":25,"snippet":"payment payment agreement warranty KEYTERM-7731"}]`, `total_hits:1`, `truncated:false`.
Options: `regex` (JS regex), `ignore_case`, `context` (chars each side, default 80), `max_hits` (default 50; `total_hits` still counts all), `pages` (default 1-500).

## Limits and safety
- Literal by default (regex metacharacters are escaped). Matching is per line: a phrase wrapped over two lines is not found; `line` is the 1-based line within the page's extracted text.
- Regex mode guard is a **heuristic**, not a proof: pattern <= 200 chars; a quantified group containing an unbounded quantifier (`(a+)+`, `(.+)*`, `(a+){2,}`) is `unsafe_input`; searched text is capped at 5,000,000 chars and lines over 20,000 chars are skipped. Patterns like `(a|a)*b` are not detected and can still be slow. JS regex runs synchronously, so there is no hard timeout on the match itself.
- Max 500 pages per call, 20 MB backend output cap, encrypted/copy-restricted PDFs return `unsupported`.
- Scanned PDFs have no text to search (run `doc.ocr` first).

## Verified vs unverified
Real poppler: literal, case-insensitive, regex, context, max_hits truncation, page restriction, bad regex, ReDoS rejection, missing file, missing dependency. Not tested: very large PDFs near the caps.

## Measured
On the 49-page, 192,812-char test PDF, the tool returned one hit in 354 chars of JSON versus 192,812 chars for dumping the text. That shows the output size is bounded by hits, not file size; no accuracy comparison against an agent's own search was run.
