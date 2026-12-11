// 惑星現象の探索（design.md「PlanetSearch」）の単体テスト (2.1, 2.2, 2.3, 2.4, 2.5)。
// 2027 年の 1 年で、合と衝、内合と外合、最大離角、外惑星の留が国立天文台の暦象年表（天象）の日付の
// 近く（1 日以内）にちょうどの数だけ見つかること、留の向きが前後の赤経の動きと合うことを確かめる。
// 時刻の精度（1 時間、留は 1 日）の照合は naoj.test.ts（2.7）が fixture で行う
import { EquatorFromVector, GeoVector, RotateVector, Rotation_EQJ_EQD, Body, MakeTime } from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { PLANETS, type AstroEvent, type AstroEventKind, type AstroEventType, type BodyId, type UtcWindow } from './contract';
import { findPlanetEvents } from './planets';

/** 2027 年の日本時間の 1 年（2027-01-01 0 時〜2028-01-01 0 時） */
const YEAR_2027: UtcWindow = {
  start: new Date('2026-12-31T15:00:00Z'),
  end: new Date('2027-12-31T15:00:00Z'),
};

const DAY_MS = 86_400_000;

interface Expected {
  readonly type: AstroEventType;
  readonly bodies: readonly BodyId[];
  /** 国立天文台の暦象年表（天象）の日本時間 */
  readonly jst: string;
}

/** 2027 年の天象の合、衝、外合、内合 (2.1, 2.2) */
const CONJUNCTIONS_2027: readonly Expected[] = [
  { type: 'superior-conjunction', bodies: ['mercury'], jst: '2027-01-02T02:08' },
  { type: 'opposition', bodies: ['jupiter'], jst: '2027-02-11T09:29' },
  { type: 'inferior-conjunction', bodies: ['mercury'], jst: '2027-02-19T01:39' },
  { type: 'opposition', bodies: ['mars'], jst: '2027-02-20T00:51' },
  { type: 'conjunction', bodies: ['sun', 'neptune'], jst: '2027-03-25T08:13' },
  { type: 'conjunction', bodies: ['sun', 'saturn'], jst: '2027-04-08T02:18' },
  { type: 'superior-conjunction', bodies: ['mercury'], jst: '2027-04-29T06:22' },
  { type: 'conjunction', bodies: ['sun', 'uranus'], jst: '2027-05-27T15:12' },
  { type: 'inferior-conjunction', bodies: ['mercury'], jst: '2027-06-23T17:00' },
  { type: 'superior-conjunction', bodies: ['mercury'], jst: '2027-08-11T20:02' },
  { type: 'superior-conjunction', bodies: ['venus'], jst: '2027-08-12T09:21' },
  { type: 'conjunction', bodies: ['sun', 'jupiter'], jst: '2027-08-31T16:30' },
  { type: 'opposition', bodies: ['neptune'], jst: '2027-09-28T23:19' },
  { type: 'opposition', bodies: ['saturn'], jst: '2027-10-18T09:36' },
  { type: 'inferior-conjunction', bodies: ['mercury'], jst: '2027-10-20T00:31' },
  { type: 'opposition', bodies: ['uranus'], jst: '2027-11-30T18:22' },
  { type: 'superior-conjunction', bodies: ['mercury'], jst: '2027-12-12T07:17' },
];

/** 2027 年の天象の最大離角（時まで）(2.3) */
const ELONGATIONS_2027: readonly Expected[] = [
  { type: 'greatest-elongation-west', bodies: ['venus'], jst: '2027-01-04T03:00' },
  { type: 'greatest-elongation-east', bodies: ['mercury'], jst: '2027-02-03T15:00' },
  { type: 'greatest-elongation-west', bodies: ['mercury'], jst: '2027-03-17T16:00' },
  { type: 'greatest-elongation-east', bodies: ['mercury'], jst: '2027-05-28T19:00' },
  { type: 'greatest-elongation-west', bodies: ['mercury'], jst: '2027-07-16T04:00' },
  { type: 'greatest-elongation-east', bodies: ['mercury'], jst: '2027-09-25T07:00' },
  { type: 'greatest-elongation-west', bodies: ['mercury'], jst: '2027-11-04T18:00' },
];

/** 2027 年の天象の外惑星の留 (2.4)。水星の留は要件 2.4 の対象の外なので含めない */
const STATIONS_2027: readonly Expected[] = [
  { type: 'station-retrograde', bodies: ['mars'], jst: '2027-01-12T01:10' },
  { type: 'station-prograde', bodies: ['uranus'], jst: '2027-02-08T23:03' },
  { type: 'station-prograde', bodies: ['mars'], jst: '2027-04-03T02:33' },
  { type: 'station-prograde', bodies: ['jupiter'], jst: '2027-04-13T15:17' },
  { type: 'station-retrograde', bodies: ['neptune'], jst: '2027-07-11T01:06' },
  { type: 'station-retrograde', bodies: ['saturn'], jst: '2027-08-11T02:53' },
  { type: 'station-retrograde', bodies: ['uranus'], jst: '2027-09-15T17:50' },
  { type: 'station-prograde', bodies: ['neptune'], jst: '2027-12-16T07:16' },
  { type: 'station-prograde', bodies: ['saturn'], jst: '2027-12-25T12:05' },
];

const BODY_OF: Readonly<Record<string, Body>> = {
  mars: Body.Mars,
  jupiter: Body.Jupiter,
  saturn: Body.Saturn,
  uranus: Body.Uranus,
  neptune: Body.Neptune,
};

function jstToMs(jst: string): number {
  return Date.parse(`${jst}:00+09:00`);
}

function eventsOf(window: UtcWindow, kinds: readonly AstroEventKind[]): readonly AstroEvent[] {
  const result = findPlanetEvents(window, new Set(kinds));
  if (!result.ok) throw new Error(`unexpected error: ${result.error.detail}`);
  return result.value;
}

/** 見つかった現象と天象の値が、同じ数で、順に type と bodies が同じで、1 日以内にある */
function expectMatches(events: readonly AstroEvent[], expected: readonly Expected[]): void {
  expect(events.map((event) => [event.type, event.bodies])).toEqual(expected.map((item) => [item.type, item.bodies]));
  events.forEach((event, i) => {
    const item = expected[i];
    if (!item) throw new Error('missing expected item');
    expect(Math.abs(Date.parse(event.at) - jstToMs(item.jst))).toBeLessThan(DAY_MS);
  });
}

function expectInsideAndSorted(events: readonly AstroEvent[], window: UtcWindow): void {
  const times = events.map((event) => Date.parse(event.at));
  for (const ms of times) {
    expect(ms).toBeGreaterThanOrEqual(window.start.getTime());
    expect(ms).toBeLessThan(window.end.getTime());
  }
  expect(times).toEqual([...times].sort((a, b) => a - b));
}

/** 見かけの地心赤経（その日の分点、時） */
function rightAscension(body: Body, ms: number): number {
  const t = MakeTime(new Date(ms));
  return EquatorFromVector(RotateVector(Rotation_EQJ_EQD(t), GeoVector(body, t, true))).ra;
}

/** 赤経の差（時）を -12〜12 にする */
function raDifference(later: number, earlier: number): number {
  const diff = later - earlier;
  return diff - 24 * Math.round(diff / 24);
}

describe('findPlanetEvents', () => {
  it('finds the conjunctions and oppositions of 2027, distinguishing inferior and superior conjunctions (2.1, 2.2)', () => {
    const events = eventsOf(YEAR_2027, ['planet-conjunction', 'planet-opposition']);
    expectInsideAndSorted(events, YEAR_2027);
    expectMatches(events, CONJUNCTIONS_2027);
    for (const event of events) {
      expect(event.kind).toBe(event.type === 'opposition' ? 'planet-opposition' : 'planet-conjunction');
      expect(event.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    }
  });

  it('finds the greatest elongations of Mercury and Venus in 2027, east for evening and west for morning (2.3)', () => {
    const events = eventsOf(YEAR_2027, ['planet-elongation']);
    expectInsideAndSorted(events, YEAR_2027);
    expectMatches(events, ELONGATIONS_2027);
    for (const event of events) expect(event.kind).toBe('planet-elongation');
  });

  it('finds the stations of the outer planets in 2027 (2.4)', () => {
    const events = eventsOf(YEAR_2027, ['planet-station']);
    expectInsideAndSorted(events, YEAR_2027);
    expectMatches(events, STATIONS_2027);
    for (const event of events) expect(event.kind).toBe('planet-station');
  });

  it('names a station by the right ascension motion before and after it (2.4)', () => {
    const events = eventsOf(YEAR_2027, ['planet-station']);
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      const [planet] = event.bodies;
      const body = planet === undefined ? undefined : BODY_OF[planet];
      if (body === undefined) throw new Error(`not an outer planet: ${String(planet)}`);
      const ms = Date.parse(event.at);
      // 留の前後 10 日の赤経の動き。逆行に移る留は前に増えて後に減る（赤経の極大）、順行に移る留はその逆
      const before = raDifference(rightAscension(body, ms), rightAscension(body, ms - 10 * DAY_MS));
      const after = raDifference(rightAscension(body, ms + 10 * DAY_MS), rightAscension(body, ms));
      if (event.type === 'station-retrograde') {
        expect(before).toBeGreaterThan(0);
        expect(after).toBeLessThan(0);
      } else {
        expect(event.type).toBe('station-prograde');
        expect(before).toBeLessThan(0);
        expect(after).toBeGreaterThan(0);
      }
    }
  });

  it('returns only the 7 planets (and the Sun as the partner of a conjunction) (2.5)', () => {
    const events = eventsOf(YEAR_2027, ['planet-conjunction', 'planet-opposition', 'planet-elongation', 'planet-station']);
    expect(events.length).toBe(CONJUNCTIONS_2027.length + ELONGATIONS_2027.length + STATIONS_2027.length);
    const allowed = new Set<BodyId>([...PLANETS, 'sun']);
    for (const event of events) {
      for (const body of event.bodies) expect(allowed.has(body)).toBe(true);
      expect(event.bodies.filter((body) => body !== 'sun')).toHaveLength(1);
    }
  });

  it('returns only the selected kinds and nothing for non-planet kinds', () => {
    expect(eventsOf(YEAR_2027, ['moon-phase', 'close-approach'])).toEqual([]);
    const oppositions = eventsOf(YEAR_2027, ['planet-opposition']);
    expect(oppositions.map((event) => event.type)).toEqual(Array<AstroEventType>(5).fill('opposition'));
  });

  it('clips to the window: start is included and end is excluded', () => {
    const [opposition] = eventsOf(
      { start: new Date('2027-02-10T00:00:00Z'), end: new Date('2027-02-12T00:00:00Z') },
      ['planet-opposition'],
    );
    if (!opposition) throw new Error('Jupiter opposition not found');
    const ms = Date.parse(opposition.at);
    // 探索の刻みの位置で時刻が 1 秒以内で揺れるので、境界から 1 分離して確かめる
    const justAfterStart = eventsOf({ start: new Date(ms - 60_000), end: new Date(ms + DAY_MS) }, ['planet-opposition']);
    expect(justAfterStart).toHaveLength(1);
    expect(Math.abs(Date.parse(justAfterStart[0]?.at ?? '') - ms)).toBeLessThan(2_000);
    expect(eventsOf({ start: new Date(ms + 60_000), end: new Date(ms + DAY_MS) }, ['planet-opposition'])).toEqual([]);
    expect(eventsOf({ start: new Date(ms - DAY_MS), end: new Date(ms - 60_000) }, ['planet-opposition'])).toEqual([]);
  });

  it('returns an empty list for an empty window', () => {
    const at = new Date('2027-02-11T00:00:00Z');
    expect(eventsOf({ start: at, end: at }, ['planet-conjunction', 'planet-station'])).toEqual([]);
  });
});
