# doc.text

## Problem
Claude Code has a cluster of "PDF too large" issues where the error persists and blocks later reads, with an erratic size threshold ([#13518](https://claudeissues.com/issue/13518-bug-pdf-too-large-error-persists-and-blocks-all-pdf-reading), [#9789](https://claudeissues.com/issue/9789-bug-pdf-too-large), [#15054](https://claudeissues.com/issue/15054-bug-pdf-file-size-limit-prevents-processing-of-large-documents-12mb)); the Read tool also misreports unencrypted PDFs as password-protected when a page range is set ([#107466](https://github.com/anthropics/claude-code/issues/107466)). See `docs/REPORT.md` (Documents). The users' workaround is extracting text first. `doc.text` returns only the requested pages, capped, with a hint for the next range.

## Engine and licence
poppler `pdftotext` (GPL; subprocess only). `pdfinfo` for page count.

## Usage
```
atk doc.text --path doc.pdf --pages 1-3,7 --max_chars 20000 [--layout true]
```
Output: `{pages_total, pages:[{page,text,chars}], chars, next, engine}` plus `truncated` and `warnings`.
Real run on the 49-page test PDF with defaults (pages 1-10, 20000 chars): 5 full pages and page 6 cut at the cap, `truncated: true`, `next: "7-10"`, warning "page 6 was cut at max_chars". When not truncated and more pages exist, `next` is the following 10 pages.

Page ranges are strict: 0, descending ranges, junk, empty entries are `bad_input`. Ranges past the page count are clamped with a warning; ranges wholly past it are skipped (all skipped = `bad_input`).

## Limits and safety
- Default 20,000 chars (max 200,000), max 200 pages per call. Timeout 60 s per contiguous range, 20 MB backend output cap.
- `password` is not supported: encrypted-with-password and copy-restricted PDFs return `unsupported`. Never put passwords on a command line.
- A page cut by `max_chars` loses its tail (`next` starts at the following page); re-request that page alone with a higher cap.
- No text on the requested pages produces a warning pointing at `doc.ocr`. Reading order for multi-column layouts is whatever pdftotext produces; `layout` keeps columns aligned but costs more chars.

## Verified vs unverified
Real poppler: default range, truncation, non-contiguous pages, clamping, bad ranges, corrupt file, missing file, empty-PATH missing dependency, password rejection. Parser tests need no backend. Not tested against a real encrypted PDF (no qpdf to make one).

## Measured
Same 49-page PDF: whole-file `pdftotext` = 192,812 chars (~48,203 est. tokens). `doc.text` with defaults returned 20,000 chars of text (20,678 chars of JSON, ~5,170 est. tokens), about 10% of the file, with an exact pointer to the rest. This shows the output is bounded regardless of file size; it is not a measure of agent accuracy, nor of extraction quality on layout-heavy PDFs. Token numbers are chars/4 estimates.
