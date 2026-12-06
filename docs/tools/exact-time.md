# exact.time

## Problem
Models fail civil-time questions: 36.6-45.2% on human-written questions in CivilTime-Bench
([arXiv 2611.29972](https://arxiv.org/abs/2611.29972), `docs/REPORT.md` item 10); DST gaps and repeats are the failure mode.
No tool-using-agent numbers exist, and the benchmark has no separate DST breakdown in the notes read.

## Engine and licence
Pure Node `Intl.DateTimeFormat`, no dependencies, no licence concerns. **Results depend on the tz database bundled in this
Node build**; every result carries `tz: {tzdata, icu, node}` (here: tzdata 2025c, ICU 78.2, Node 22.22.2).
Offsets are found by probing Intl at candidate instants (+-36 h around the wall time, 15-minute steps), then checking each
candidate offset round-trips; no naive Date arithmetic on local components.

## Usage
Ops: `resolve` (local wall time + `zone` -> `kind` normal|gap|ambiguous), `convert` (`time`, optional `zone`, `to` list,
`disambiguation`/`fold` earlier|later|reject, default reject), `diff` (`time`,`zone`,`time2`,`zone2`), `now` (the only
non-deterministic op, labelled `non_deterministic: true`).
`atk call exact.time --op resolve --time 2026-03-08T02:30:00 --zone America/New_York` returns (trimmed):
```
kind: "gap", offset_before: "-05:00", offset_after: "-04:00", transition_instant_utc: "2026-03-08T07:00:00.000Z",
shifted_forward: "2026-03-08T03:30:00-04:00" (EDT), earlier_mapping: "2026-03-08T01:30:00-05:00",
last_valid_before: "2026-03-08T01:59:59-05:00", first_valid_after: "2026-03-08T03:00:00-04:00"
```
`2026-11-01T01:30:00` in New York is `ambiguous`: earlier `-04:00` (05:30Z), later `-05:00` (06:30Z).
`diff` 2026-03-08T00:00 to 2026-03-09T00:00 New York: elapsed 23 h, calendar 1 day, plus a `dst_note`.
Calendar diff is computed on wall-clock times in `zone` (the zone of `time`), with month-end clamping (2024-02-29 + 1 year = 2025-02-28).

## Limits and safety
Years 1000-9999. `is_dst` is a heuristic: offset greater than the smaller of the Jan-1 and Jul-1 offsets of that year (so Dublin
summer counts as DST). `abbreviation` is whatever Intl gives (often `GMT+5:30` for zones without a common English abbreviation).
Fractional seconds beyond ms are dropped. Invalid zone, date or op returns `bad_input`. Gap `earlier|later`: earlier maps the
wall time with the post-jump offset (an instant before the jump), later with the pre-jump offset (shifted forward).

## Verified vs unverified
Real: Intl in this Node. Tests assert known cases (NY and London gap/fold, Lord_Howe 30-min DST, Kolkata +5:30, Kathmandu +5:45,
Tokyo no DST, 23 h and 25 h days, leap day, year boundary, invalid inputs). Cross-check against python3 `zoneinfo` (system
tzdata 2026f) over 15 zones x 16 wall times = 240 cases comparing kind and offsets: **236/240 agree**. All 4 disagreements are
Africa/Casablanca in Sep-Nov 2026: Node's bundled tzdata (2025c) says +01, the newer system tzdata used by python says +00.
That is a tz-database version difference, not an algorithm difference, but it demonstrates the stated dependency. Not
cross-checked against any other tz library, nor against pre-1970 or far-future dates.

## Measured
No baseline measured (no model-vs-tool benchmark run here). Correctness only, as above.
