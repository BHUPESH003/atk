# data.query

## Problem
Same evidence as `data.profile` (25K-token Read errors, table benchmark failures; `docs/REPORT.md` row 7). Agents need to filter and aggregate large files without loading them. Several DuckDB MCP servers exist (overlap risk noted in `docs/research/data_and_exact_ops.md`); the value here is the bounded output and the hardened session.

## Engine and licence
DuckDB CLI, MIT, subprocess. Required (`missing_dependency` if absent); no fallback.

## Usage
`atk data query --path sales.csv --sql "SELECT city, count(*) n FROM t GROUP BY 1 ORDER BY 2 DESC"`

Returns `{engine, columns, row_count, rows}`. `max_rows` default 100 (hard cap 1000), `max_chars` default 20000; truncation sets `truncated: true` with a hint.

## Limits and safety
The SQL comes from an LLM and the file from a stranger. Layers (each conservative, none a proof):
1. `guardSql` (`src/lib/data-duckdb.mjs`): strips comments; one statement only (`;` only as final char); must start with SELECT/WITH; balanced parentheses; token scan rejecting ATTACH, DETACH, COPY, INSTALL, LOAD, PRAGMA, SET, CALL, EXPORT, IMPORT, CREATE/DROP/ALTER/INSERT/UPDATE/DELETE, EXPLAIN/DESCRIBE/SUMMARIZE, `read_*`, `*_scan`, `glob`, `duckdb_*`, `pragma_*`, `parquet_*`, `query`, `query_table`, `getenv`, `current_setting` and more (full list in code); rejects `$`, backslashes, E-strings, nested block comments, newlines inside strings, string/quoted table names after FROM/JOIN, and quoted values that look like paths or URLs. Unquoted column names that collide with a forbidden word (`set`, `load`, `comment`, `show`...) must be double-quoted. False positives are accepted.
2. Session: `duckdb -json -bail` in-memory, empty temp dir as cwd and `HOME`; statements in order: `SET memory_limit`, disable extension auto-install/load, `CREATE VIEW t AS SELECT * FROM read_csv(...)`, `SET allowed_paths=[file]`, `SET enable_external_access=false`, `SET lock_configuration=true`, then `SELECT * FROM (<user sql>) AS q LIMIT n+1`. Any setting error fails the call (fail closed).
3. 30 s timeout, row and character caps, 10 MB stdout cap.

## Verified vs unverified
- Real: guard tests (about 40 hostile and 8 benign inputs), file/path validation, missing-dependency path.
- Canned only: invocation order and result handling against a fake `duckdb`.
- NOT verified (duckdb not installed here; from documentation knowledge): that `allowed_paths` exists in the user's DuckDB version and lets the `t` view still read the file after `enable_external_access=false`; that repeated `-c` arguments run in order in one session; that `lock_configuration` blocks later `SET`. If `allowed_paths` is unsupported the tool fails closed with a duckdb error. Verify on first real run with `SELECT * FROM read_csv('/etc/hostname')` (blocked by guard) and a direct `ATTACH` attempt via the CLI in the same session settings.

## Measured
Not measured: no duckdb installed, so no real query was run.
