# img.info

## Problem
Images over 2000 px per side break many-image requests ([claude-code #21900](https://claudeissues.com/issue/21900-bug-anthropic-api-error-image-dimensions-exceed-max-size-for-many-image-requests)) and one report says an oversized image poisons the rest of the session ([#66141](https://claudeissues.com/issue/66141-oversized-image-2000px-poisons-all-later-image-processing-in-a-session-misleadin)). Agents have no cheap way to check size before attaching. Limits cited: Anthropic vision docs (https://platform.claude.com/docs/en/build-with-claude/vision), as quoted in docs/REPORT.md: at most 2000 px per side when a request has more than 20 images. The 5 MB per-image cap, the width*height/750 token approximation and the ~1568 px downscale threshold come from the task brief / my recollection of those docs and were NOT re-fetched or re-verified in this session.

## Engine and licence
None: pure Node header parsing (PNG, JPEG, GIF, WebP VP8/VP8L/VP8X, BMP). No dependency, no licence issue.

## Usage
`atk img info --path big.jpg` (real, trimmed):
```json
{"format":"jpeg","width":4000,"height":3000,"components":3,"progressive":false,"has_jfif":true,"has_exif":false,"bytes":247061,"oriented_width":4000,"oriented_height":3000,"fits_claude_limits":false,"est_tokens":16000,"recommend":"run img.fit with max_side=1568"}
```
Also returns bit depth, colour type, interlace and alpha for PNG; orientation for JPEG with EXIF; `animated` for WebP. `fits_claude_limits` = longest oriented side <= 2000 and bytes < 5,000,000 (decimal, deliberately strict). `est_tokens` is an estimate (width*height/750), not a tokenizer result.

## Limits and safety
Reads at most 256 KB of the file (JPEG frame header can sit behind EXIF/ICC). Truncated or corrupt headers return `bad_input`; other file types return `unsupported`. GIF frame count is not read (null). Never executes or decodes pixel data.

## Verified vs unverified
Real: JPEGs made with ffmpeg (incl. a spliced EXIF orientation). Hand-built bytes (not real encoder output): PNG (RGBA, palette+tRNS, RGB), GIF, WebP VP8X/VP8L/VP8, BMP, and truncated/corrupt cases. Real-world WebP/GIF files from other encoders are untested. Progressive JPEG flag is only tested as false.

## Measured
Not measured against a shell baseline (no equivalent single shell command without ImageMagick/exiftool, which are not installed here).
