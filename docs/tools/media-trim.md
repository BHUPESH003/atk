# media.trim

## Problem
ffmpeg flag order is a documented gotcha ([rendi skill](https://skillsmp.com/skills/rendi-api-ffmpeg-llm-skills-ffmpeg-command-skill-md)) and agents report success on broken output ([DEV write-up](https://dev.to/wcamon/why-ai-agents-cant-fix-video-sync-issues-yet-a-surgeons-midnight-debugging-session-4j5k)). This tool never reports success without checking the output.

## Engine and licence
ffmpeg + ffprobe, subprocess only (LGPL, or GPL by build flags).

## Usage
`atk media trim --path v.mp4 --output t.mp4 --start 2 --end 00:00:05` (real, trimmed):
```json
{"mode":"reencode","start":2,"requested_duration":3,"measured_duration":3,"tolerance_s":0.25,"verified":true,"has_video":true,"has_audio":true}
```
`start` default 0; exactly one of `end` or `duration`; times are seconds or `[HH:]MM:SS(.ms)` (strict; anything else is `bad_input`). `mode` reencode (default, frame-accurate) or copy (no re-encode; start snaps to the previous keyframe, warned). End beyond the media duration is clipped with a warning; start at or beyond the duration, or end <= start, is `bad_input`.
Args are a fixed whitelist built in code (`-ss` before `-i`, `-t`, `-map 0:v? -map 0:a?`, optional `-c copy`); no user flags pass through. Subtitle/data streams are dropped.

## Verification
After writing, ffprobe must show: readable output, video present if the input had video, audio present if the input had audio, and duration within tolerance of the requested length: 0.25 s for reencode, max(2 s, 10%) for copy (wide because the keyframe interval is unknown). Otherwise the output is deleted and `tool_failed` returns measured vs expected values. The tolerances are my choice, not measured across many codecs.

## Limits and safety
`output` required, must not exist, must differ from input, extension must be one of mp4 mkv mov webm mp3 m4a wav flac ogg opus aac. Timeout 600 s. `-protocol_whitelist file`. Reencode uses ffmpeg's default codecs for the container.

## Verified vs unverified
Real ffmpeg 6.1: video+audio mp4 (reencode, mkv via duration, copy), audio-only wav (to wav and mp3), range errors, clipping. The verification logic is also tested with deliberately wrong expectations on canned summaries (a real broken ffmpeg output was not produced). Copy mode precision on real long-GOP files is not measured.

## Measured
Not measured against a baseline.
