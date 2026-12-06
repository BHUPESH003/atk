# exact.logsum

## Problem
**Evidence level C. No benchmark exists** that shows a log summary improves agent outcomes; the only motivation is
issue reports about untruncated tool output (claude-code #12054, see `docs/REPORT.md` and `docs/research/security_and_other.md`).
Treat this tool as an untested idea whose one hard guarantee is below.

## Engine and licence
Pure Node, no dependencies, no licence concerns. Streaming (`src/lib/logsum-core.mjs`): memory is bounded by capped maps (50k distinct lines/templates),
a ring buffer for the tail and a 4000-char per-line cap.

## Usage
Inputs: `text` (or stdin) or `path` (streamed, cap 200 MB), `max_chars` (6000, bounds the compact JSON size), `head` (15), `tail` (25),
`max_groups` (20), `max_errors` (50). `atk call exact.logsum --path build.log`. Output fields: `lines`, `bytes`, `unique_lines`, `head`, `tail`,
`errors` (`total_lines`, `distinct_messages`, `listed` with first line number and count), `warnings`, `stack_traces` (python Traceback and JS/Java `at` runs:
first/last frame, frame count, message/header; first 5 listed), `repeated_lines` (exact, count>=2), `template_groups` (numbers, hex, UUIDs, timestamps,
IPs, variable path segments masked; count and one example), `exit_hint` (last line such as `exit code: 2`, `exited with code 1`), `omitted`, `evidence`.
**Guarantee:** error lines (regex: error, fatal, exception, traceback, panic, critical, segfault, failed, failure) are grouped by masked template and listed
by first line number; the first error and every distinct message up to `max_errors` survive any `max_chars`. Only the other sections shrink; if errors alone
exceed the cap, the cap is exceeded and a warning says so. Truncation is declared (`truncated`, `omitted`, warnings).

## Limits and safety
Errors that differ only in numbers/ids collapse into one entry with a count and the first occurrence (so `ERROR user 5` and `ERROR user 9` are one entry).
The error regex is broad on purpose (false positives such as `0 failed` are listed; misses are the failure we avoid), but errors in a language/format it does
not match (e.g. a bare `Segmentation fault` is matched, `E1234:` is not) will not be flagged as errors. Lines over 4000 chars are cut. Files are
read, never executed. Binary files are not detected.

## Verified vs unverified
All real and local (pure functions plus real files): a generated 50k-line log (`fakeLog()` in `test/exact-logsum.test.mjs`) with 12 injected unique ERROR/FATAL lines at
seeded random positions, via text and via a streamed file; tiny-cap case; stack traces; masking. Not verified: behaviour on real-world logs
from real tools, and whether agents do better with it.

## Measured
Generated 50,001-line fake log: input 4,227,475 chars (about 1.06 M tokens at 4 chars/token, estimate) -> summary about 5,070 chars (0.12%), all 12 injected
unique error lines present (asserted in the test). Baseline `tail -n 25` of the same log contains 0 of the 12 errors, `head -n 15` contains 0.
The fake log is synthetic; real ratios will differ, and error-dense logs will produce larger summaries.
