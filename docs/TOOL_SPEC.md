# Tool spec (read before writing any tool)

Applies to humans, the nightly loop, and parallel workers. `docs/OBJECTIVE.md` says *what* qualifies; this says *how*.

## Files (a tool touches only its own files)

- `src/tools/<domain>-<tool>.mjs`: exports `meta` and `run(input)`. The registry auto-loads every `.mjs` in `src/tools/`,
  so put helpers in `src/lib/` (shared: `src/lib/run.mjs`; add your own `src/lib/<domain>-*.mjs` if needed), never in `src/tools/`.
- `test/<domain>-<tool>.test.mjs` using `node:test`.
- `docs/tools/<domain>-<tool>.md`: see "Doc" below.
- Do not edit `src/registry.mjs`, `src/cli.mjs`, `src/mcp.mjs`, `src/lib/run.mjs`, `loop/`, `docs/OBJECTIVE.md`, `docs/BACKLOG.md`.
  If you need a change there, say so in your final report instead.

## meta

```js
export const meta = {
  id: 'doc.probe',                     // '<domain>.<tool>', domain from docs/OBJECTIVE.md tree
  summary: 'One line an LLM can match on when searching: what it does and when to use it',
  input: { path: { type: 'string', description: '...' }, pages: { type: 'string', description: 'e.g. "1-3,7"' } },
  needs: [{ bin: 'pdfinfo', hint: 'apt install poppler-utils', license: 'GPL, subprocess only' }], // or {py:'openpyxl'}; add optional:true for optional backends
};
```

Input types: only `string`, `number`, `boolean` are coerced by the registry. Lists are comma-separated strings. The CLI
passes `--key value`; a `text` input may also come from stdin.

## Behaviour contract

- Return `ok(data, {warnings, truncated})` or `fail(code, message)` from `src/lib/run.mjs`. Never throw for expected failures
  (bad input, missing file, missing binary, corrupt file, timeout). Error codes: `bad_input`, `not_found`, `too_large`,
  `missing_dependency`, `unsupported`, `timeout`, `tool_failed`, `unsafe_input`.
- **Bounded output.** Every tool takes limit inputs (pages, rows, max_chars...) with safe defaults. Default result under
  ~20,000 chars. Set `truncated: true` and say how to get the rest ("retry with pages=11-20"). Never dump a whole large file.
- **No shell, ever.** Use `run(bin, argsArray)`. Never build a command string. Pass `--` before user-supplied paths that
  could start with `-`. Always set a timeout. Do not pass user input into `eval`, `new Function`, or python `-c` source;
  pass it as argv/stdin/JSON.
- **Untrusted input.** Treat every input file as hostile: validate with `inputFile()`, cap sizes, never execute it, reject
  path traversal, never write outside an explicit output dir that you create or the caller names.
- **Missing backend = `missing_dependency`** with an install hint. Never silently fall back to a weaker engine unless the
  fallback is declared in `meta.needs` as optional and the result says which `engine` was used.
- **Never download or install anything.** No network access unless the tool's whole purpose is fetching (`web.md`).
- Machine-readable fields over prose. Include counts, units, and an `engine` field (name + version when cheap).
- Deterministic: same input, same output (sort keys/lists; no timestamps unless asked).
- No new npm dependencies. No python packages beyond what `meta.needs` declares.

## Tests

- `node --test test/<your-file>.test.mjs` only. Do NOT run the full `npm test` (other workers run in parallel, and the daemon
  tests use fixed ports).
- Real-backend tests run only if the binary exists (`which(...)`); otherwise `t.skip('reason')`.
- Always also test: bad input, missing file, missing-dependency path (simulate by running with an empty PATH via
  `process.env.PATH` swap inside the test, restoring it), truncation, and parsing against **canned backend output** (fixture
  strings in the test) so the logic is verified even without the backend.
- Create fixtures programmatically in a temp dir (e.g. generate a PDF with `node`/`soffice`/`ffmpeg`, or write raw bytes).
  Do not commit large binaries.

## Doc: `docs/tools/<domain>-<tool>.md`

Short, factual, no marketing. Sections: **Problem** (the documented agent failure with the link from `docs/REPORT.md`),
**Engine and licence** (from `docs/research/licence_verification.md`; subprocess-only or bundle-OK), **Usage** (one real
command and its real, trimmed output), **Limits and safety**, **Verified vs unverified** (say exactly what ran against a
real backend and what only ran against canned output), **Measured** (a real comparison against the shell baseline where
you can run one, e.g. output size in chars/est. tokens versus the naive approach; if you could not measure, say "not
measured" and why. Never invent numbers).
