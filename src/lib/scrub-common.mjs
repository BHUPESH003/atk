// Shared helpers for the scrub.* tools. Rule: no function here ever returns a full secret/PII value.
import { readFileSync } from 'node:fs';

// First 2 chars + length; values shorter than 8 reveal no characters at all.
export function mask(value) {
  const cp = [...String(value)];
  return cp.length < 8 ? `[len=${cp.length}]` : `${cp.slice(0, 2).join('')}***[len=${cp.length}]`;
}

// Replace [start,end) spans (offsets into the string) with label(span); overlapping spans are merged.
export function redactSpans(text, spans, label) {
  const s = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
  let out = '', pos = 0;
  for (const sp of s) {
    if (sp.end <= pos) continue;
    out += text.slice(pos, Math.max(pos, sp.start)) + label(sp);
    pos = sp.end;
  }
  return out + text.slice(pos);
}

// Backend stderr passthrough: drop anything that looks like a token (20+ key-ish chars), cap length.
export const safeStderr = (s, n = 800) =>
  String(s ?? '').replace(/[A-Za-z0-9+/=_\-.]{20,}/g, '[REDACTED-LONGTOKEN]').slice(0, n);

export function readTextFile(abs) { return readFileSync(abs, 'utf8'); }
