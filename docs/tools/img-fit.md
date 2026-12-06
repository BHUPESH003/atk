# img.fit

## Problem
Images over 2000 px per side break many-image requests ([#21900](https://claudeissues.com/issue/21900-bug-anthropic-api-error-image-dimensions-exceed-max-size-for-many-image-requests)) and can poison later image handling in a session ([#66141](https://claudeissues.com/issue/66141-oversized-image-2000px-poisons-all-later-image-processing-in-a-session-misleadin)). Limits cited: Anthropic vision docs (https://platform.claude.com/docs/en/build-with-claude/vision), as quoted in docs/REPORT.md: at most 2000 px per side when a request has more than 20 images. The 5 MB per-image cap, the width*height/750 token approximation and the ~1568 px downscale threshold come from the task brief / my recollection of those docs and were NOT re-fetched or re-verified in this session.

## Engine and licence
First available of: libvips (`vips thumbnail`, LGPL-2.1), ImageMagick (`magick`, ImageMagick licence, permissive), ffmpeg (LGPL, or GPL if built with --enable-gpl). All subprocess-only and optional; the result names the `engine` used (licence_verification.md). `missing_dependency` only if none exist.

## Usage
`atk img fit --path big.jpg --output fit.jpg` (real, trimmed, engine ffmpeg):
```json
{"engine":"ffmpeg","format":"jpeg","quality":85,"attempts_used":1,"before":{"width":4000,"height":3000,"bytes":247061,"est_tokens":16000},"after":{"width":1568,"height":1176,"bytes":48747,"est_tokens":2459},"metadata_stripped":true,"verified":true}
```
Inputs: `max_side` (1568), `max_bytes` (4,500,000), `format` auto|jpeg|png|webp (auto keeps the input format; GIF/BMP become PNG), `quality` (85), `keep_metadata` (false = EXIF/GPS stripped). Never upscales. If the file is still over max_bytes it retries up to 4 attempts with lower quality (-15 each, floor 10); lossless PNG in auto mode falls back to JPEG (WebP if it has alpha). A final warning says if the size target was still not met.

## Limits and safety
`output` is required, must not exist, must differ from the input (also by symlink/realpath); the input is never modified. Output is re-read with the same header parser: dimensions must be <= max_side or the file is deleted and `tool_failed` returned. Animated input: first frame only (warning). Alpha is dropped for JPEG (warning). If the input had a 90-degree EXIF orientation and the engine did not rotate, a warning says so (metadata is stripped, so the tag would be lost). The ffmpeg engine cannot reliably keep EXIF with keep_metadata (warning). magick is skipped for paths containing brackets (ImageMagick frame syntax). ffmpeg input is limited to the `file` protocol.

## Verified vs unverified
Real (ffmpeg engine only): 4000x3000 JPEG resize, size ladder, PNG->JPEG fallback, WebP output, GPS removal (parsed with img.exif logic on the output), and EXIF orientation 6 (ffmpeg 6.1 autorotated a 400x200 fixture to portrait). **vips and magick are not installed here: their argument lists are only unit-tested as canned strings and were never executed.** Their autorotate behaviour is unverified (vips thumbnail and `-auto-orient` are documented to apply it).

## Measured
Real run, synthetic ffmpeg `testsrc` 4000x3000 JPEG: 247,061 B -> 1568x1176, 48,747 B; est. tokens 16,000 -> 2,459 (width*height/750, estimate). testsrc is a flat synthetic pattern, so byte numbers are far smaller than for a real photo and not representative. This measures size, not model accuracy: nothing here shows the model reads the smaller image as well.

## Verified in the Docker image (2026-12-06)

In the Docker image the `vips` engine ran for real: a 4000x3000 testsrc JPEG (247,061 B) became 1568x1176 at 85,520 B with `verified: true` and metadata stripped (est. tokens 16000 to 2459). The ffmpeg engine produced 48,747 B for the same input on the host, so byte sizes differ by engine and are not comparable. The `magick` path remains unrun (Debian ships ImageMagick 6 with `convert`, not `magick`).
