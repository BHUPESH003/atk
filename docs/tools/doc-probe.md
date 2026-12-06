# doc.probe

## Problem
Claude Code has a cluster of "PDF too large" issues where the error persists and blocks later reads, with an erratic size threshold ([#13518](https://claudeissues.com/issue/13518-bug-pdf-too-large-error-persists-and-blocks-all-pdf-reading), [#9789](https://claudeissues.com/issue/9789-bug-pdf-too-large), [#15054](https://claudeissues.com/issue/15054-bug-pdf-file-size-limit-prevents-processing-of-large-documents-12mb)); the Read tool also misreports unencrypted PDFs as password-protected when a page range is set ([#107466](https://github.com/anthropics/claude-code/issues/107466)). See `docs/REPORT.md` (Documents). The users' workaround is extracting text first. `doc.probe` answers "what is this PDF and how should I read it" in about 1k chars, without reading it.

## Engine and licence
poppler `pdfinfo` + `pdftotext` (GPL; subprocess only, user-installed, never linked). Optional: `qpdf --check` (Apache-2.0).

## Usage
```
atk doc.probe --path report.pdf
```
Real output on a 49-page LibreOffice-generated PDF (trimmed: 2 of 5 sample pages, path shortened):
```json
{"ok":true,"data":{"path":"doc.pdf","pages":49,"size_bytes":198989,"pdf_version":"1.7","encrypted":false,
 "text_extraction_permitted":true,"metadata":{"title":null,"author":null,"producer":"LibreOffice 24.2","creator":"Writer",
 "created":"Sun Dec  6 16:30:06 2026 IST","modified":null},
 "sample_pages":[{"page":1,"chars":4033,"has_text":true},{"page":13,"chars":3971,"has_text":true}],
 "likely_scanned":false,"likely_scanned_reasoning":"5 of 5 sampled pages have a text layer","mixed_text_layer":false,
 "est_text_tokens":{"value":45316,"estimate":true,"method":"mean sampled chars x page count / 4"},
 "structure":{"checked":false},"engine":"poppler pdfinfo+pdftotext",
 "recommend":"use doc.text pages=1-10; ~45316 tokens in total, so find content with doc.grep first"},
 "warnings":["qpdf not installed: structural validity was not checked"],"truncated":false}
```
Sample pages are up to 5, evenly spaced including first and last. A page "has text" at >= 20 non-whitespace chars.
`likely_scanned` is true only if no sampled page has text; `mixed_text_layer` flags some-but-not-all.
Token count is an estimate (mean sampled chars x pages / 4), not a tokenizer result.

## Limits and safety
- Every backend call has a timeout (20 s info, 60 s text, 30 s qpdf) and a byte cap; corrupt or non-PDF input returns `tool_failed`, a PDF needing a password returns `unsupported` (`encrypted: true`). No password is ever accepted.
- Owner-restricted PDFs (copy:no) report `text_extraction_permitted: false`; the text layer is then not probed.
- Without qpdf, validity is not checked (warning). pdfinfo can tolerate and repair some damage, so "probe succeeded" is not "file is valid".
- Scanned detection is a heuristic over at most 5 pages; a PDF with a text-only cover page and scanned body can look text-bearing (`mixed_text_layer` helps only if a sampled page is blank).

## Verified vs unverified
Real poppler: text PDF, text-less image-only PDF (hand-built, image XObject), truncated/corrupt PDF, non-PDF bytes, missing file, empty-PATH missing dependency. Canned only: encrypted-file parsing (`parsePdfInfo` on a fixture string; qpdf absent so no real encrypted PDF was generated). qpdf path is unexercised (not installed); hang behaviour on pathological PDFs is covered only by the timeouts, not tested.

## Measured
On a generated 49-page text PDF (LibreOffice), `pdftotext` of the whole file is 192,812 chars (~48,203 est. tokens at 4 chars/token). `doc.probe` returned 1,019 chars of JSON and estimated 45,316 tokens for the text layer (6% under the true figure on this one file). This shows the probe is small and the extrapolation is in the right range on uniform text; it does not show accuracy on irregular documents (tables, mixed scans), nor anything about agent accuracy.

## Verified in the Docker image (2026-12-06)

In the Docker image (qpdf present): the `qpdf --check` structure check ran for real and reported valid on a good PDF, and a real qpdf-encrypted PDF (AES-256) was refused as `unsupported` (needs a password). Scanned-PDF detection verified on an image-only PDF (no text layer, `likely_scanned: true`, recommends `doc.ocr`). Not verified: damaged-but-recoverable PDFs against qpdf.
