// 極値と 0 を横切る点の探索（design.md「SearchKit」）の単体テスト (1.3, 2.4, 3.1, 3.2)。
// 0 と極値の時刻が解析的に分かる正弦波などで、窓の中のすべてが 1 秒以内で見つかり、窓の外は返さないことを確かめる
import { AstroTime } from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import type { UtcWindow } from './contract';
import { findExtrema, findZeroCrossings, type TimeFn } from './search';

const SECOND_DAYS = 1 / 86_400;
/** 2027 年の初めごろ（J2000 からの日数）。位相の基準 */
const PHASE = 9862.37;

/** ut（J2000 からの日数）の組から窓を作る */
function windowOf(startUt: number, endUt: number): UtcWindow {
  return { start: new AstroTime(startUt).date, end: new AstroTime(endUt).date };
}

/** 周期 periodDays、ut = PHASE で上向きに 0 を横切る正弦波 */
function sine(periodDays: number): TimeFn {
  return (t) => Math.sin((2 * Math.PI * (t.ut - PHASE)) / periodDays);
}

/** 秒の単位の差 */
function diffSeconds(actualUt: number, expectedUt: number): number {
  return Math.abs(actualUt - expectedUt) / SECOND_DAYS;
}

/** 窓 [startUt, endUt) の中の PHASE + offset + k * spacing を並べる */
function expectedTimes(startUt: number, endUt: number, offset: number, spacing: number): number[] {
  const times: number[] = [];
  const first = Math.ceil((startUt - PHASE - offset) / spacing);
  for (let k = first; PHASE + offset + k * spacing < endUt; k += 1) {
    const ut = PHASE + offset + k * spacing;
    if (ut >= startUt) times.push(ut);
  }
  return times;
}

/** 参照の解：細かい刻みの走査と二分法で、f の 0 を横切る点を求める（テストの中だけで使う遅い方法） */
function referenceZeros(f: (ut: number) => number, startUt: number, endUt: number): { ut: number; rising: boolean }[] {
  const step = 1 / 1440;
  const zeros: { ut: number; rising: boolean }[] = [];
  let a = startUt;
  let fa = f(a);
  while (a < endUt) {
    const b = Math.min(a + step, endUt);
    const fb = f(b);
    if ((fa < 0 && fb >= 0) || (fa > 0 && fb <= 0)) {
      let lo = a;
      let hi = b;
      for (let i = 0; i < 60; i += 1) {
        const mid = (lo + hi) / 2;
        if (Math.sign(f(mid)) === Math.sign(fa)) lo = mid;
        else hi = mid;
      }
      zeros.push({ ut: (lo + hi) / 2, rising: fa < 0 });
    }
    a = b;
    fa = fb;
  }
  return zeros;
}

describe('findZeroCrossings', () => {
  it.each([
    { label: 'a 1-day sine with a 0.25-day step', periodDays: 1, stepDays: 0.25, spanDays: 10 },
    { label: 'a Moon-like 27.3-day sine with a 0.25-day step (1.3)', periodDays: 27.3, stepDays: 0.25, spanDays: 90 },
    { label: 'a planet-like 400-day sine with a 1-day step (2.4)', periodDays: 400, stepDays: 1, spanDays: 1200 },
  ])('finds every crossing of $label within 1 s, with the direction', ({ periodDays, stepDays, spanDays }) => {
    const startUt = PHASE - 0.123 * periodDays;
    const endUt = startUt + spanDays;
    const found = findZeroCrossings(sine(periodDays), windowOf(startUt, endUt), stepDays);

    const expected = expectedTimes(startUt, endUt, 0, periodDays / 2);
    expect(found).toHaveLength(expected.length);
    found.forEach((crossing, i) => {
      const ut = expected[i] ?? Number.NaN;
      expect(diffSeconds(crossing.at.ut, ut)).toBeLessThanOrEqual(1);
      // k が偶数のとき上向き（sin が負から正へ）
      const k = Math.round((ut - PHASE) / (periodDays / 2));
      expect(crossing.rising).toBe(k % 2 === 0);
    });
  });

  it('finds the crossings of an asymmetric function, matching a brute-force reference within 1 s', () => {
    const shape = (ut: number): number => {
      const x = (2 * Math.PI * (ut - PHASE)) / 27.3;
      return Math.sin(x) + 0.4 * Math.sin(2 * x + 0.7) - 0.2;
    };
    const startUt = PHASE + 1.7;
    const endUt = startUt + 100;
    const found = findZeroCrossings((t) => shape(t.ut), windowOf(startUt, endUt), 0.25);
    const reference = referenceZeros(shape, startUt, endUt);

    expect(reference.length).toBeGreaterThan(4);
    expect(found).toHaveLength(reference.length);
    found.forEach((crossing, i) => {
      expect(diffSeconds(crossing.at.ut, reference[i]?.ut ?? Number.NaN)).toBeLessThanOrEqual(1);
      expect(crossing.rising).toBe(reference[i]?.rising);
    });
  });

  it('returns the crossings in time order, all inside the window', () => {
    const startUt = PHASE + 0.3;
    const endUt = PHASE + 7.9;
    const found = findZeroCrossings(sine(1), windowOf(startUt, endUt), 0.25);
    const window = windowOf(startUt, endUt);
    expect(found.length).toBeGreaterThan(0);
    for (const crossing of found) {
      expect(crossing.at.date.getTime()).toBeGreaterThanOrEqual(window.start.getTime());
      expect(crossing.at.date.getTime()).toBeLessThan(window.end.getTime());
    }
    const times = found.map((crossing) => crossing.at.ut);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('includes a crossing 10 s after the start and 10 s before the end, but not 10 s outside either edge', () => {
    // 周期 1 日の 0 は PHASE + k / 2。窓の端を 0 の 10 秒前後に置く
    const zeroA = PHASE + 2;
    const zeroB = PHASE + 5;
    const inside = findZeroCrossings(sine(1), windowOf(zeroA - 10 * SECOND_DAYS, zeroB + 10 * SECOND_DAYS), 0.25);
    expect(inside).toHaveLength(7);
    expect(diffSeconds(inside[0]?.at.ut ?? Number.NaN, zeroA)).toBeLessThanOrEqual(1);
    expect(diffSeconds(inside.at(-1)?.at.ut ?? Number.NaN, zeroB)).toBeLessThanOrEqual(1);

    const outside = findZeroCrossings(sine(1), windowOf(zeroA + 10 * SECOND_DAYS, zeroB - 10 * SECOND_DAYS), 0.25);
    expect(outside).toHaveLength(5);
    expect(diffSeconds(outside[0]?.at.ut ?? Number.NaN, zeroA + 0.5)).toBeLessThanOrEqual(1);
    expect(diffSeconds(outside.at(-1)?.at.ut ?? Number.NaN, zeroB - 0.5)).toBeLessThanOrEqual(1);
  });

  it('finds a crossing that lies within the last partial step of the window', () => {
    // 窓の長さが刻みで割り切れないとき、最後の短い区間も探す
    const startUt = PHASE + 0.1;
    const endUt = PHASE + 0.5 + 30 * SECOND_DAYS;
    const found = findZeroCrossings(sine(1), windowOf(startUt, endUt), 0.3);
    expect(found).toHaveLength(1);
    expect(found[0]?.rising).toBe(false);
    expect(diffSeconds(found[0]?.at.ut ?? Number.NaN, PHASE + 0.5)).toBeLessThanOrEqual(1);
  });

  it('finds the crossing of a monotonic function and nothing when the function keeps its sign', () => {
    const line: TimeFn = (t) => t.ut - (PHASE + 3.21);
    const found = findZeroCrossings(line, windowOf(PHASE, PHASE + 10), 1);
    expect(found).toHaveLength(1);
    expect(found[0]?.rising).toBe(true);
    expect(diffSeconds(found[0]?.at.ut ?? Number.NaN, PHASE + 3.21)).toBeLessThanOrEqual(1);

    expect(findZeroCrossings((t) => 2 + Math.sin(t.ut), windowOf(PHASE, PHASE + 10), 0.25)).toEqual([]);
  });

  it('returns nothing for an empty or reversed window', () => {
    expect(findZeroCrossings(sine(1), windowOf(PHASE + 1, PHASE + 1), 0.25)).toEqual([]);
    expect(findZeroCrossings(sine(1), windowOf(PHASE + 2, PHASE + 1), 0.25)).toEqual([]);
  });

  it('rejects a step that is not a positive finite number', () => {
    for (const step of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => findZeroCrossings(sine(1), windowOf(PHASE, PHASE + 1), step)).toThrow(RangeError);
    }
  });
});

describe('findExtrema', () => {
  it.each([
    { label: 'a 1-day sine with a 0.25-day step', periodDays: 1, stepDays: 0.25, spanDays: 10 },
    { label: 'a Moon-like 27.3-day sine with a 0.25-day step (1.3)', periodDays: 27.3, stepDays: 0.25, spanDays: 90 },
    { label: 'a planet-like 400-day sine with a 1-day step (3.1, 3.2)', periodDays: 400, stepDays: 1, spanDays: 1200 },
  ])('finds every maximum and minimum of $label within 1 s', ({ periodDays, stepDays, spanDays }) => {
    const startUt = PHASE - 0.123 * periodDays;
    const endUt = startUt + spanDays;
    const window = windowOf(startUt, endUt);

    const maxima = findExtrema(sine(periodDays), window, stepDays, 'max');
    const expectedMax = expectedTimes(startUt, endUt, periodDays / 4, periodDays);
    expect(maxima).toHaveLength(expectedMax.length);
    maxima.forEach((extremum, i) => {
      expect(diffSeconds(extremum.at.ut, expectedMax[i] ?? Number.NaN)).toBeLessThanOrEqual(1);
      expect(extremum.value).toBeCloseTo(1, 6);
    });

    const minima = findExtrema(sine(periodDays), window, stepDays, 'min');
    const expectedMin = expectedTimes(startUt, endUt, (3 * periodDays) / 4, periodDays);
    expect(minima).toHaveLength(expectedMin.length);
    minima.forEach((extremum, i) => {
      expect(diffSeconds(extremum.at.ut, expectedMin[i] ?? Number.NaN)).toBeLessThanOrEqual(1);
      expect(extremum.value).toBeCloseTo(-1, 6);
    });
  });

  it('finds the minima of an asymmetric function, matching a brute-force reference within 1 s', () => {
    // 接近の角距離のような、極小の形が左右で違う関数 (3.1, 3.2)
    const shape = (ut: number): number => {
      const x = (2 * Math.PI * (ut - PHASE)) / 27.3;
      return Math.sin(x) + 0.4 * Math.sin(2 * x + 0.7);
    };
    const derivative = (ut: number): number => (shape(ut + 1e-6) - shape(ut - 1e-6)) / 2e-6;
    const startUt = PHASE + 1.7;
    const endUt = startUt + 100;
    const found = findExtrema((t) => shape(t.ut), windowOf(startUt, endUt), 0.25, 'min');
    // 微分が負から正へ変わる点が極小
    const reference = referenceZeros(derivative, startUt, endUt).filter((zero) => zero.rising);

    expect(reference.length).toBeGreaterThan(2);
    expect(found).toHaveLength(reference.length);
    found.forEach((extremum, i) => {
      const ut = reference[i]?.ut ?? Number.NaN;
      expect(diffSeconds(extremum.at.ut, ut)).toBeLessThanOrEqual(1);
      expect(extremum.value).toBeCloseTo(shape(ut), 6);
    });
  });

  it('includes an extremum 10 s inside either edge, but not one 10 s outside', () => {
    // 周期 1 日の極大は PHASE + 0.25 + k
    const maxA = PHASE + 2.25;
    const maxB = PHASE + 5.25;
    const inside = findExtrema(sine(1), windowOf(maxA - 10 * SECOND_DAYS, maxB + 10 * SECOND_DAYS), 0.25, 'max');
    expect(inside).toHaveLength(4);
    expect(diffSeconds(inside[0]?.at.ut ?? Number.NaN, maxA)).toBeLessThanOrEqual(1);
    expect(diffSeconds(inside.at(-1)?.at.ut ?? Number.NaN, maxB)).toBeLessThanOrEqual(1);

    const outside = findExtrema(sine(1), windowOf(maxA + 10 * SECOND_DAYS, maxB - 10 * SECOND_DAYS), 0.25, 'max');
    expect(outside).toHaveLength(2);
    expect(diffSeconds(outside[0]?.at.ut ?? Number.NaN, maxA + 1)).toBeLessThanOrEqual(1);
    expect(diffSeconds(outside.at(-1)?.at.ut ?? Number.NaN, maxB - 1)).toBeLessThanOrEqual(1);
  });

  it('does not treat the window edges of a monotonic function as extrema', () => {
    const line: TimeFn = (t) => t.ut - PHASE;
    expect(findExtrema(line, windowOf(PHASE, PHASE + 10), 1, 'max')).toEqual([]);
    expect(findExtrema(line, windowOf(PHASE, PHASE + 10), 1, 'min')).toEqual([]);
  });

  it('returns nothing for an empty window and rejects an invalid step', () => {
    expect(findExtrema(sine(1), windowOf(PHASE + 1, PHASE + 1), 0.25, 'max')).toEqual([]);
    expect(() => findExtrema(sine(1), windowOf(PHASE, PHASE + 1), 0, 'min')).toThrow(RangeError);
  });
});
