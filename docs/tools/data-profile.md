# data.profile

## Problem
Agents cannot read large tables: Claude Code's Read tool errors on files over ~25K tokens, and spreadsheet/table benchmarks show agents failing when they load data into context (`docs/REPORT.md` row 7; `docs/research/data_and_exact_ops.md`). This tool returns a bounded profile instead of the data.

## Engine and licence
DuckDB CLI (MIT, subprocess; `docs/research/licence_verification.md`) when on PATH. Otherwise a built-in streaming CSV/TSV engine in Node (`engine: 'node-csv'`, declared optional fallback in `meta.needs`). Parquet and JSON-lines require duckdb (`missing_dependency` otherwise).

## Usage
`atk data profile --path big.csv`

Real output (node-csv engine, 200,000-row generated CSV, trimmed): `{"engine":"node-csv","delimiter":",","rows":200000,"total_columns":7,"columns":[{"name":"city","type":"text","nulls":0,"distinct":4,"top_values":[{"value":"Chennai","count":50000},...]},{"name":"amount","type":"double","min":0,"max":273998.63,...}],"sample":[[...]]}`

Inputs: `path`, `max_columns` (50), `sample_rows` (5), `delimiter` (auto; one char or `tab`).

## Limits and safety
- Result is bounded by columns x (5 top values + sample); values truncated to 80 chars.
- duckdb path: SQL is built from fixed templates; the file path is passed inside single quotes and files whose path contains quotes, backslashes or control characters are refused (not escaped). Column names are quoted identifiers (doubled quotes). Distinct counts are `approx_count_distinct` (flagged `distinct_is_approximate`).
- node-csv: files up to 200 MB, bounded memory (distinct tracking capped at 10,000 values per column; capped columns say `distinct_is_lower_bound: true`, and get no top values). First row is assumed to be the header; empty string counts as null; type inference is by regex (integer, double, boolean, date, timestamp, else text). Ragged rows are counted in a warning.

## Verified vs unverified
- Real: node-csv engine on generated files (quotes, embedded newlines, CRLF, BOM, chunk-boundary quotes, TSV sniffing).
- Canned only: the duckdb path (duckdb is not installed here) is tested against a fake `duckdb` script returning fixed JSON, so SQL text, result assembly and error handling are exercised but the SQL has never run on real DuckDB. Parquet/JSON never ran.

## Measured
200,000-row, 7-column CSV with quoted fields and embedded newlines: 15,096,746 bytes (about 3.8M tokens at 4 chars/token, estimate). Profile JSON: 1,744 chars (about 436 tokens, estimate), 0.01% of the file. node-csv engine time: about 2.1 s wall (one run, this machine). Shell baseline (`head`) was not compared for accuracy.
