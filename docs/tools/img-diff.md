# img.diff

## Problem
Agents asked "did this screenshot/render change?" eyeball two images or burn tokens describing both. A numeric SSIM/PSNR is bounded and checkable. Evidence for the failure is inference (grade C); no benchmark run.

## Engine and licence
ffmpeg `ssim` and `psnr` filters, subprocess only (LGPL, or GPL when built with --enable-gpl).

## Usage
`atk img diff --a big.jpg --b fit.jpg` (real, trimmed; b was scaled to a):
```json
{"identical":false,"similar":true,"threshold":0.98,"ssim":{"y":0.987204,"u":0.985158,"v":0.980496,"all":0.984286},"psnr":{"y":37.92,"u":37.53,"v":34.59,"average":36.41,"infinite":false},"a":{"width":4000,"height":3000},"b":{"width":1568,"height":1176}}
```
`identical` is byte equality; `similar` is SSIM(All) >= threshold (default 0.98). Identical pixels give PSNR `infinite:true` (average null in JSON). Optional `diff_image` (.png/.jpg, must not exist) writes ffmpeg `blend=all_mode=difference`. Both inputs are converted to yuv444p so Y/U/V are comparable.

## Limits and safety
Files up to 100 MB; formats as understood by the built-in header parser (PNG, JPEG, GIF, WebP, BMP). Dimension mismatch: b is scaled to a with a warning (scores approximate). EXIF orientation is not applied to either image. ffmpeg input limited to the `file` protocol.

## Verified vs unverified
Real ffmpeg 6.1: identical, different (testsrc vs testsrc2), scaled, diff image written. Stderr parsing also tested against canned strings (incl. `inf`). Other ffmpeg versions' log format is untested.

## Measured
Not measured against a baseline. SSIM/PSNR are generic similarity numbers, not perceptual or semantic guarantees.
