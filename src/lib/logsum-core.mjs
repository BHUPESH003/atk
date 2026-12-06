// Streaming log summariser core. Memory is bounded: capped maps, ring buffer for the tail, 4000-char line cap.
const LINE_CAP = 4000;
const MASKS = [
  [/\x1b\[[0-9;]*[A-Za-z]/g, ''],
  [/\b\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?/g, '<TS>'],
  [/\b\d\d:\d\d:\d\d(?:[.,]\d+)?\b/g, '<TIME>'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<UUID>'],
  [/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '<IP>'],
  [/\b0x[0-9a-f]+\b/gi, '<HEX>'],
  [/\b[0-9a-f]{8,}\b/gi, '<HEX>'],
  [/(?<=\/)(?=[\w-]{8,}(?=[\/\s]|$))(?=[\w-]*\d)(?=[\w-]*[a-zA-Z])[\w-]+/g, '<ID>'], // variable path segments
  [/\b\d+(?:\.\d+)?\b/g, '<N>'],
];
export function tmpl(s) { for (const [re, to] of MASKS) s = s.replace(re, to); return s.trim(); }

const ERR = /\b(errors?|fatal|exception|traceback|panic|critical|segfault|failed|failure)\b/i;
const WARN = /\b(warn|warning|warnings|deprecated)\b/i;
const EXIT = /\bexit(?:ed)?(?:\s+with)?\s+(?:code|status)\s*[:=]?\s*(-?\d+)\b|\bexit(?:\s+code|\s+status)?\s*[:=]\s*(-?\d+)\b|\bexited\s+(-?\d+)\b/i;
const MAP_CAP = 50_000;

export function summariser({ head = 15, tail = 25, maxErrors = 50, maxGroups = 20 } = {}) {
  let n = 0, longLines = 0, prev = '';
  const H = [], T = [];
  const exact = new Map(), tm = new Map(), errs = new Map(), warns = new Map();
  let exactOverflow = false, tmOverflow = false, errTotal = 0, warnTotal = 0, errOverflow = 0;
  const traces = []; let traceTotal = 0, cur = null, exitHint = null;
  const trunc = (s, k = 300) => (s.length > k ? s.slice(0, k) + '...' : s);
  const closeTrace = () => { if (cur) { traceTotal++; if (traces.length < 5) traces.push(cur); cur = null; } };
  function bump(map, key, line, text, cap) {
    const e = map.get(key);
    if (e) e.count++;
    else if (map.size < cap) map.set(key, { count: 1, first_line: line, text });
    else return false;
    return true;
  }
  return {
    feed(raw) {
      n++;
      let line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      if (line.length > LINE_CAP) { line = line.slice(0, LINE_CAP); longLines++; }
      if (H.length < head) H.push({ line: n, text: trunc(line, 500) });
      T.push({ line: n, text: trunc(line, 500) }); if (T.length > tail) T.shift();
      if (!bump(exact, line, n, trunc(line, 500), MAP_CAP)) exactOverflow = true;
      const tk = tmpl(line);
      if (tk) { const e = tm.get(tk); if (e) e.count++; else if (tm.size < MAP_CAP) tm.set(tk, { count: 1, first_line: n, text: trunc(line, 300) }); else tmOverflow = true; }
      // stack traces
      if (/^Traceback \(most recent call last\)/.test(line)) { closeTrace(); cur = { kind: 'python', start_line: n, frames: 0, message: null }; }
      else if (cur?.kind === 'python') {
        if (/^\s+File /.test(line)) { cur.frames++; cur.first_frame ??= trunc(line.trim()); cur.last_frame = trunc(line.trim()); }
        else if (!/^\s/.test(line)) { cur.message = trunc(line); closeTrace(); }
      } else if (/^\s+at\s+\S/.test(line)) {
        if (cur?.kind !== 'frames') { closeTrace(); cur = { kind: 'frames', start_line: n, header: trunc(prev), frames: 0 }; }
        cur.frames++; cur.first_frame ??= trunc(line.trim()); cur.last_frame = trunc(line.trim());
      } else if (cur?.kind === 'frames') closeTrace();
      if (ERR.test(line)) { errTotal++; if (!bump(errs, tk, n, trunc(line), MAP_CAP)) errOverflow++; }
      else if (WARN.test(line)) { warnTotal++; bump(warns, tk, n, trunc(line), 5000); }
      const x = line.match(EXIT);
      if (x) exitHint = { line: n, code: +(x[1] ?? x[2] ?? x[3]), text: trunc(line) };
      prev = line;
    },
    finish({ bytes, source }) {
      closeTrace();
      const byLine = (a, b) => a.first_line - b.first_line;
      const listed = (m, k) => [...m.values()].sort(byLine).slice(0, k).map((e) => ({ line: e.first_line, count: e.count, text: e.text }));
      const top = (m, k) => [...m.values()].filter((e) => e.count > 1).sort((a, b) => b.count - a.count || a.first_line - b.first_line).slice(0, k);
      const overlap = n <= head + tail;
      return {
        source, lines: n, bytes, unique_lines: exact.size, unique_lines_capped: exactOverflow || undefined, long_lines_truncated: longLines || undefined,
        head: overlap ? [...H, ...T.filter((t) => t.line > H.length)] : H,
        tail: overlap ? [] : T.filter((t) => t.line > H.length),
        errors: { total_lines: errTotal, distinct_messages: errs.size + errOverflow, listed: listed(errs, maxErrors), note: 'messages are grouped after masking numbers/ids; text and line are the first occurrence; list is ordered by first line and the first error is always included' },
        warnings: { total_lines: warnTotal, distinct_messages: warns.size, listed: listed(warns, maxGroups) },
        stack_traces: { total: traceTotal, listed: traces },
        repeated_lines: top(exact, maxGroups).map((e) => ({ count: e.count, first_line: e.first_line, text: e.text })),
        template_groups: top(tm, maxGroups).map((e) => ({ count: e.count, first_line: e.first_line, example: e.text })),
        distinct_templates: tm.size, distinct_templates_capped: tmOverflow || undefined,
        exit_hint: exitHint ?? undefined,
      };
    },
  };
}

// Shrink the data until compact JSON fits maxChars. Errors are never dropped, only their text shortened.
export function fit(data, maxChars) {
  const size = () => JSON.stringify(data).length;
  const omitted = {};
  const arrs = [['template_groups', data], ['repeated_lines', data], ['listed', data.warnings], ['listed', data.stack_traces], ['tail', data], ['head', data]];
  for (const [k, o] of arrs) {
    const before = o[k].length;
    while (size() > maxChars && o[k].length > 0) o[k].length = o[k].length > 1 ? Math.floor(o[k].length / 2) : 0;
    if (o[k].length < before) omitted[o === data ? k : (o === data.warnings ? 'warnings' : 'stack_traces')] = before - o[k].length;
  }
  if (size() > maxChars) for (const e of data.errors.listed) e.text = e.text.slice(0, 120);
  const errorsExceedCap = size() > maxChars;
  return { omitted, errorsExceedCap };
}
