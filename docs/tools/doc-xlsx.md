# doc.xlsx (B6)

## Problem
On SpreadsheetBench 2 the best of eight frontier models reached 34.89%; "insufficient spreadsheet inspection" and wrong
target cells were the dominant bottlenecks ([arXiv 2606.29955](https://arxiv.org/abs/2606.29955), see `docs/REPORT.md`).
`doc.xlsx` gives a bounded structural map first (`inspect`), then exact cell reads (`cells`), then a staleness check
(`recalc_check`).

## Engine and licence
Python 3 + openpyxl 3.1.5 (MIT; last release 2024-06-28, so effectively dormant). A FIXED script runs via
`python3 -P -c`; user input only goes in as JSON on stdin. `recalc_check` also needs `soffice` (LibreOffice, GPL,
subprocess only, optional). See `docs/research/licence_verification.md`. Only `.xlsx`/`.xlsm` are supported: `.xls`,
`.xlsb`, `.ods`, `.csv` return `unsupported`.

## Usage
```
atk doc xlsx --path book.xlsx                                   # op=inspect
atk doc xlsx --path book.xlsx --op cells --sheet Sales --range A1:D3
atk doc xlsx --path book.xlsx --op recalc_check
```
`inspect` per sheet: `name, state (visible/hidden/veryHidden), dimension, n_rows, n_cols, formula_cells,
formulas_without_cached_value, preview` (first 5 rows x 12 cols, cached values), `merged_count, merged_ranges` (first 20),
`data_validations`. Workbook: `sheet_count, defined_names, has_external_links`. Real (trimmed) output for a 3-sheet workbook:
```
{"sheets":[{"name":"Sales","state":"visible","dimension":"A1:H203","n_rows":203,"n_cols":8,"formula_cells":201,
 "formulas_without_cached_value":0,"preview":[["Region","Units","Price","Total",null,"Report"],["R2",2,1.5,3],...],
 "merged_count":1,"merged_ranges":["F1:H1"],"data_validations":1},
 {"name":"Hidden","state":"hidden",...}],"defined_names":[{"name":"TotalCell","refers_to":"Sales!$D$203"}],
 "has_external_links":false,"read_only_mode":false}
```
`cells` returns non-empty cells only: `{cell, value (cached), number_format, formula?, uncached?}` plus
`empty_cells_omitted`. `uncached: true` means a formula with no stored result (never calculated), so `value` is null.
`recalc_check` converts a temp copy with LibreOffice (fresh profile, forced "always recalculate on load") and compares
every formula cell's cached value with the recalculated one: `{formula_cells, uncached_formulas, mismatch_count,
mismatches[<=50]}`.

## Limits and safety
- `cells`: A1 or A1:D20 only, validated strictly, max 500 cells, sheet must exist (the error lists sheet names).
- File cap 100 MB; refuses workbooks that expand beyond 600 MB. `max_scan_rows` (default 50000) bounds formula counting
  per sheet; `scanned_rows_limit` is reported when it bites. Up to 30 sheets listed.
- Files over 5 MB open in openpyxl read-only mode (bounded memory): merged ranges and data validations are then NOT
  reported (warning given), and `dimension`/`n_rows` may be null when the file has no stored dimension. Scanning is
  slow there: a 14 MB, 250,000-row file took about 22 s for `inspect` (50,000 rows scanned) and `cells` at row 249,990
  took tens of seconds because read-only mode streams from the top.
- Only workbook-level defined names are listed. "Missing cached value" is `None` after load, so a formula whose cached
  result is an empty string can be miscounted as uncalculated.
- LibreOffice and Excel differ on some functions, so a `recalc_check` mismatch means the values disagree, not that the
  cache is certainly wrong. Temp dirs are removed afterwards. Needs Python 3.11+ (`-P`).

## Verified vs unverified
Real backend (python3.14, openpyxl 3.1.5, LibreOffice): inspect, cells, validation errors, scan-limit, stale-cache
detection (one cached value edited in the XML was caught: 999 vs 7.5), uncached detection on an openpyxl-written file,
missing-dependency path (empty PATH), read-only mode on a 14 MB file (run by hand, not in the test suite).
Not verified: workbooks produced by Excel itself, external links, `.xlsm` macros, array/data-table formulas beyond what
openpyxl returns, password-protected files (surface as `tool_failed`), very wide sheets. No canned-output tests: the
python bridge is tested only against real openpyxl.

## Measured
Generated 3-sheet workbook (203-row Sales sheet with formulas, one merged range, one validation, hidden sheet, defined
name), saved by LibreOffice. Naive baseline: all sheets to CSV via `soffice --convert-to csv` = 3,495 chars (~875 tokens,
chars/4 estimate) and it loses formulas, merged ranges, hidden state and names. `inspect` = 955 chars (~240 tokens).
The CSV grows with the data and `inspect` does not (preview is capped), but this workbook is tiny; on large sheets the
gap is larger by construction, not measured here. Accuracy on SpreadsheetBench was not measured.

## Verified in the Docker image (2026-12-06)

Tested on openpyxl 3.1.5 (host) and 3.0.9 (Debian, in the Docker image). The Docker run found a real bug that the host could not show: `wb.defined_names` is a dict-like in 3.1 but a `DefinedNameList` in 3.0.x, so `inspect` failed with an AttributeError on every workbook. Fixed to support both, and the test fixture was fixed the same way. Both versions now pass the 7 tests, including real LibreOffice recalculation.
