// DST-aware time conversion. Pure Node + Intl; results depend on the tz database bundled in this Node build.
import { ok, fail } from '../lib/run.mjs';
import { validZone, offsetAt, fmtOffset, isoLocal, abbrev, isDst, resolveLocal, calendarDiff, utcMs, wall as w } from '../lib/time-core.mjs';

export const meta = {
  id: 'exact.time',
  summary: 'Exact timezone conversion with DST gap/ambiguity detection (resolve nonexistent or repeated local times), elapsed vs calendar difference between zoned datetimes, now; IANA zones',
  input: {
    op: { type: 'string', description: 'convert | resolve | diff | now' },
    time: { type: 'string', description: 'ISO 8601 with offset/Z, or local wall time like 2026-03-08T02:30:00 (then zone is required)' },
    zone: { type: 'string', description: 'IANA zone of `time` when it is a local wall time (e.g. America/New_York)' },
    to: { type: 'string', description: 'convert/now: comma-separated IANA target zones (default UTC)' },
    time2: { type: 'string', description: 'diff: second datetime' },
    zone2: { type: 'string', description: 'diff: zone of time2 (default: zone)' },
    disambiguation: { type: 'string', description: 'earlier | later | reject (default) for gap/ambiguous local times in convert/diff; alias: fold' },
  },
};

const LOCAL = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,9}))?)?$/;
const bad = (m) => fail('bad_input', m);

function parse(str, zone, label) {
  if (typeof str !== 'string' || !str.trim()) return { err: bad(`${label} is required`) };
  str = str.trim();
  const o = str.match(/^(.*[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?)\s*(Z|[+-]\d\d(?::?\d\d)?)$/i);
  const core = o ? o[1] : str;
  const m = core.match(LOCAL);
  if (!m) return { err: bad(`${label} is not ISO 8601 (YYYY-MM-DDTHH:MM[:SS[.fff]][Z|+HH:MM]): ${str}`) };
  const w = { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5], s: +(m[6] ?? 0) };
  const ms = Math.floor(+('0.' + (m[7] ?? '0')) * 1000);
  const L = utcMs(w, ms);
  const back = new Date(L);
  if (back.getUTCFullYear() !== w.y || back.getUTCMonth() + 1 !== w.mo || back.getUTCDate() !== w.d || w.h > 23 || w.mi > 59 || w.s > 59)
    return { err: bad(`${label} is not a valid calendar date/time: ${str}`) };
  if (w.y < 1000) return { err: bad(`${label}: years before 1000 unsupported`) };
  if (o) {
    const t = o[2].toUpperCase();
    const sec = t === 'Z' ? 0 : (t[0] === '-' ? -1 : 1) * (+t.slice(1, 3) * 3600 + +(t.replace(':', '').slice(3, 5) || 0) * 60);
    return { kind: 'instant', t: L - sec * 1000, offset: sec };
  }
  if (!zone) return { err: bad(`${label} has no offset, so a zone is required`) };
  return { kind: 'local', L };
}

function describe(zone, t) {
  const off = offsetAt(zone, t);
  return { zone, local: isoLocal(zone, t) + fmtOffset(off), offset: fmtOffset(off), offset_seconds: off, abbreviation: abbrev(zone, t), is_dst: isDst(zone, t) };
}
const iso = (t) => new Date(t).toISOString();

// Turn a parsed time into an instant (ms). Returns {t} | {err} | {t, note}.
function toInstant(p, zone, dis, label) {
  if (p.kind === 'instant') return { t: p.t };
  const r = resolveLocal(zone, p.L);
  if (r.kind === 'normal') return { t: r.instants[0].t };
  if (dis === 'reject') return { err: fail('bad_input', `${label} ${isoLocal('UTC', p.L)} is ${r.kind === 'gap' ? 'nonexistent (DST gap)' : 'ambiguous (DST fold)'} in ${zone}; use op=resolve to see the options, or set disambiguation=earlier|later`, { kind: r.kind }) };
  if (r.kind === 'ambiguous') return { t: (dis === 'earlier' ? r.instants[0] : r.instants[1]).t, note: `${label} was ambiguous; used the ${dis} instant` };
  if (r.kind === 'gap') return { t: (dis === 'earlier' ? r.earlier : r.shifted).t, note: `${label} was in a DST gap; used the ${dis} mapping` };
  return { err: fail('tool_failed', 'could not resolve local time') };
}

export async function run(input = {}) {
  const op = input.op;
  const dis = (input.disambiguation ?? input.fold ?? 'reject').toString().toLowerCase();
  if (!['earlier', 'later', 'reject'].includes(dis)) return bad('disambiguation must be earlier|later|reject');
  const tz = { tzdata: process.versions.tz ?? 'unknown', icu: process.versions.icu ?? 'unknown', node: process.version, note: 'results depend on the tz database bundled in this Node build' };
  const zones = (s) => String(s ?? 'UTC').split(',').map((z) => z.trim()).filter(Boolean);
  for (const [k, v] of [['zone', input.zone], ['zone2', input.zone2]]) if (v && !validZone(v)) return bad(`invalid IANA zone in ${k}: ${v}`);
  const warnings = [];

  if (op === 'now') {
    const t = Date.now();
    const to = zones(input.to);
    for (const z of to) if (!validZone(z)) return bad(`invalid IANA zone in to: ${z}`);
    return ok({ non_deterministic: true, label: 'current wall-clock instant, differs on every call', instant_utc: iso(t), epoch_ms: t, results: to.map((z) => describe(z, t)), tz }, { warnings });
  }
  if (op === 'resolve') {
    if (!input.zone) return bad('zone is required for resolve');
    const p = parse(input.time, input.zone, 'time');
    if (p.err) return p.err;
    const zone = input.zone;
    if (p.kind === 'instant') return ok({ kind: 'instant', instant_utc: iso(p.t), in_zone: describe(zone, p.t), offset_matches_zone: offsetAt(zone, p.t) === p.offset, tz });
    const r = resolveLocal(zone, p.L);
    const wallStr = isoLocal('UTC', p.L);
    const base = { zone, wall_time: wallStr, kind: r.kind, tz };
    if (r.kind === 'normal') return ok({ ...base, instant_utc: iso(r.instants[0].t), offset: fmtOffset(r.instants[0].o), result: describe(zone, r.instants[0].t) });
    if (r.kind === 'ambiguous') {
      const [a, b] = r.instants;
      return ok({ ...base, message: 'wall time occurs twice (clocks go back)', offset_before: fmtOffset(a.o), offset_after: fmtOffset(b.o),
        earlier: describe(zone, a.t), later: describe(zone, b.t), earlier_instant_utc: iso(a.t), later_instant_utc: iso(b.t) });
    }
    if (r.kind === 'gap') {
      return ok({ ...base, message: 'wall time does not exist (clocks jump forward)', offset_before: fmtOffset(r.before), offset_after: fmtOffset(r.after),
        transition_instant_utc: iso(r.transition),
        shifted_forward: describe(zone, r.shifted.t), shifted_forward_note: 'same offset as before the jump, so the wall time slides forward by the gap length (JS/Temporal "compatible")',
        earlier_mapping: describe(zone, r.earlier.t),
        last_valid_before: describe(zone, r.transition - 1000), first_valid_after: describe(zone, r.transition) });
    }
    return fail('tool_failed', 'could not resolve local time in this zone');
  }
  if (op === 'convert') {
    const p = parse(input.time, input.zone, 'time');
    if (p.err) return p.err;
    const to = zones(input.to);
    for (const z of to) if (!validZone(z)) return bad(`invalid IANA zone in to: ${z}`);
    const i = toInstant(p, input.zone, dis, 'time');
    if (i.err) return i.err;
    if (i.note) warnings.push(i.note);
    return ok({ instant_utc: iso(i.t), epoch_ms: i.t, source: input.zone ? describe(input.zone, i.t) : undefined, results: to.map((z) => describe(z, i.t)), tz }, { warnings });
  }
  if (op === 'diff') {
    const zone2 = input.zone2 ?? input.zone;
    const p1 = parse(input.time, input.zone, 'time'), p2 = parse(input.time2, zone2, 'time2');
    if (p1.err) return p1.err;
    if (p2.err) return p2.err;
    const a = toInstant(p1, input.zone, dis, 'time'), b = toInstant(p2, zone2, dis, 'time2');
    if (a.err) return a.err;
    if (b.err) return b.err;
    for (const n of [a.note, b.note]) if (n) warnings.push(n);
    const refZone = input.zone ?? zone2 ?? 'UTC';
    let lo = a.t, hi = b.t, sign = 1;
    if (hi < lo) { [lo, hi] = [hi, lo]; sign = -1; }
    const elapsed = hi - lo, S = Math.floor(elapsed / 1000);
    const wallDelta = utcMs(w(refZone, hi)) - utcMs(w(refZone, lo));
    const cal = calendarDiff(utcMs(w(refZone, lo)), utcMs(w(refZone, hi)));
    const out = {
      negative: sign < 0,
      elapsed: { ms: sign * elapsed, hours: sign * elapsed / 3600000, hms: `${Math.floor(S / 3600)}h ${Math.floor(S % 3600 / 60)}m ${S % 60}s` },
      calendar: { ...cal, zone: refZone, note: `calendar fields computed on wall-clock times in ${refZone}` },
      wall_clock_delta_ms: sign * wallDelta,
      tz,
    };
    if (wallDelta !== elapsed) {
      out.dst_note = `wall-clock difference (${wallDelta / 3600000} h) differs from real elapsed time (${elapsed / 3600000} h) by ${(wallDelta - elapsed) / 3600000} h because the UTC offset changed in ${refZone}; "1 day" is not always 24 h`;
    }
    return ok(out, { warnings });
  }
  return bad('op must be one of convert | resolve | diff | now');
}
