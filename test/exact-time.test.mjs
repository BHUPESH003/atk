import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { call } from '../src/registry.mjs';

const T = (i) => call('exact.time', i);
const res = async (zone, time) => (await T({ op: 'resolve', zone, time })).data;

test('NY gap and ambiguity', async () => {
  const g = await res('America/New_York', '2026-03-08T02:30:00');
  assert.equal(g.kind, 'gap');
  assert.equal(g.shifted_forward.local, '2026-03-08T03:30:00-04:00');
  assert.equal(g.last_valid_before.local, '2026-03-08T01:59:59-05:00');
  assert.equal(g.first_valid_after.local, '2026-03-08T03:00:00-04:00');
  const a = await res('America/New_York', '2026-11-01T01:30:00');
  assert.equal(a.kind, 'ambiguous');
  assert.equal(a.earlier_instant_utc, '2026-11-01T05:30:00.000Z');
  assert.equal(a.later_instant_utc, '2026-11-01T06:30:00.000Z');
  assert.equal(a.offset_before, '-04:00'); assert.equal(a.offset_after, '-05:00');
});

test('London gap and ambiguity', async () => {
  const g = await res('Europe/London', '2026-03-29T01:30:00');
  assert.equal(g.kind, 'gap'); assert.equal(g.shifted_forward.local, '2026-03-29T02:30:00+01:00');
  const a = await res('Europe/London', '2026-10-25T01:30:00');
  assert.equal(a.kind, 'ambiguous'); assert.equal(a.earlier.abbreviation.includes('BST') || a.earlier.offset === '+01:00', true);
  assert.equal(a.later.offset, '+00:00');
});

test('Lord_Howe half-hour DST, Kolkata, Kathmandu, no-DST zone', async () => {
  // Lord Howe: DST ends first Sunday of April 02:00 -> 01:30 (+11 -> +10:30); wall 01:45 repeats
  const a = await res('Australia/Lord_Howe', '2026-04-05T01:45:00');
  assert.equal(a.kind, 'ambiguous'); assert.equal(a.offset_before, '+11:00'); assert.equal(a.offset_after, '+10:30');
  const g = await res('Australia/Lord_Howe', '2026-10-04T02:15:00'); // starts 02:00 -> 02:30
  assert.equal(g.kind, 'gap'); assert.equal(g.offset_before, '+10:30'); assert.equal(g.offset_after, '+11:00');
  const c = await T({ op: 'convert', time: '2026-06-01T12:00:00Z', to: 'Asia/Kolkata,Asia/Kathmandu,Asia/Tokyo' });
  assert.deepEqual(c.data.results.map((r) => r.offset), ['+05:30', '+05:45', '+09:00']);
  assert.equal(c.data.results[2].is_dst, false);
  assert.equal(c.data.results[0].local, '2026-06-01T17:30:00+05:30');
  assert.equal((await res('Asia/Tokyo', '2026-03-08T02:30:00')).kind, 'normal');
});

test('convert: reject default, earlier/later', async () => {
  const r = await T({ op: 'convert', time: '2026-03-08T02:30:00', zone: 'America/New_York', to: 'UTC' });
  assert.equal(r.error.code, 'bad_input'); assert.equal(r.error.kind, 'gap');
  const e = await T({ op: 'convert', time: '2026-11-01T01:30:00', zone: 'America/New_York', to: 'UTC', disambiguation: 'earlier' });
  assert.equal(e.data.instant_utc, '2026-11-01T05:30:00.000Z');
  const l = await T({ op: 'convert', time: '2026-11-01T01:30:00', zone: 'America/New_York', to: 'UTC', fold: 'later' });
  assert.equal(l.data.instant_utc, '2026-11-01T06:30:00.000Z');
  assert.equal(l.warnings.length, 1);
  const n = await T({ op: 'convert', time: '2026-07-01T09:00:00-04:00', to: 'Europe/London' });
  assert.equal(n.data.results[0].local, '2026-07-01T14:00:00+01:00'); assert.equal(n.data.results[0].is_dst, true);
});

test('diff: 23 h and 25 h days, leap day, year boundary', async () => {
  const d23 = (await T({ op: 'diff', time: '2026-03-08T00:00', zone: 'America/New_York', time2: '2026-03-09T00:00' })).data;
  assert.equal(d23.elapsed.hours, 23); assert.equal(d23.calendar.days, 1); assert.ok(d23.dst_note);
  const d25 = (await T({ op: 'diff', time: '2026-11-01T00:00', zone: 'America/New_York', time2: '2026-11-02T00:00' })).data;
  assert.equal(d25.elapsed.hours, 25); assert.equal(d25.calendar.days, 1);
  const leap = (await T({ op: 'diff', time: '2024-02-29T12:00:00Z', time2: '2025-02-28T12:00:00Z' })).data;
  assert.deepEqual([leap.calendar.years, leap.calendar.months, leap.calendar.days], [1, 0, 0]);
  assert.equal(leap.dst_note, undefined);
  const yb = (await T({ op: 'diff', time: '2025-12-31T23:59:59Z', time2: '2026-01-01T00:00:01Z' })).data;
  assert.equal(yb.elapsed.ms, 2000); assert.equal(yb.calendar.seconds, 2);
  const neg = (await T({ op: 'diff', time: '2026-01-02T00:00:00Z', time2: '2026-01-01T00:00:00Z' })).data;
  assert.equal(neg.negative, true); assert.equal(neg.elapsed.ms, -86400000);
  assert.equal((await T({ op: 'resolve', zone: 'UTC', time: '2024-02-29T10:00:00' })).data.kind, 'normal');
});

test('bad input', async () => {
  for (const i of [{}, { op: 'x' }, { op: 'resolve', time: '2026-01-01T00:00' }, { op: 'resolve', zone: 'Mars/Base', time: '2026-01-01T00:00' },
    { op: 'resolve', zone: 'UTC', time: '2025-02-29T00:00' }, { op: 'convert', time: '2026-01-01T00:00' }, { op: 'convert', time: 'nope', zone: 'UTC' },
    { op: 'convert', time: '2026-01-01T00:00Z', to: 'Nope/Zone' }, { op: 'convert', time: '2026-01-01T00:00Z', disambiguation: 'x' }]) {
    assert.equal((await T(i)).error?.code, 'bad_input', JSON.stringify(i));
  }
});

test('now is labelled non-deterministic', async () => {
  const r = await T({ op: 'now', to: 'Asia/Kolkata' });
  assert.equal(r.data.non_deterministic, true); assert.equal(r.data.results[0].offset, '+05:30');
  assert.ok(r.data.tz.tzdata);
});

test('cross-check against python3 zoneinfo', (t) => {
  if (spawnSync('python3', ['-c', 'import zoneinfo']).status !== 0) return t.skip('python3 zoneinfo missing');
  const cases = [];
  const zones = ['America/New_York', 'Europe/London', 'Australia/Lord_Howe', 'Asia/Kolkata', 'Asia/Kathmandu', 'Europe/Berlin', 'America/Sao_Paulo', 'Pacific/Auckland', 'Pacific/Chatham', 'Africa/Casablanca', 'America/St_Johns', 'Asia/Tokyo', 'UTC', 'Pacific/Apia', 'America/Santiago'];
  const walls = ['2026-03-08T02:30:00', '2026-11-01T01:30:00', '2026-03-29T01:30:00', '2026-10-25T01:30:00', '2026-04-05T01:45:00', '2026-10-04T02:15:00', '2026-01-15T12:00:00', '2026-07-15T12:00:00',
    '2026-09-27T02:30:00', '2026-04-05T02:30:00', '2026-09-06T02:30:00', '2026-04-05T03:30:00', '2026-03-29T02:30:00', '2026-03-08T01:30:00', '2024-02-29T03:00:00', '2025-12-31T23:59:59'];
  for (const z of zones) for (const w of walls) cases.push([z, w]);
  const py = `
import sys, json
from zoneinfo import ZoneInfo
from datetime import datetime
out=[]
for z,w in json.load(sys.stdin):
    d=datetime.fromisoformat(w); zi=ZoneInfo(z)
    a=d.replace(tzinfo=zi,fold=0); b=d.replace(tzinfo=zi,fold=1)
    oa=int(a.utcoffset().total_seconds()); ob=int(b.utcoffset().total_seconds())
    kind='normal' if oa==ob else ('ambiguous' if oa>ob else 'gap')
    out.append([kind,oa,ob])
print(json.dumps(out))`;
  const r = spawnSync('python3', ['-I', '-c', py], { input: JSON.stringify(cases), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const exp = JSON.parse(r.stdout);
  let agree = 0, diffs = [];
  return (async () => {
    for (let i = 0; i < cases.length; i++) {
      const [z, w] = cases[i], [kind, oa, ob] = exp[i];
      const d = (await T({ op: 'resolve', zone: z, time: w })).data;
      const mine = d.kind === 'normal' ? [d.kind, d.result.offset_seconds, d.result.offset_seconds]
        : d.kind === 'ambiguous' ? [d.kind, d.earlier.offset_seconds, d.later.offset_seconds]
        : [d.kind, d.earlier_mapping.offset_seconds, d.shifted_forward.offset_seconds];
      const pyN = [kind, oa, ob];
      const same = JSON.stringify(mine) === JSON.stringify(pyN);
      if (same) agree++; else diffs.push({ z, w, mine, py: [kind, oa, ob] });
    }
    console.log(`python zoneinfo agreement: ${agree}/${cases.length}; disagreements: ${diffs.map((x) => x.z + ' ' + x.w).join(', ')}`);
    // Known, explained disagreement: Morocco's 2026 rules differ between Node's bundled tzdata (2025c) and the system
    // tzdata python reads (2026f when written). A tz-version difference, not an algorithm difference.
    const unexplained = diffs.filter((x) => x.z !== 'Africa/Casablanca');
    assert.equal(unexplained.length, 0, JSON.stringify(unexplained));
  })();
});
