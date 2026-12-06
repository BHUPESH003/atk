# archive.extract

## Problem
Path-escape bugs in archive extraction (CVE-2025-4517, Python tarfile filters; `docs/REPORT.md` row 8, grade B) mean "just extract it" is unsafe for agents. This tool analyses first, extracts into a fresh directory, then verifies the result.

## Engine and licence
7-Zip, subprocess only (LGPL, unRAR restriction). No bsdtar backend (see archive-ls).

## Usage
`atk archive extract --path a.zip --output_dir /tmp/out` returns `{engine,type,output_dir,file_count,total_bytes,files:[{name,size}]}` (files capped at 200). Inputs: `output_dir` (required; must not exist or be an empty dir), `max_total_bytes` (500 MB), `max_entries` (10000), `max_ratio` (200), `only` (comma list of exact names; no wildcards).

## Limits and safety
1. Runs the `archive.ls` analysis; any traversal, absolute path, device file, escaping or unknown-target link, write-through-symlink, duplicate name, encrypted entry, or limit breach returns `unsafe_input` before anything is written. With `only`, structural checks cover the whole archive and size/count/ratio checks the selection.
2. `7z x -o<dir> -y -bd -spd -- archive [names]` (argv only, no shell, no password switch, wildcards off, 120 s timeout).
3. Post-verify: lstat walk of the output; every entry's realpath must be inside the output dir, symlinks must resolve inside, no special files, totals within limits. On failure the output dir is deleted (contents only, if it pre-existed) and `unsafe_input` returned.
Observation: 7z recreates symlinks by default (it rewrote an absolute target to a path inside the output dir), so the post-verify is not decorative. Not covered: archives whose headers understate real sizes can write beyond `max_total_bytes` before the post-check removes them (timeout bounds this); `.tar.gz` yields a `.tar` (a warning says to extract again).

## Verified vs unverified
Real 7z 23.01. Refused with no output dir created and no stray files in the parent: traversal (`../evil.txt`), absolute path, symlink to `/etc`, symlink to `../..`, write through symlink, hardlink to `/etc/passwd`, char device, duplicate names, zip symlink, 200 MB zero zip (ratio; test takes about 3.5 s, mostly zip compressing), and a size-cap refusal. Benign zip and tar (in-tree symlink) extract and verify; `only` works. The post-verify rejection is unit-tested directly on a hand-built tree (escaping symlink), not via a real extraction, because pre-analysis refuses first. Not tested: rar/7z formats, bsdtar.

## Measured
Not a token tool; no baseline. Results above are pass/fail checks.
