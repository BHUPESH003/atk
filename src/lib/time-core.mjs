// Offset resolution by probing Intl at candidate UTC instants. Never does Date arithmetic on local components
// to find an offset (Date.UTC on components is only used to turn a wall time into a number to subtract from).
const fmts = new Map();
const fmt = (zone, extra) => {
  const k = zone + (extra ? '|' + extra : '');
  if (!fmts.has(k)) fmts.set(k, new Intl.DateTimeFormat('en-US', extra
    ? { timeZone: zone, timeZoneName: 'short' }
    : { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  return fmts.get(k);
};
export const validZone = (z) => { if (typeof z !== 'string' || !z) return false; try { fmt(z); return true; } catch { return false; } };

export function wall(zone, ms) { // local wall components at an instant
  const o = {};
  for (const p of fmt(zone).formatToParts(ms)) if (p.type !== 'literal') o[p.type] = +p.value;
  return { y: o.year, mo: o.month, d: o.day, h: o.hour % 24, mi: o.minute, s: o.second };
}
export const utcMs = (w, ms = 0) => { const d = new Date(0); d.setUTCFullYear(w.y, w.mo - 1, w.d); d.setUTCHours(w.h, w.mi, w.s, ms); return d.getTime(); };
// UTC offset in seconds at instant ms (east positive)
export const offsetAt = (zone, ms) => (utcMs(wall(zone, ms)) - Math.floor(ms / 1000) * 1000) / 1000;

export const fmtOffset = (sec) => {
  const a = Math.abs(sec), h = String(Math.floor(a / 3600)).padStart(2, '0'), m = String(Math.floor(a % 3600 / 60)).padStart(2, '0'), s = a % 60;
  return (sec < 0 ? '-' : '+') + h + ':' + m + (s ? ':' + String(s).padStart(2, '0') : '');
};
const p2 = (n) => String(n).padStart(2, '0');
export function isoLocal(zone, ms) {
  const w = wall(zone, ms), frac = ((ms % 1000) + 1000) % 1000;
  return `${String(w.y).padStart(4, '0')}-${p2(w.mo)}-${p2(w.d)}T${p2(w.h)}:${p2(w.mi)}:${p2(w.s)}${frac ? '.' + String(frac).padStart(3, '0') : ''}`;
}
export const abbrev = (zone, ms) => fmt(zone, 'abbr').formatToParts(ms).find((p) => p.type === 'timeZoneName')?.value ?? null;
// DST heuristic: offset greater than the smaller of the Jan-1 / Jul-1 offsets of that year (so Dublin summer = DST).
export function isDst(zone, ms) {
  const y = wall(zone, ms).y;
  const std = Math.min(offsetAt(zone, Date.UTC(y, 0, 1)), offsetAt(zone, Date.UTC(y, 6, 1)));
  return offsetAt(zone, ms) > std;
}

// Resolve a local wall time (L = wall time expressed as UTC ms) in zone.
export function resolveLocal(zone, L) {
  const offs = new Set();
  for (let k = -144; k <= 144; k++) offs.add(offsetAt(zone, L + k * 900_000)); // +-36 h, 15 min
  const valid = [];
  for (const o of offs) { const t = L - o * 1000; if (offsetAt(zone, t) === o) valid.push({ t, o }); }
  valid.sort((a, b) => a.t - b.t);
  if (valid.length === 1) return { kind: 'normal', instants: valid };
  if (valid.length >= 2) return { kind: 'ambiguous', instants: [valid[0], valid[valid.length - 1]] };
  // gap: find (lo,hi) with the wall time skipped by the transition
  for (const lo of offs) for (const hi of offs) {
    if (hi <= lo) continue;
    const t1 = L - hi * 1000, t2 = L - lo * 1000;
    if (offsetAt(zone, t1) !== lo || offsetAt(zone, t2) !== hi) continue;
    let a = t1, b = t2; // first ms with offset hi
    while (b - a > 1) { const m = Math.floor((a + b) / 2); if (offsetAt(zone, m) === hi) b = m; else a = m; }
    return { kind: 'gap', before: lo, after: hi, transition: b, shifted: { t: t2, o: hi }, earlier: { t: t1, o: lo } };
  }
  return { kind: 'unresolved', instants: [] };
}

// Calendar difference of wall times A <= B (both as local-as-UTC ms): years, months, days, h, m, s.
export function calendarDiff(A, B) {
  const addMonths = (ms, n) => {
    const d = new Date(ms), day = d.getUTCDate();
    d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
    return d.getTime();
  };
  let months = (new Date(B).getUTCFullYear() - new Date(A).getUTCFullYear()) * 12 + new Date(B).getUTCMonth() - new Date(A).getUTCMonth();
  while (months > 0 && addMonths(A, months) > B) months--;
  const rem = B - addMonths(A, months);
  return { years: Math.floor(months / 12), months: months % 12, days: Math.floor(rem / 86400000), hours: Math.floor(rem % 86400000 / 3600000), minutes: Math.floor(rem % 3600000 / 60000), seconds: Math.floor(rem % 60000 / 1000) };
}
