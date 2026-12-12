// 国立天文台の資料との照合（design.md「NaojVerification」、要件 9.2, 10.1〜10.6）。
// fixtures/naoj/{year}.json だけを読み、ネットワークに出ない。計算の値は API と同じく分に丸めてから比べる。
// - 朔弦望・二至二分：2 分以内（10.1, 10.3）。東京の出没：1 分以内（10.2）
// - 近地点・遠地点・最北・最南・合・衝・外合・内合・最大離角：1 時間以内（10.4）。国立天文台の
//   「時」までの値（precision: 'hour'）は最も近い時に丸めた 'HH:00' なので、|計算 − HH:00| ≤ 1 時間で比べる
// - 留：1 日以内（10.5）。計算は外惑星だけ（要件 2.4）なので、fixture の水星・金星の留は比べない
// 現象は種類と天体ごとに 1 対 1 で対応させ、取りこぼし（国立天文台にあって計算にない）と
// 余分（計算にあって国立天文台にない）がないことを確かめる。
// astronomy-engine の版を変えるときは、このテストを含む `pnpm test` が通ることを確かめる（10.6、README）。
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { NaojFixtureYear, NaojPhenomenon } from '../scripts/naoj-parse.ts';
import {
  type AstroEvent,
  type AstroEventKind,
  type AstroEventType,
  type BodyId,
  findEvents,
  findRiseSet,
  findSunLongitudeTimes,
  OUTER_PLANETS,
  roundToMinute,
  TOKYO_OBSERVER,
  VERIFIED_YEAR_RANGE,
} from './index';

const FIXTURES_DIR = new URL('../fixtures/naoj/', import.meta.url);
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

/** 要件 10.1〜10.5 の誤差（分） */
const TOLERANCE_MIN = { phase: 2, solstice: 2, riseSet: 1, phenomenon: 60, station: 24 * 60 } as const;

function loadFixtures(): NaojFixtureYear[] {
  return readdirSync(FIXTURES_DIR)
    .filter((name) => /^\d{4}\.json$/.test(name))
    .sort()
    .map((name) => JSON.parse(readFileSync(new URL(name, FIXTURES_DIR), 'utf8')) as NaojFixtureYear);
}

/** 日本時間の 'YYYY-MM-DDTHH:mm' を UTC の時刻（ミリ秒）にする */
function jstToMs(jst: string): number {
  return Date.parse(`${jst}:00+09:00`);
}

/** 計算の時刻（UTC の ISO 8601）を分に丸めた時刻（ミリ秒） */
function roundedMs(iso: string): number {
  return roundToMinute(new Date(iso)).getTime();
}

/** 日本時間の年の始まり（UTC のミリ秒） */
function jstYearStartMs(year: number): number {
  return Date.UTC(year, 0, 1) - JST_OFFSET_MS;
}

interface Expected {
  readonly key: string;
  readonly jst: string;
  readonly toleranceMin: number;
}

interface Mismatch {
  readonly key: string;
  readonly problem: 'missing' | 'extra' | 'too-far';
  readonly naoj?: string;
  readonly computed?: string;
  readonly diffMin?: number;
}

/**
 * 国立天文台の値と計算の値（分に丸めたミリ秒）を、key（種類と天体）ごとに時刻の近い順で 1 対 1 に対応させる。
 * 国立天文台の値ごとに、誤差の中で最も近いまだ使っていない計算の値を選ぶ（なければ取りこぼし）。
 * 計算の値のうち、年の端から誤差の分以上内側にあって対応のないものは余分とする
 * （年の端の近くでは、国立天文台の値が前後の年の fixture にあるかもしれないので数えない）。
 */
function matchOneToOne(
  year: number,
  expected: readonly Expected[],
  computed: readonly { readonly key: string; readonly ms: number; readonly toleranceMin: number }[],
): Mismatch[] {
  const mismatches: Mismatch[] = [];
  const used = new Set<number>();
  for (const e of expected) {
    const target = jstToMs(e.jst);
    let best = -1;
    let bestDiff = Number.POSITIVE_INFINITY;
    computed.forEach((c, i) => {
      if (c.key !== e.key || used.has(i)) return;
      const diff = Math.abs(c.ms - target) / MINUTE_MS;
      if (diff < bestDiff) {
        best = i;
        bestDiff = diff;
      }
    });
    if (best < 0 || bestDiff > e.toleranceMin) {
      const near = best < 0 ? undefined : computed[best];
      mismatches.push({
        key: e.key,
        problem: best < 0 ? 'missing' : 'too-far',
        naoj: e.jst,
        ...(near ? { computed: new Date(near.ms + JST_OFFSET_MS).toISOString().slice(0, 16), diffMin: bestDiff } : {}),
      });
      continue;
    }
    used.add(best);
  }
  const from = jstYearStartMs(year);
  const to = jstYearStartMs(year + 1);
  computed.forEach((c, i) => {
    if (used.has(i)) return;
    const margin = c.toleranceMin * MINUTE_MS;
    if (c.ms >= from + margin && c.ms < to - margin) {
      mismatches.push({ key: c.key, problem: 'extra', computed: new Date(c.ms + JST_OFFSET_MS).toISOString().slice(0, 16) });
    }
  });
  return mismatches;
}

function eventKey(type: AstroEventType, bodies: readonly BodyId[]): string {
  return `${type}:${bodies.join(',')}`;
}

/** 照合する天象の誤差（分）。留だけ 1 日、ほかは 1 時間 */
function phenomenonTolerance(type: AstroEventType): number {
  return type === 'station-retrograde' || type === 'station-prograde' ? TOLERANCE_MIN.station : TOLERANCE_MIN.phenomenon;
}

/** 照合の対象の天象。留は計算と同じく外惑星だけ（要件 2.4、tasks.md 2.2 の Implementation Notes） */
function isComparedPhenomenon(p: NaojPhenomenon): boolean {
  if (p.type !== 'station-retrograde' && p.type !== 'station-prograde') return true;
  return p.bodies.every((b) => (OUTER_PLANETS as readonly BodyId[]).includes(b));
}

const PHENOMENON_KINDS: ReadonlySet<AstroEventKind> = new Set([
  'moon-apsis',
  'moon-declination',
  'planet-conjunction',
  'planet-opposition',
  'planet-elongation',
  'planet-station',
]);

/** 日本時間の year 年の窓を前後 2 日広げた窓（findEvents はさらに 1 日ずつ広げる） */
function widenedYearWindow(year: number): { start: Date; end: Date } {
  const day = 24 * 60 * MINUTE_MS;
  return { start: new Date(jstYearStartMs(year) - 2 * day), end: new Date(jstYearStartMs(year + 1) + 2 * day) };
}

function events(year: number, kinds: ReadonlySet<AstroEventKind>): readonly AstroEvent[] {
  const result = findEvents(widenedYearWindow(year), kinds);
  if (!result.ok) throw new Error(`findEvents failed for ${year}: ${result.error.detail}`);
  return result.value;
}

/**
 * 計算の時刻を分に丸めて、国立天文台の 'HH:mm'（その日の日本時間。丸めた結果の '24:00' もある）との差（分）。
 * 日をまたぐ差も数える
 */
function riseSetDiffMin(date: string, naoj: string, computedIso: string): number {
  return Math.abs(roundedMs(computedIso) - jstToMs(`${date}T${naoj}`)) / MINUTE_MS;
}

const fixtures = loadFixtures();

describe('matchOneToOne', () => {
  const at = (jst: string): number => jstToMs(jst);
  const expected = [{ key: 'perigee:moon', jst: '2027-03-10T12:00', toleranceMin: 60 }];

  it('accepts a computed value within the tolerance', () => {
    expect(matchOneToOne(2027, expected, [{ key: 'perigee:moon', ms: at('2027-03-10T12:59'), toleranceMin: 60 }])).toEqual([]);
  });

  it('names a NAOJ value without a computed value of the same key, and the one too far away', () => {
    expect(matchOneToOne(2027, expected, [{ key: 'apogee:moon', ms: at('2027-03-10T12:00'), toleranceMin: 60 }])).toEqual([
      { key: 'perigee:moon', problem: 'missing', naoj: '2027-03-10T12:00' },
      { key: 'apogee:moon', problem: 'extra', computed: '2027-03-10T12:00' },
    ]);
    expect(matchOneToOne(2027, expected, [{ key: 'perigee:moon', ms: at('2027-03-10T13:01'), toleranceMin: 60 }])).toEqual([
      { key: 'perigee:moon', problem: 'too-far', naoj: '2027-03-10T12:00', computed: '2027-03-10T13:01', diffMin: 61 },
      // 対応しなかった計算の値は余分としても名前を出す
      { key: 'perigee:moon', problem: 'extra', computed: '2027-03-10T13:01' },
    ]);
  });

  it('uses each computed value once, and ignores unmatched ones near the ends of the year', () => {
    const twice = [...expected, { key: 'perigee:moon', jst: '2027-03-10T12:30', toleranceMin: 60 }];
    expect(matchOneToOne(2027, twice, [{ key: 'perigee:moon', ms: at('2027-03-10T12:10'), toleranceMin: 60 }])).toEqual([
      { key: 'perigee:moon', problem: 'missing', naoj: '2027-03-10T12:30' },
    ]);
    const nearEnds = [at('2027-01-01T00:30'), at('2027-12-31T23:30')].map((ms) => ({ key: 'perigee:moon', ms, toleranceMin: 60 }));
    expect(matchOneToOne(2027, [], nearEnds)).toEqual([]);
  });
});

describe('NAOJ fixtures', () => {
  it('cover every year of VERIFIED_YEAR_RANGE with moon phases, solstices/equinoxes and phenomena (9.2)', () => {
    const byYear = new Map(fixtures.map((f) => [f.year, f]));
    const incomplete: number[] = [];
    for (let year = VERIFIED_YEAR_RANGE.from; year <= VERIFIED_YEAR_RANGE.to; year++) {
      const f = byYear.get(year);
      if (!f || f.moonPhases.length === 0 || f.solsticesEquinoxes.length !== 4 || f.phenomena.length === 0) incomplete.push(year);
    }
    expect(incomplete).toEqual([]);
  });
});

describe.each(fixtures.map((f) => [f.year, f] as const))('NAOJ verification %i', (year, fixture) => {
  it('moon phases are within 2 minutes (10.1)', () => {
    const computed = events(year, new Set(['moon-phase'])).map((e) => ({
      key: e.type,
      ms: roundedMs(e.at),
      toleranceMin: TOLERANCE_MIN.phase,
    }));
    const expected = fixture.moonPhases.map((p) => ({ key: p.type, jst: p.jst, toleranceMin: TOLERANCE_MIN.phase }));
    expect(matchOneToOne(year, expected, computed)).toEqual([]);
  });

  it('solstices and equinoxes are within 2 minutes (10.3)', () => {
    const computed = ([0, 90, 180, 270] as const).flatMap((longitude) => {
      const result = findSunLongitudeTimes(longitude, widenedYearWindow(year));
      if (!result.ok) throw new Error(`findSunLongitudeTimes failed: ${result.error.detail}`);
      return result.value.map((at) => ({ key: String(longitude), ms: roundedMs(at), toleranceMin: TOLERANCE_MIN.solstice }));
    });
    const expected = fixture.solsticesEquinoxes.map((s) => ({
      key: String(s.longitude),
      jst: s.jst,
      toleranceMin: TOLERANCE_MIN.solstice,
    }));
    expect(matchOneToOne(year, expected, computed)).toEqual([]);
  });

  it('apsides, declination extremes and planetary phenomena are within 1 hour, stations within 1 day (10.4, 10.5)', () => {
    const computed = events(year, PHENOMENON_KINDS).map((e) => ({
      key: eventKey(e.type, e.bodies),
      ms: roundedMs(e.at),
      toleranceMin: phenomenonTolerance(e.type),
    }));
    // 'hour' の値は 'HH:00'（最も近い時に丸めた値）。|計算 − HH:00| ≤ 1 時間で比べる（tasks.md 1.4 の Implementation Notes）
    const expected = fixture.phenomena.filter(isComparedPhenomenon).map((p) => ({
      key: eventKey(p.type, p.bodies),
      jst: p.jst,
      toleranceMin: phenomenonTolerance(p.type),
    }));
    expect(matchOneToOne(year, expected, computed)).toEqual([]);
  });

  // 東京の出没の fixture は 2025〜2027 年だけ（fixtures/naoj/README.md）。ない年は比べるテストを作らない
  const tokyoRiseSet = fixture.tokyoRiseSet;
  if (tokyoRiseSet === undefined) return;
  it('Tokyo sunrise, sunset, moonrise and moonset are within 1 minute (10.2)', () => {
    const problems: string[] = [];
    for (const day of tokyoRiseSet) {
      const result = findRiseSet(day.date, TOKYO_OBSERVER, 'Asia/Tokyo');
      if (!result.ok) {
        problems.push(`${day.date}: ${result.error.detail}`);
        continue;
      }
      const pairs = [
        ['sunrise', day.sunrise, result.value.sun.rise],
        ['sunset', day.sunset, result.value.sun.set],
        ['moonrise', day.moonrise, result.value.moon.rise],
        ['moonset', day.moonset, result.value.moon.set],
      ] as const;
      for (const [name, naoj, computed] of pairs) {
        if (naoj === null || computed === null) {
          if (naoj !== computed) problems.push(`${day.date} ${name}: NAOJ ${naoj ?? 'none'}, computed ${computed ?? 'none'}`);
          continue;
        }
        const diff = riseSetDiffMin(day.date, naoj, computed);
        if (diff > TOLERANCE_MIN.riseSet) problems.push(`${day.date} ${name}: NAOJ ${naoj}, computed ${computed} (${diff} min)`);
      }
    }
    expect(problems).toEqual([]);
  });
});
