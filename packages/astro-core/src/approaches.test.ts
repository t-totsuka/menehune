// 接近の探索（design.md「ApproachSearch」）の単体テスト (3.1, 3.2, 3.3)。
// 閾値（月と惑星は 5°、惑星どうしは 2°）のすぐ内と外の極小を出し分けること、月と惑星の接近が 1 か月に
// 複数見つかること、組と天体の順が決まっていること、窓の端で単調なだけのものを接近にしないことを確かめる。
// 国立天文台の「月との合」「惑星の合」は赤経の合で別の定義だが、極小はその近く（2 時間以内）に起こり、
// 極小の角距離は赤経の合のときの赤緯の差（暦象年表の「離角」）より小さいので、それで妥当性を確かめる
import { describe, expect, it } from 'vitest';
import { APPROACH_PAIRS, findCloseApproaches } from './approaches';
import { PLANETS, type AstroEvent, type BodyId, type UtcWindow } from './contract';

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

function jst(value: string): Date {
  return new Date(`${value}:00+09:00`);
}

function approaches(window: UtcWindow): readonly AstroEvent[] {
  const result = findCloseApproaches(window);
  if (!result.ok) throw new Error(result.error.detail);
  return result.value;
}

function findPair(events: readonly AstroEvent[], bodies: readonly BodyId[]): AstroEvent | undefined {
  return events.find((event) => event.bodies.join('-') === bodies.join('-'));
}

interface NaojConjunction {
  readonly bodies: readonly BodyId[];
  /** 国立天文台の暦象年表（天象）の赤経の合の日本時間 */
  readonly jst: string;
  /** そのときの離角（赤緯の差の大きさ、度） */
  readonly naojSeparationDeg: number;
}

/** 2027 年 4 月（日本時間）の天象の「月との合」「惑星の合」のうち、接近の閾値の内のもの */
const APRIL_2027: readonly NaojConjunction[] = [
  { bodies: ['moon', 'venus'], jst: '2027-04-04T13:09', naojSeparationDeg: 2 + 56 / 60 },
  { bodies: ['moon', 'neptune'], jst: '2027-04-06T10:13', naojSeparationDeg: 4 + 59 / 60 },
  { bodies: ['mercury', 'neptune'], jst: '2027-04-12T02:54', naojSeparationDeg: 57 / 60 },
  { bodies: ['moon', 'jupiter'], jst: '2027-04-15T23:27', naojSeparationDeg: 55 / 60 },
  { bodies: ['moon', 'mars'], jst: '2027-04-16T08:11', naojSeparationDeg: 2 + 59 / 60 },
  { bodies: ['mercury', 'saturn'], jst: '2027-04-19T22:03', naojSeparationDeg: 34 / 60 },
  { bodies: ['venus', 'neptune'], jst: '2027-04-24T19:56', naojSeparationDeg: 14 / 60 },
];

const APRIL_2027_WINDOW: UtcWindow = { start: jst('2027-04-01T00:00'), end: jst('2027-05-01T00:00') };

describe('findCloseApproaches', () => {
  it('finds the close approaches of April 2027 near the NAOJ conjunctions in right ascension (3.1, 3.2)', () => {
    const events = approaches(APRIL_2027_WINDOW);
    expect(events.map((event) => event.bodies)).toEqual(APRIL_2027.map((expected) => expected.bodies));
    events.forEach((event, i) => {
      const expected = APRIL_2027[i];
      if (!expected) throw new Error('missing expectation');
      expect(event.kind).toBe('close-approach');
      expect(event.type).toBe('close-approach');
      expect(Math.abs(Date.parse(event.at) - jst(expected.jst).getTime())).toBeLessThanOrEqual(2 * HOUR_MS);
      // 極小の角距離は、赤経の合のときの赤緯の差（の丸め）を超えない
      expect(event.separationDeg).toBeDefined();
      expect(event.separationDeg ?? Number.NaN).toBeLessThanOrEqual(expected.naojSeparationDeg + 1 / 60);
      expect(event.separationDeg ?? Number.NaN).toBeGreaterThan(0);
    });
  });

  it('finds several moon-planet approaches in one month (3.1)', () => {
    const moonEvents = approaches(APRIL_2027_WINDOW).filter((event) => event.bodies[0] === 'moon');
    expect(moonEvents.length).toBeGreaterThanOrEqual(2);
  });

  it('separates moon-planet minima just inside and just outside 5° (3.1)', () => {
    const events = approaches(APRIL_2027_WINDOW);
    // 月と海王星の極小は約 4.97°（内）、月と天王星は約 5.02°（外）、月と水星は約 5.33°（外）
    const neptune = findPair(events, ['moon', 'neptune']);
    expect(neptune?.separationDeg).toBeGreaterThan(4.9);
    expect(neptune?.separationDeg).toBeLessThanOrEqual(5);
    expect(findPair(events, ['moon', 'uranus'])).toBeUndefined();
    expect(findPair(events, ['moon', 'mercury'])).toBeUndefined();
  });

  it('separates planet-pair minima just inside and just outside 2° (3.2)', () => {
    // 2025 年 3〜6 月（日本時間）：水星と海王星 約 1.84°、水星と木星 約 1.97° は内、
    // 水星と土星 約 2.01°、金星と海王星 約 2.03° は外
    const events = approaches({ start: jst('2025-03-01T00:00'), end: jst('2025-07-01T00:00') }).filter(
      (event) => event.bodies[0] !== 'moon',
    );
    const mercuryNeptune = findPair(events, ['mercury', 'neptune']);
    expect(mercuryNeptune?.separationDeg).toBeGreaterThan(1.8);
    expect(mercuryNeptune?.separationDeg).toBeLessThanOrEqual(2);
    const mercuryJupiter = findPair(events, ['mercury', 'jupiter']);
    expect(mercuryJupiter?.separationDeg).toBeGreaterThan(1.9);
    expect(mercuryJupiter?.separationDeg).toBeLessThanOrEqual(2);
    expect(findPair(events, ['mercury', 'saturn'])).toBeUndefined();
    expect(findPair(events, ['venus', 'neptune'])).toBeUndefined();
  });

  it('orders the pairs: the moon with each planet, then the 21 planet pairs in PLANETS order (3.3)', () => {
    expect(APPROACH_PAIRS).toHaveLength(28);
    const keys = APPROACH_PAIRS.map((pair) => pair.bodies.join('-'));
    expect(keys.slice(0, 7)).toEqual(PLANETS.map((planet) => `moon-${planet}`));
    expect(keys.slice(7, 13)).toEqual(['venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'].map((p) => `mercury-${p}`));
    expect(keys.at(-1)).toBe('uranus-neptune');
    expect(new Set(keys).size).toBe(28);
    for (const { bodies } of APPROACH_PAIRS.slice(7)) {
      expect(PLANETS.indexOf(bodies[0] as (typeof PLANETS)[number])).toBeLessThan(PLANETS.indexOf(bodies[1]));
    }
  });

  it('returns the approaches of a year in time order with two bodies each (3.1, 3.2, 3.3)', () => {
    const events = approaches({ start: jst('2027-01-01T00:00'), end: jst('2028-01-01T00:00') });
    const times = events.map((event) => Date.parse(event.at));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    const known = new Set(APPROACH_PAIRS.map((pair) => pair.bodies.join('-')));
    for (const event of events) {
      expect(event.bodies).toHaveLength(2);
      expect(known.has(event.bodies.join('-'))).toBe(true);
      const limit = event.bodies[0] === 'moon' ? 5 : 2;
      expect(event.separationDeg ?? Number.NaN).toBeLessThanOrEqual(limit);
    }
    // 2027 年の天象の「惑星の合」で離角 2° 以内の 10 件は、すべて接近として見つかる
    expect(events.filter((event) => event.bodies[0] !== 'moon')).toHaveLength(10);
  });

  it('does not report a separation that is only decreasing or increasing at the window edges', () => {
    const minimum = approaches(APRIL_2027_WINDOW).find((event) => event.bodies.join('-') === 'moon-jupiter');
    if (!minimum) throw new Error('moon-jupiter approach not found');
    const at = Date.parse(minimum.at);
    // 極小の 1 時間後から：角距離は広がるだけ。極小の 1 時間前まで：縮むだけ
    const after = approaches({ start: new Date(at + HOUR_MS), end: new Date(at + 2 * 86_400_000) });
    expect(findPair(after, ['moon', 'jupiter'])).toBeUndefined();
    const before = approaches({ start: new Date(at - 2 * 86_400_000), end: new Date(at - HOUR_MS) });
    expect(findPair(before, ['moon', 'jupiter'])).toBeUndefined();
    // 極小を挟む 2 分の窓では見つかる（窓の始まりの直後でも落とさない）
    const narrow = approaches({ start: new Date(at - MINUTE_MS), end: new Date(at + MINUTE_MS) });
    const found = findPair(narrow, ['moon', 'jupiter']);
    expect(found).toBeDefined();
    // 走査の区間が違うので、絞り込みの許容（1 秒）の程度でずれうる
    expect(Math.abs(Date.parse(found?.at ?? '') - at)).toBeLessThanOrEqual(5_000);
  });

  it('returns an empty list for an empty window', () => {
    const at = jst('2027-04-15T00:00');
    expect(findCloseApproaches({ start: at, end: at })).toEqual({ ok: true, value: [] });
  });
});
