# media.probe

## Problem
Raw `ffprobe -show_streams` output is long and agents misread it (e.g. missing duration, variable frame rate). Evidence is inference (grade C). This tool is also the base for media.frames and media.trim verification.

## Engine and licence
ffprobe (FFmpeg), subprocess only; LGPL, GPL if built with --enable-gpl.

## Usage
`atk media probe --path v.mp4` (real, trimmed):
```json
{"container":"mov,mp4,m4a,3gp,3g2,mj2","duration":10,"bit_rate":112001,"size":140002,"has_video":true,"has_audio":true,"has_cover_art":false,"stream_count":2,"streams":[{"index":0,"type":"video","codec":"h264","width":320,"height":240,"fps":25},{"index":1,"type":"audio","codec":"aac","sample_rate":44100,"channels":1}],"chapters":0}
```
Warnings: variable frame rate (r_frame_rate vs avg_frame_rate differ >1%), missing duration, no streams. Attached cover art is flagged and not counted as video.

## Limits and safety
At most 50 streams listed (`truncated` set). ffprobe output capped at 5 MB, timeout 30 s, `-protocol_whitelist file` so a hostile playlist cannot open network URLs. Non-media files: `unsupported`.

## Verified vs unverified
Real: ffmpeg-generated mp4 (video+audio) and wav. VFR warning, cover art, 50-stream cap tested on canned ffprobe JSON only. Exotic containers untested.

## Measured
Not measured against raw ffprobe output (no token comparison run).
