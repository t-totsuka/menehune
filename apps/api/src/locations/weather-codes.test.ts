// WMO の天気の符号を 8 区分にする表（design.md「WeatherProvider」）を確かめる (7.4)
import { WEATHER_CONDITIONS, type WeatherCondition } from '@menehune/shared';
import { describe, expect, it } from 'vitest';
import { conditionOfWmoCode } from './weather-codes';

/** 設計の表をテストの側でも書き下す（実装とは別に） */
const EXPECTED: ReadonlyArray<readonly [WeatherCondition, readonly number[]]> = [
  ['clear', [0, 1]],
  ['partly-cloudy', [2]],
  ['cloudy', [3]],
  ['fog', [45, 48]],
  ['drizzle', [51, 52, 53, 54, 55, 56, 57]],
  ['rain', [61, 62, 63, 64, 65, 66, 67, 80, 81, 82]],
  ['snow', [71, 72, 73, 74, 75, 76, 77, 85, 86]],
  ['thunderstorm', [95, 96, 97, 98, 99]],
];

describe('conditionOfWmoCode', () => {
  for (const [condition, codes] of EXPECTED) {
    it.each(codes)(`符号 %i は ${condition}`, (code) => {
      expect(conditionOfWmoCode(code)).toBe(condition);
    });
  }

  it('8 区分のすべてに少なくとも 1 つの符号がある', () => {
    expect(new Set(EXPECTED.map(([condition]) => condition))).toEqual(new Set(WEATHER_CONDITIONS));
  });

  it('0〜99 のうち表にない符号は null', () => {
    const known = new Set(EXPECTED.flatMap(([, codes]) => codes));
    for (let code = 0; code <= 99; code += 1) {
      if (known.has(code)) continue;
      expect(conditionOfWmoCode(code), `符号 ${code}`).toBeNull();
    }
  });

  it.each([-1, 100, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('整数の符号でない %s は null', (code) => {
    expect(conditionOfWmoCode(code)).toBeNull();
  });
});
