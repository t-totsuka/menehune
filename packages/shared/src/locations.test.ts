import { describe, expect, it } from 'vitest';
import {
  effectivePrecision,
  FUZZ_RADIUS_METERS,
  GEO_DATASET_VERSIONS,
  isValidLatLon,
  LAND_TOLERANCE_METERS,
  PREFECTURE_NAMES_EN,
  WEATHER_CONDITIONS,
  WEATHER_GRID_DEGREES,
  WEATHER_RETRY_WINDOW_HOURS,
} from './locations';
import { LOCATION_PRECISIONS } from './member';

describe('定数', () => {
  it('ずらしの半径、陸からの許容、天気のやり直しの期間、天気の格子', () => {
    expect(FUZZ_RADIUS_METERS).toBe(1000);
    expect(LAND_TOLERANCE_METERS).toBe(22_224);
    expect(WEATHER_RETRY_WINDOW_HOURS).toBe(24);
    expect(WEATHER_GRID_DEGREES).toBe(0.05);
  });

  it('天候は 8 区分 (7.4)', () => {
    expect(WEATHER_CONDITIONS).toEqual([
      'clear',
      'partly-cloudy',
      'cloudy',
      'rain',
      'drizzle',
      'snow',
      'fog',
      'thunderstorm',
    ]);
  });

  it('取り込む区域のデータの版 (11.2)', () => {
    expect(GEO_DATASET_VERSIONS).toEqual({
      n03: { version: 'N03-2026', baseDate: '2026-01-01' },
      naturalEarth: { version: '5.1.2', edition: 'admin-0-countries-jpn-10m' },
    });
  });
});

describe('isValidLatLon (1.13)', () => {
  it.each([
    [0, 0],
    [90, 180],
    [-90, -180],
    [90, -180],
    [-90, 180],
    [35.681236, 139.767125],
  ])('範囲の中（境界ちょうどを含む）: %s, %s', (latitude, longitude) => {
    expect(isValidLatLon({ latitude, longitude })).toBe(true);
  });

  it.each([
    [90.000001, 0],
    [-90.000001, 0],
    [0, 180.000001],
    [0, -180.000001],
    [91, 0],
    [0, -181],
    [Number.NaN, 0],
    [0, Number.NaN],
    [Number.POSITIVE_INFINITY, 0],
    [0, Number.NEGATIVE_INFINITY],
  ])('範囲の外や数でない値は拒む: %s, %s', (latitude, longitude) => {
    expect(isValidLatLon({ latitude, longitude })).toBe(false);
  });
});

describe('effectivePrecision (2.5, 3.7)', () => {
  it('国内では選んだ精度のまま', () => {
    for (const precision of LOCATION_PRECISIONS) {
      expect(effectivePrecision(precision, true)).toBe(precision);
    }
  });

  it('国外で「市区町村」「都道府県」は「国」になる', () => {
    expect(effectivePrecision('municipality', false)).toBe('country');
    expect(effectivePrecision('prefecture', false)).toBe('country');
  });

  it('国外で「正確な地点」「約 1 km」「国」はそのまま', () => {
    expect(effectivePrecision('exact', false)).toBe('exact');
    expect(effectivePrecision('fuzzed-1km', false)).toBe('fuzzed-1km');
    expect(effectivePrecision('country', false)).toBe('country');
  });
});

describe('PREFECTURE_NAMES_EN (13.2)', () => {
  it('コード 01〜47 の 47 件がそろう', () => {
    const codes = Array.from({ length: 47 }, (_, i) => String(i + 1).padStart(2, '0'));
    expect(Object.keys(PREFECTURE_NAMES_EN).sort()).toEqual(codes);
    for (const code of codes) {
      expect(PREFECTURE_NAMES_EN[code]).toMatch(/^[A-Z][a-z]+$/);
    }
    expect(new Set(Object.values(PREFECTURE_NAMES_EN)).size).toBe(47);
  });

  it('「Hokkaido」型（接尾の -to、-fu、-ken を付けず、長音の記号を省く）', () => {
    expect(PREFECTURE_NAMES_EN['01']).toBe('Hokkaido');
    expect(PREFECTURE_NAMES_EN['13']).toBe('Tokyo');
    expect(PREFECTURE_NAMES_EN['14']).toBe('Kanagawa');
    expect(PREFECTURE_NAMES_EN['20']).toBe('Nagano');
    expect(PREFECTURE_NAMES_EN['26']).toBe('Kyoto');
    expect(PREFECTURE_NAMES_EN['27']).toBe('Osaka');
    expect(PREFECTURE_NAMES_EN['39']).toBe('Kochi');
    expect(PREFECTURE_NAMES_EN['44']).toBe('Oita');
    expect(PREFECTURE_NAMES_EN['47']).toBe('Okinawa');
  });
});
