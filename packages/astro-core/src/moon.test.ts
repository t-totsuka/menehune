// 月の現象の探索（design.md「MoonSearch」）の単体テスト (1.1, 1.2, 1.3)。
// 2027 年の 1 年で、朔弦望の件数と並び、近地点と遠地点の交互、最北と最南の交互を確かめ、
// 選ばなかった種類を返さないこと、窓（start を含み end を含まない）の外を返さないことを確かめる
import { describe, expect, it } from 'vitest';
import type { AstroEvent, AstroEventKind, UtcWindow } from './contract';
import { findMoonEvents } from './moon';

/** 2027 年の日本時間の 1 年（2027-01-01 0 時〜2028-01-01 0 時） */
const YEAR_2027: UtcWindow = {
  start: new Date('2026-12-31T15:00:00Z'),
  end: new Date('2027-12-31T15:00:00Z'),
};

const PHASE_ORDER = ['new-moon', 'first-quarter', 'full-moon', 'last-quarter'] as const;

function eventsOf(window: UtcWindow, kinds: readonly AstroEventKind[]): readonly AstroEvent[] {
  const result = findMoonEvents(window, new Set(kinds));
  if (!result.ok) throw new Error(`unexpected error: ${result.error.detail}`);
  return result.value;
}

function expectInsideAndSorted(events: readonly AstroEvent[], window: UtcWindow): void {
  const times = events.map((event) => Date.parse(event.at));
  for (const ms of times) {
    expect(ms).toBeGreaterThanOrEqual(window.start.getTime());
    expect(ms).toBeLessThan(window.end.getTime());
  }
  expect(times).toEqual([...times].sort((a, b) => a - b));
}

/** 隣り合う 2 つの type がいつも違う（交互に並ぶ） */
function expectAlternating(events: readonly AstroEvent[]): void {
  for (let i = 1; i < events.length; i += 1) {
    expect(events[i]?.type).not.toBe(events[i - 1]?.type);
  }
}

describe('findMoonEvents', () => {
  it('finds 49 to 51 quarter phases in 2027, in the cyclic order (1.1)', () => {
    const events = eventsOf(YEAR_2027, ['moon-phase']);
    expect(events.length).toBeGreaterThanOrEqual(49);
    expect(events.length).toBeLessThanOrEqual(51);
    expectInsideAndSorted(events, YEAR_2027);
    const first = PHASE_ORDER.indexOf(events[0]?.type as (typeof PHASE_ORDER)[number]);
    expect(first).toBeGreaterThanOrEqual(0);
    events.forEach((event, i) => {
      expect(event.kind).toBe('moon-phase');
      expect(event.type).toBe(PHASE_ORDER[(first + i) % 4]);
      expect(event.bodies).toEqual(['moon']);
      expect(event.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    });
  });

  it('finds perigees and apogees alternating in 2027 (1.2)', () => {
    const events = eventsOf(YEAR_2027, ['moon-apsis']);
    // 近点月は約 27.55 日なので 1 年に 13〜14 回ずつ
    expect(events.length).toBeGreaterThanOrEqual(26);
    expect(events.length).toBeLessThanOrEqual(28);
    expectInsideAndSorted(events, YEAR_2027);
    expectAlternating(events);
    for (const event of events) {
      expect(event.kind).toBe('moon-apsis');
      expect(['perigee', 'apogee']).toContain(event.type);
      expect(event.bodies).toEqual(['moon']);
    }
  });

  it('finds max-north and max-south of declination alternating in 2027 (1.3)', () => {
    const events = eventsOf(YEAR_2027, ['moon-declination']);
    // 交点月は約 27.21 日なので 1 年に 13〜14 回ずつ
    expect(events.length).toBeGreaterThanOrEqual(26);
    expect(events.length).toBeLessThanOrEqual(28);
    expectInsideAndSorted(events, YEAR_2027);
    expectAlternating(events);
    for (const event of events) {
      expect(event.kind).toBe('moon-declination');
      expect(['max-north', 'max-south']).toContain(event.type);
      expect(event.bodies).toEqual(['moon']);
    }
  });

  it('places max-north and max-south on the declination extrema of date (1.3)', () => {
    // 国立天文台の天象：2027-01-06 05:39（日本時間）に最南。1 時間以内で一致する（照合は 2.7）
    const events = eventsOf({ start: new Date('2027-01-04T00:00:00Z'), end: new Date('2027-01-08T00:00:00Z') }, [
      'moon-declination',
    ]);
    expect(events.map((event) => event.type)).toEqual(['max-south']);
    const expected = Date.parse('2027-01-05T20:39:00Z');
    expect(Math.abs(Date.parse(events[0]?.at ?? '') - expected)).toBeLessThan(3_600_000);
  });

  it('returns all three kinds together sorted by time when all are selected', () => {
    const events = eventsOf(YEAR_2027, ['moon-phase', 'moon-apsis', 'moon-declination']);
    expectInsideAndSorted(events, YEAR_2027);
    const kinds = new Set(events.map((event) => event.kind));
    expect(kinds).toEqual(new Set(['moon-phase', 'moon-apsis', 'moon-declination']));
    const phases = eventsOf(YEAR_2027, ['moon-phase']).length;
    const apsides = eventsOf(YEAR_2027, ['moon-apsis']).length;
    const declinations = eventsOf(YEAR_2027, ['moon-declination']).length;
    expect(events).toHaveLength(phases + apsides + declinations);
  });

  it('does not return kinds that were not selected', () => {
    const events = eventsOf(YEAR_2027, ['moon-apsis', 'planet-conjunction', 'close-approach']);
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((event) => event.kind === 'moon-apsis')).toBe(true);
    expect(eventsOf(YEAR_2027, [])).toEqual([]);
    expect(eventsOf(YEAR_2027, ['planet-opposition', 'planet-station'])).toEqual([]);
  });

  it('returns only events inside the window (start included, end excluded)', () => {
    const [first] = eventsOf(YEAR_2027, ['moon-phase']);
    expect(first).toBeDefined();
    const at = Date.parse(first?.at ?? '');
    const minute = 60_000;
    const day = 86_400_000;
    // 探索は窓の始まりより前から行うので、窓の始まりの直後の現象も落とさない
    const around = eventsOf({ start: new Date(at - minute), end: new Date(at + minute) }, ['moon-phase']);
    expect(around).toHaveLength(1);
    expect(Math.abs(Date.parse(around[0]?.at ?? '') - at)).toBeLessThan(2_000);
    // 窓の外（直前で終わる窓、直後に始まる窓）は返さない
    expect(eventsOf({ start: new Date(at - day), end: new Date(at - minute) }, ['moon-phase'])).toEqual([]);
    expect(eventsOf({ start: new Date(at + minute), end: new Date(at + day) }, ['moon-phase'])).toEqual([]);
  });

  it('returns no events for an empty window', () => {
    const at = new Date('2027-06-01T00:00:00Z');
    expect(eventsOf({ start: at, end: at }, ['moon-phase', 'moon-apsis', 'moon-declination'])).toEqual([]);
  });
});
