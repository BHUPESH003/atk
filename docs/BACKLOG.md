# Backlog (ranked; the nightly loop takes the first unchecked item)

**Status 2026-12-06:** B0-B14 are built (tools in `src/tools/`, per-tool notes in `docs/tools/`). `[x]` means BUILT, not fully
verified: see each tool's "Verified vs unverified" section. Still unverified against a REAL backend because it is not in the
Docker image: `scrub.secrets` (gitleaks), `scrub.pii` (Presidio), `data.query` and the duckdb engine of `data.profile` (duckdb CLI),
the `magick` path of `img.fit`, and the trafilatura tier of `web.md`. B15 is deliberately NOT built (see below).
When the backlog is empty the nightly loop runs "hardening nights" (see `loop/prompt.md`).

Format: `- [ ] id: what` then evidence, wrapped software, licence, effort. Edit this file freely; the loop reads it each night.
Mark `[x]` when merged. The loop may append `(blocked: reason)` but never reorders.

- [x] B0 `mcp` (merged 2026-12-05, src/mcp.mjs): stdio MCP adapter exposing `atk_domains`, `atk_search`, `atk_run` over the registry. Infra, no wrapped software.
  Hand-rolled JSON-RPC is fine (initialize, tools/list, tools/call). Add `--domains` toolset flag. Effort S.
- [x] B1 `scrub secrets`: find and redact secrets in files/stdin/logs. Evidence A: claude-code #32733 (219 reactions), #401;
  codex #36079, #31015. Wrap gitleaks (MIT, subprocess). PII (Presidio) is a later item. Effort S.
- [x] B2 `doc probe` + `doc text`: page count, text layer yes/no, encrypted, token estimate; page-ranged capped text.
  Evidence A: claude-code #13518, #9789, #15054, #107466. qpdf (Apache-2.0) + pdfium/pypdfium2; poppler optional subprocess. Effort S.
- [x] B3 `img fit` + `img info`: downscale to safe model limits (<=2000 px/side, byte cap), report EXIF/size/token estimate.
  Evidence A: claude-code #21900, #66141. sharp (Apache-2.0) or libvips (LGPL, subprocess). Effort S.
- [x] B4 `doc grep`: PDF search returning page hits. Same engine as B2. Effort S.
- [x] B5 `doc tables` + `doc ocr`: tables to JSON; OCR for scanned PDFs. Evidence A/B: ParseBench, opendataloader-bench.
  pdfplumber/camelot (MIT), tesseract (Apache-2.0), OCRmyPDF (MPL-2.0; needs Ghostscript AGPL, so keep optional). Effort M.
- [x] B6 `doc xlsx`: inspect sheets, used ranges, merged cells, formulas vs cached values. Evidence A: SpreadsheetBench 2 (34.89%).
  openpyxl (MIT, dormant) or alternatives; LibreOffice subprocess for recalculation. Effort M.
- [x] B7 `doc docx`: edit preserving tracked changes and run formatting. Evidence A: python-docx #566, claude-code #9631.
  python-docx/lxml; LibreOffice subprocess-only. Effort M-L.
- [x] B8 `media probe` + `media frames` + `media trim` with ffprobe verification of output. Evidence B (flag order, anecdote).
  ffmpeg LGPL build or subprocess. Effort M.
- [x] B9 `data profile` + `data query` bounded, never loads the file into context. Evidence A: 25K-token read errors. DuckDB (MIT).
  Crowded (DuckDB MCPs exist): differentiate on xlsx support and hard output bounds. Effort S.
- [x] B10 `archive ls` + `archive extract` safe (reject .., absolute paths, symlink escapes, size/count caps). Evidence B: CVE-2025-4517.
  bsdtar/libarchive (BSD-style), 7-Zip (LGPL + unRAR restriction). Effort S-M.
- [x] B11 `web md`: static fetch, trafilatura, headless fallback. Crowded; only if differentiated. trafilatura/Playwright (Apache-2.0). Effort M.
- [x] B12 `exact time`: DST gap/ambiguity-aware conversion. Evidence A (model-only): CivilTime-Bench. Effort S-M.
- [x] B13 `scrub pii` (Presidio, MIT). Effort M.
- [x] B14 `logsum`: cap and summarise huge tool output. Evidence C only; needs a benchmark before building.
- [ ] B15 `scrub pdf/image` true redaction. DELIBERATELY NOT BUILT: a half-working redactor gives false assurance (text can survive under black boxes, in metadata or in image layers). Needs a human design review first. Riskiest. PyMuPDF is AGPL, avoid. Effort L. Needs human design review first.

Do not build: hash/count/regex/diff wrappers, ripgrep/Read/Edit/git wrappers, Playwright/Fetch/Filesystem/Time duplicates.
