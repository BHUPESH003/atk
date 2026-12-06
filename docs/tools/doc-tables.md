# doc.tables

## Problem
Table extraction is where PDF parsers disagree most: a vendor-run benchmark scores docling 0.887, pymupdf4llm 0.401, markitdown 0.273 ([opendataloader-bench](https://github.com/opendataloader-project/opendataloader-bench)) and ParseBench ([arXiv 2604.08538](https://arxiv.org/abs/2604.08538)) finds no parser strong on tables, charts and faithfulness together (`docs/REPORT.md`). Agents otherwise write throwaway scripts. This tool gives bounded, structured rows.

## Engine and licence
`pdfplumber` (MIT; bundle OK) run via `python3`. The python source is a fixed constant in the tool; the file path, pages and limits go in as JSON on stdin, never into source or argv.

## Usage
```
atk doc.tables --path invoice.pdf --pages 1-5 [--max_tables 20] [--max_rows 200]
```
Output: `tables:[{page,index,rows:string[][],n_rows,n_cols}]`, `truncated_tables`, `truncated_rows`, `engine`. Cells that are empty become `""`. Example (from the canned test fixture, not a real run): `{"page":2,"index":0,"n_rows":2,"n_cols":2,"rows":[["a","b"],["1","2"]]}`.

## Limits and safety
- **Quality varies.** pdfplumber finds ruled tables and well-aligned text columns; it misses borderless or irregular tables, merges or splits cells, and returns nothing for scanned pages. Every result carries a warning to verify against the page text. A table count of zero is not proof there are none.
- Max 50 pages, 200 tables, 5000 rows/table per call; 120 s timeout; 20 MB output cap. `n_rows` is the full row count even when `rows` is cut.
- Encrypted PDFs return `unsupported`; passwords are not accepted. Missing pdfplumber returns `missing_dependency` (`pip install pdfplumber`).
- Runs with `PYTHONSAFEPATH=1` so the current directory is not on python's import path.

## Verified vs unverified
**pdfplumber is not installed on the dev machine, so no table was ever extracted for real.** Tests use a stub `python3` that prints canned JSON; they verify the stdin request, response mapping, truncation flags and error mapping. The embedded python script itself was never executed against pdfplumber and is unverified.

## Measured
Not measured: no pdfplumber available, and no table-accuracy comparison was run. The figures above are the cited vendor/paper benchmarks, not ours.

## Verified in the Docker image (2026-12-06)

Real pdfplumber 0.11.11 (pip, in the project Docker image) extracted a 3x3 ruled table (Item/Qty/Price; Apple 3 1.20; Pear 5 2.50) from a LibreOffice-generated PDF with the correct cell values. Not verified: tables without ruling lines, merged cells, multi-page tables, scanned PDFs (no text layer), or any real-world document. One table from one synthetic PDF is a smoke test, not a quality measurement.
