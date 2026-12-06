# archive.ls

## Problem
Archives from strangers can carry path traversal, absolute paths, hostile links and bombs (CVE-2025-4517, Python tarfile filter escape; `docs/REPORT.md` row 8, evidence grade B, no agent-failure data found). This lists contents and judges extractability without extracting anything.

## Engine and licence
7-Zip `7z l -slt` (LGPL, unRAR restriction; subprocess only; `docs/research/licence_verification.md`). The spec's preferred `bsdtar` backend is NOT implemented (not installed here, nothing to test against); 7z only.

## Usage
`atk archive ls --path t.tar` on a tar holding a file and a symlink to /etc/passwd returns (trimmed): `{"engine":"7z","type":"tar","entry_count":3,"total_uncompressed_bytes":14,"max_ratio":0,"symlink_count":1,"safe_to_extract":false,"reasons":["symlink_escape: d/lnk -> /etc/passwd"],"entries":[{"name":"d/lnk","is_symlink":true,"link_target":"/etc/passwd",...}]}`

Entries: name, size, packed_size, is_dir, is_symlink, mtime, link_target. Analysis covers all entries even when the list is capped (`max_entries`, default 200).

## Limits and safety
Flags: absolute paths (incl. `C:`), `..` segments, control chars in names, duplicate names, symlinks (unsafe if absolute, containing `..`, or target unknown), hardlinks escaping, device/fifo/socket files, writes through a symlink entry, encrypted entries, entry count > 10000, total > 500 MB, ratio > 200 (max of per-entry and total/archive size). Limitations: zip symlink targets are not printed by 7z, so any zip symlink is treated as unsafe; `.tar.gz` lists as one inner `.tar`; solid 7z has no per-entry packed size (total ratio still checked); sizes come from archive headers and can lie. Nothing is executed or written.

## Verified vs unverified
Real 7z 23.01: zip and tar generated with `zip`/`tar`/`7z`, hand-built malicious tars (traversal, absolute, escaping and `../..` symlink, write-through symlink, hardlink to /etc/passwd, char device, duplicate names), real zip symlink, 200 MB zip bomb. Canned `7z -slt` fixtures for parsing. Not tested: rar, 7z-format archives, encrypted archives for real, bsdtar.

## Measured
Not a token-saving tool; no baseline comparison. All malicious cases above were flagged `safe_to_extract: false`.
