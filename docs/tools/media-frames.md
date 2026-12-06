# media.frames

## Problem
Agents extract frames with ad-hoc ffmpeg commands: wrong flag order, huge frames, no check the file exists ([flag order](https://skillsmp.com/skills/rendi-api-ffmpeg-llm-skills-ffmpeg-command-skill-md); oversized images break requests, see img.fit).

## Engine and licence
ffmpeg + ffprobe, subprocess only (LGPL, or GPL by build flags). Frame sizes are verified with the pure-Node header parser.

## Usage
`atk media frames --path v.mp4 --output_dir fr --at 1,5 --max_side 160` (real, trimmed):
```json
{"count":2,"frames":[{"time":1,"file":"/.../fr/frame_0001_t1.000.jpg","width":160,"height":120,"bytes":4669},{"time":5,"file":"/.../fr/frame_0002_t5.000.jpg","width":160,"height":120,"bytes":4843}],"skipped":[]}
```
Give `at` (comma seconds) or `every` (seconds). `max_frames` default 12, hard cap 60 (`truncated` set when cut). `max_side` default 1280, no upscaling. `format` jpeg|png. Times past the end are reported in `skipped`, not as frames.
Seek: `-ss` is placed before `-i`, so ffmpeg jumps to the nearest earlier keyframe and then decodes up to the target. That is fast and, because frames are re-encoded, frame-accurate; after `-i` ffmpeg would decode from the start.

## Limits and safety
`output_dir` is required, created, and must be empty unless `overwrite` is true (then same-named frames are replaced; other files untouched). Each frame must exist, be non-empty and parse as an image or it goes to `skipped`; zero frames is `tool_failed`. Audio-only files: `bad_input`. `-protocol_whitelist file`; one ffmpeg process per frame, 60 s timeout each.

## Verified vs unverified
Real ffmpeg 6.1 on a generated 1920x1080 h264 file: at/every, png/jpeg, scaling, cap, past-end, overwrite rules. Not tested: rotated phone video, VFR sources, very long files (seek speed not measured).

## Measured
Not measured against a baseline.
