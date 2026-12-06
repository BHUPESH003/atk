// ffprobe, trimmed to what an agent needs.
import { ok, fail, inputFile } from '../lib/run.mjs';
import { ffprobeJson, summarize } from '../lib/media-ffprobe.mjs';

export const meta = {
  id: 'media.probe',
  summary: 'Probe an audio/video file: container, duration, bitrate, streams (codec, resolution, fps, channels, language), chapters, warnings',
  input: { path: { type: 'string', description: 'Media file' } },
  needs: [{ bin: 'ffprobe', hint: 'apt install ffmpeg', license: 'LGPL (GPL if built with --enable-gpl), subprocess only' }],
};

export async function run({ path }) {
  const f = inputFile(path);
  if (f.error) return f.error;
  const r = await ffprobeJson(f.path);
  if (r.err) return r.err;
  const { data, warnings, truncated } = summarize(r.json, 50);
  if (truncated) warnings.push(`only the first 50 of ${data.stream_count} streams are listed`);
  return ok(data, { warnings, truncated });
}
