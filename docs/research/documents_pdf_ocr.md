# Document / PDF / Office / OCR tool gaps for LLM agents

Scope note: ~10 tool calls; evidence is thinner for Office write fidelity, OCR/screenshots and forms/redaction/qpdf than for PDF parsing. Items marked "(own knowledge, unverified this session)" have no source link.

## Which PDF/Office tasks do agents get wrong or do wastefully?

### Takeaway
The best-evidenced failures are (1) native PDF reading blowing the context or wedging sessions, (2) table/structure extraction where simple parsers score near zero, (3) spreadsheet workflows where agents inspect too little and edit the wrong cells, and (4) docx edits that lose tracked changes/formatting under python-docx. Evidence for forms, redaction, merge/split and OCR/screenshot failure is mostly absent from this session's searches (see Gaps).

### Cited Findings
**Long PDFs / context (Claude Code)**
- Multiple Claude Code issues report a "PDF too large" error that persists and blocks every later PDF read, even small ones; duplicates #9789, #11527, #13518 (#13518 closed Apr 2026, no confirmed fix seen) — [claudeissues.com #13518](https://claudeissues.com/issue/13518-bug-pdf-too-large-error-persists-and-blocks-all-pdf-reading); [#9789](https://claudeissues.com/issue/9789-bug-pdf-too-large)
- Threshold is erratic: error reported on a 12.9MB file and on a 1.9MB file; code dump suggests ~20MB raw limit because of base64 inflation — [#15054](https://claudeissues.com/issue/15054-bug-pdf-file-size-limit-prevents-processing-of-large-documents-12mb); [pdf.ts dump](https://tangled.org/oppi.li/claude-code/blob/main/utils/pdf.ts)
- Other failure modes: 413 request_too_large loop, crash with tool_use/tool_result mismatch, /compact 500 after large PDF read, VS Code extension misfiring "PDF too large" on .txt — [#17510](https://claudeissues.com/issue/17510-bug-api-413-error-loop); [#8077](https://claudeissues.com/issue/8077-claude-code-crashes-when-reading-large-pdf-files-tool-use-tool-result-block-mism); [#19081](https://claudeissues.com/issue/19081-compact-fails-with-500-internal-server-error-after-reading-large-pdf); [#57899](https://claudeissues.com/issue/57899-bug-pdf-too-large-error-incorrectly-triggered-on-plain-text-txt-files-in-vs-code)
- Issue #29099 title: PDFs "silently inflate context" past the long-context threshold; user workaround is extract text first (Python or small model) then analyze text — [#29099](https://claudeissues.com/issue/29099-pdf-documents-silently-inflate-context-past-long-context-threshold-causing-unrec) (fetch of body failed; only title/search snippet seen)
- That users' workaround is itself the "throwaway script" waste: every session rewrites pdftotext/pypdf glue.

**Table / structure extraction**
- OpenDataLoader benchmark table-score: docling 0.887, mineru 0.873, marker 0.808, unstructured hi_res 0.588, pymupdf4llm 0.401, markitdown 0.273, plain unstructured 0.000; overall docling 0.882, markitdown 0.589 — [opendataloader-bench](https://github.com/opendataloader-project/opendataloader-bench) (vendor-run benchmark; it ranks its own engine first at 0.907, so treat with caution)
- Speed: docling 0.76 s/page, marker 53.9 s/page (GPL-3.0), mineru 5.96 s/page (AGPL-3.0) — same source
- Independent blog (June 2025, small sample): Docling and MinerU best "though still many problems"; MinerU fails on merged cells, Docling treats superscripts as text — [harningle blog](https://harningle.github.io/2025/06/11/pdf-parsers-a-benchmark.html) (via search summary)
- ParseBench (Apr 2026, ~2,000 enterprise pages, 14 methods): top LlamaParse Agentic 84.9%, no method strong across all five dimensions (tables, charts, faithfulness, formatting, grounding); authors say text-similarity metrics miss wrong table structure — [arXiv 2604.08538](https://arxiv.org/abs/2604.08538) (LlamaParse is a cloud product; excluded by local constraint)
- Metrics critique: string/tree table metrics are limited — [arXiv 2603.18652](https://arxiv.org/abs/2603.18652)

**Spreadsheets**
- SpreadsheetBench 2 (321 tasks, avg 11.8 sheets, ~594 cell edits per instance): best of 8 frontier models 34.89%, debugging 12.00%; dominant bottlenecks "insufficient spreadsheet inspection" and incorrect target-cell selection — [arXiv 2606.29955](https://arxiv.org/abs/2606.29955); [NeurIPS page](https://neurips.cc/virtual/2026/poster/139155)
- Search snippet says Claude for Excel scored 15.4% on it, below foundation models — [SpreadsheetBench 2 search result](https://arxiv.org/pdf/2606.29955) (single-source via search summary, unverified)
- SpreadsheetBench v1: 912 instructions, 2,729 test sheets; top 70.48% on site — [spreadsheetbench.github.io](https://spreadsheetbench.github.io)

**docx tracked changes / formatting**
- python-docx does not model tracked changes; `.text` ignores pending insert/delete, so agents can miss or silently drop revisions; workarounds are raw lxml (`w:ins`/`w:del`, delText gotcha) or forks (docx-revisions, docx-editor, paper-docx, Python-Redlines) — [python-docx #566](https://github.com/python-openxml/python-docx/issues/566); [docx-revisions](https://pypi.org/project/docx-revisions/0.1.1/); [docx-editor](https://github.com/pablospe/docx-editor/); [paper-docx](https://libraries.io/pypi/paper-docx) (several are vendor/self-promotional posts)
- LibreOffice itself loses some tracked changes when saving as .docx (v7.3 report) — [ask.libreoffice.org](https://ask.libreoffice.org/t/libreoffice-writer-v7-3-0-3-loses-some-tracked-changes-when-saving-as-docx/74529)

### Inferences
- Waste pattern: each session re-derives "detect text layer? -> pdftotext vs OCR -> chunk by page -> find tables". A deterministic `probe` + page-range extractor removes that.
- Spreadsheet failures are inspection failures, so a tool that dumps sheet structure (used ranges, merged cells, formulas vs cached values, named ranges) addresses the top cited bottleneck.
- docx edits are a real gap: no mainstream tool does "replace text preserving run formatting + tracked change" simply; OOXML-level helper is the opportunity.

### Gaps
- No quantitative evidence found on agent failures for PDF forms, redaction, merge/split, screenshot OCR, pptx fidelity, or xlsx formula-preservation (openpyxl drops cached values/charts on save: own knowledge, unverified).
- Reddit/HN threads and Cursor/Codex/Cline/Aider issues were not searched.
- Per-parser OmniDocBench/ParseBench numbers not retrieved.

## Best OSS tools, licenses, install ease

### Takeaway
Permissive core: docling (MIT), tesseract (Apache-2.0), qpdf (Apache-2.0), pdfium (BSD-3/Apache), pdfplumber and camelot (MIT), pypdf (BSD), openpyxl (MIT), python-docx/python-pptx (MIT), LibreOffice (MPL-2.0). Avoid AGPL/GPL in a distributable image or network service: PyMuPDF/pymupdf4llm, MinerU (AGPL-3.0), marker (GPL-3.0), Ghostscript (AGPL, pulled in by OCRmyPDF).

### Cited Findings
- Licenses from benchmark repo: docling MIT, markitdown MIT, marker GPL-3.0, mineru AGPL-3.0, pymupdf4llm AGPL-3.0, unstructured Apache-2.0, opendataloader Apache-2.0 — [opendataloader-bench](https://github.com/opendataloader-project/opendataloader-bench)
- OCRmyPDF is MPL-2.0 but requires Ghostscript (AGPLv3) — [OCRmyPDF README](https://cdn.jsdelivr.net/gh/ocrmypdf/OCRmyPDF@main/README.md); [pypi](https://pypi.org/project/ocrmypdf/)
- Docling is MIT, self-contained — [Docling paper](https://arxiv.org/html/2501.17887v1)
- PyMuPDF is AGPL or commercial — [pymupdf4llm repo](https://github.com/pymupdf/pymupdf4llm) (via search)

### Inferences
- Own knowledge, unverified this session: poppler (GPL-2/3, call as subprocess only), pandoc (GPL-2+, subprocess), tesseract Apache-2.0, qpdf Apache-2.0 (or Artistic), pdfium BSD-3/Apache-2.0 (pypdfium2), pdfplumber MIT, camelot MIT, pypdf BSD-3, openpyxl MIT, LibreOffice MPL-2.0. Subprocess use of GPL CLIs keeps the wrapper permissive but redistributing the image carries GPL obligations.
- Docling is heavy (torch + models, GBs); a lean default (pypdfium2 + pdfplumber + tesseract) with docling as optional extra suits a Docker image.

### Gaps
- Image size / install time not measured; licenses of camelot/pdfplumber not confirmed from primary sources here.

## Thin CLI design, MCP overlap, effort

### Takeaway
A single `doc` CLI with JSON-on-stdout subcommands (probe, text, tables, ocr, split/merge, form fields, xlsx inspect, docx edit) fills the gaps. Several MCP servers already do "convert anything to Markdown"; do not duplicate that, build the structured/inspection/edit ops.

### Cited Findings
- Existing MCPs: markitdown-based servers (trsdn, zcaceres markdownify) covering PDF/DOCX/XLSX/PPTX to Markdown with OCR via extras; doc2md (PDF/DOCX/PPTX/XLSX/scanned with OCR fallback, page select, split/merge); MCP PDF Reader (Tesseract); demo112 MCP Server Convert — [trsdn/markitdown-mcp](https://github.com/trsdn/markitdown-mcp); [doc2md](https://glama.ai/mcp/servers/skyzhao1223/doc2md); [markdownify-mcp](https://mcpservers.org/servers/zcaceres/markdownify-mcp); [Server Convert](https://mcpservers.org/servers/demo112/mcp-server-convert) (maintenance/license not verified)
- markitdown scores weakly on tables (0.273) and headings (0.000) in the benchmark, so "markdown conversion" MCPs built on it are not reliable for tables — [opendataloader-bench](https://github.com/opendataloader-project/opendataloader-bench)

### Inferences
Proposed subcommands (all emit `{ok, data, warnings, pages_processed}` JSON; deterministic; page-range flags to cap tokens):

| Task | Tool(s) | CLI sketch | Overlap | Effort |
|---|---|---|---|---|
| PDF probe (pages, text layer per page, encrypted, forms, size, est. tokens) | pypdfium2/pdfinfo/qpdf --check | `doc probe f.pdf` | none good | S |
| Text extraction w/ page ranges, layout, bbox | pdftotext -layout / pdfplumber | `doc text f.pdf --pages 3-9 --json` | markitdown MCPs (whole-doc only) | S |
| Table extraction | pdfplumber, camelot, docling opt-in | `doc tables f.pdf --pages 4 --engine auto` -> cells/rows | partial | M |
| Scanned OCR + searchable PDF | tesseract; ocrmypdf (note Ghostscript AGPL) | `doc ocr f.pdf --lang eng` -> per-page text+conf | MCP PDF Reader, doc2md | S-M |
| Long-PDF chunking/outline/search | pdfium + bookmarks | `doc outline`, `doc grep f.pdf "term"` -> page hits | none | S |
| Merge/split/rotate/encrypt | qpdf | `doc split/merge` | doc2md partly | S |
| Form fields read/fill | pypdf / qpdf | `doc form get/set` | few | M |
| Redaction (true removal) | needs content-stream rewrite; pypdfium/mupdf (AGPL) problem | `doc redact --regex` | none seen | L (risky; verify text really removed) |
| xlsx inspect (sheets, used range, merged, formulas + cached values, hidden) | openpyxl, LibreOffice headless recalc | `doc xlsx inspect`, `doc xlsx recalc` | few | M |
| docx read/edit with tracked changes, comments, run formatting | python-docx + lxml, pandoc for read | `doc docx replace --track` | few | M-L |
| pptx text/notes extract, replace | python-pptx | `doc pptx dump` | markitdown | S |
| Convert/render (docx->pdf, page->png) | LibreOffice headless, pdftoppm | `doc render` | some | S |
| Screenshot/image OCR with boxes | tesseract TSV | `doc ocr img.png --boxes` | MCP PDF Reader, Server Convert | S |

### Gaps
- No verification of MCP server quality, maintenance or output fidelity; redaction and form-fill effort estimates are judgment, not sourced.
