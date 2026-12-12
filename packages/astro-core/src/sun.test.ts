// 暦のための太陽黄経と朔の探索（design.md「SunSearch」）の単体テスト (5.1, 5.2)。
// 2027 年の 1 年で、二至二分の黄経がそれぞれ 1 件ずつ見つかること、複数年の窓ではすべての時刻を返すこと、
// 朔の一覧が月の現象（findMoonEvents）の新月の時刻と完全に一致することを確かめる
import { describe, expect, it } from 'vitest';
import type { UtcWindow } from './contract';
import { findMoonEvents } from './moon';
import type { AstroResult } from './result';
import { findNewMoons, findSunLongitudeTimes } from './sun';

/** 2027 年の日本時間の 1 年（2027-01-01 0 時〜2028-01-01 0 時） */
const YEAR_2027: UtcWindow = {
  start: new Date('2026-12-31T15:00:00Z'),
  end: new Date('2027-12-31T15:00:00Z'),
};

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function valueOf<T>(result: AstroResult<T>): T {
  if (!result.ok) throw new Error(`unexpected error: ${result.error.detail}`);
  return result.value;
}

function expectInsideAndSorted(times: readonly string[], window: UtcWindow): void {
  const ms = times.map((at) => Date.parse(at));
  for (const value of ms) {
    expect(value).toBeGreaterThanOrEqual(window.start.getTime());
    expect(value).toBeLessThan(window.end.getTime());
  }
  expect(ms).toEqual([...ms].sort((a, b) => a - b));
}

describe('findSunLongitudeTimes', () => {
  it.each([
    [0, '2027-03'],
    [90, '2027-06'],
    [180, '2027-09'],
    [270, '2027-12'],
  ])('finds exactly one time for %i degrees in 2027 (5.1)', (longitude, month) => {
    const times = valueOf(findSunLongitudeTimes(longitude, YEAR_2027));
    expect(times).toHaveLength(1);
    expect(times[0]).toMatch(ISO_UTC);
    expect(times[0]?.startsWith(month)).toBe(true);
    expectInsideAndSorted(times, YEAR_2027);
  });

  it('finds every time in a multi-year window (5.1)', () => {
    const window: UtcWindow = { start: new Date('2025-01-01T00:00:00Z'), end: new Date('2028-01-01T00:00:00Z') };
    const times = valueOf(findSunLongitudeTimes(315, window));
    // 立春（315°）は毎年 2 月の初め
    expect(times.map((at) => at.slice(0, 7))).toEqual(['2025-02', '2026-02', '2027-02']);
    expectInsideAndSorted(times, window);
  });

  it('includes a time at the window start and excludes a time at the window end', () => {
    const at = valueOf(findSunLongitudeTimes(90, YEAR_2027))[0];
    expect(at).toBeDefined();
    const ms = Date.parse(at ?? '');
    expect(valueOf(findSunLongitudeTimes(90, { start: new Date(ms), end: new Date(ms + 86_400_000) }))).toEqual([at]);
    expect(valueOf(findSunLongitudeTimes(90, { start: new Date(ms - 86_400_000), end: new Date(ms) }))).toEqual([]);
  });

  it('returns no times for an empty window', () => {
    const start = new Date('2027-06-01T00:00:00Z');
    expect(valueOf(findSunLongitudeTimes(90, { start, end: start }))).toEqual([]);
  });

  it.each([-1, 360, Number.NaN, Number.POSITIVE_INFINITY])('returns invalid-input for longitude %s', (longitude) => {
    const result = findSunLongitudeTimes(longitude, YEAR_2027);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('invalid-input');
  });
});

describe('findNewMoons', () => {
  it('matches the new-moon times of findMoonEvents exactly (5.2)', () => {
    const newMoons = valueOf(findNewMoons(YEAR_2027));
    const fromMoonEvents = valueOf(findMoonEvents(YEAR_2027, new Set(['moon-phase'])))
      .filter((event) => event.type === 'new-moon')
      .map((event) => event.at);
    // 朔望月は約 29.53 日なので 1 年に 12〜13 回
    expect(newMoons.length).toBeGreaterThanOrEqual(12);
    expect(newMoons.length).toBeLessThanOrEqual(13);
    expect(newMoons).toEqual(fromMoonEvents);
    expectInsideAndSorted(newMoons, YEAR_2027);
  });

  it('returns no times for an empty window', () => {
    const start = new Date('2027-06-01T00:00:00Z');
    expect(valueOf(findNewMoons({ start, end: start }))).toEqual([]);
  });
});
