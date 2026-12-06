# doc.ocr

## Problem
Scanned PDFs have no text layer; agents either get nothing or burn context on page images (Claude Code has a cluster of "PDF too large" issues where the error persists and blocks later reads, with an erratic size threshold ([#13518](https://claudeissues.com/issue/13518-bug-pdf-too-large-error-persists-and-blocks-all-pdf-reading), [#9789](https://claudeissues.com/issue/9789-bug-pdf-too-large), [#15054](https://claudeissues.com/issue/15054-bug-pdf-file-size-limit-prevents-processing-of-large-documents-12mb)); the Read tool also misreports unencrypted PDFs as password-protected when a page range is set ([#107466](https://github.com/anthropics/claude-code/issues/107466)). See `docs/REPORT.md` (Documents). The users' workaround is extracting text first.). `doc.probe` flags scanned files and recommends this tool. See `docs/REPORT.md` (Documents).

## Engine and licence
`tesseract` (Apache-2.0) for recognition; poppler `pdftoppm` + `pdfinfo` (GPL, subprocess only) to rasterize PDF pages. Images (png/jpg/jpeg/tif/tiff) go to tesseract directly.

## Usage
```
atk doc.ocr --path scan.pdf --pages 1-3 --lang eng --dpi 200 --max_chars 20000
```
Output: `pages:[{page,text,chars,confidence}]`, `chars`, `lang`, `dpi`, `source`. Confidence is the mean word confidence (0-100) from tesseract's TSV output, `null` if no words. For an image input, `page` is 1 and `dpi` is null.

## Limits and safety
- Defaults: pages 1-3, max 20 pages per call (more are cut with a warning), dpi 200 (72-400), 20,000 chars (max 200,000). 120 s timeout per page for both rasterize and OCR.
- `lang` must match `^[a-z_+]+$` (e.g. `eng+deu`); the language data must be installed or you get `bad_input`.
- Pages are rasterized into a fresh dir under the OS temp dir and deleted afterwards (also on error). Nothing is written elsewhere.
- Encrypted PDFs return `unsupported`. OCR errors are normal on low-quality scans; treat the text as a draft and check the confidence.

## Verified vs unverified
**tesseract is not installed on the dev machine: no recognition ever ran.** Tests use a stub `tesseract` printing canned TSV. Real and verified: `pdftoppm` rasterizing a hand-built image-only PDF to PNG (the stub checks the PNG magic), page-range handling, temp-dir cleanup, corrupt PDF error, input validation, `missing_dependency` with an empty PATH. Unverified: real TSV format on other tesseract versions (the parser follows the documented 12-column layout), language-data error text matching, OCR accuracy.

## Measured
Not measured: tesseract unavailable, so no accuracy or token comparison was run.

## Verified in the Docker image (2026-12-06)

Real tesseract (Debian bookworm package, in the project Docker image) on a rendered PNG read "Invoice 4821 Total 99.50" with mean confidence 94.8. On an image-only PDF (hand-built, JPEG embedded) pdftoppm + tesseract read the same text once with confidence 95.7, and `doc.probe` flagged that PDF `likely_scanned` and recommended `doc.ocr`. Not verified: non-English languages, rotated or low-resolution scans, multi-page PDFs against real tesseract.
