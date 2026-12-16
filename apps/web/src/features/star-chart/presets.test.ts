// 47 地点のプリセット（design.md「Presets」）の単体テスト (1.1, 3.2)。
// コードが 01〜47 で重複がなく、緯度経度が日本の範囲と小数 4 桁に収まり、東京が都庁の値であることを確かめる
import { describe, expect, it } from 'vitest';
import { PREFECTURE_CAPITALS, PREFECTURE_CODES, TOKYO_PRESET_CODE, prefectureCapital } from './presets';

describe('PREFECTURE_CAPITALS', () => {
  it('has the 47 codes 01..47 in order without duplicates (3.2)', () => {
    const expected = Array.from({ length: 47 }, (_, i) => String(i + 1).padStart(2, '0'));
    expect(PREFECTURE_CAPITALS.map((p) => p.code)).toEqual(expected);
    expect(PREFECTURE_CODES).toEqual(expected);
  });

  it('keeps every point inside Japan (24..46°N, 122..146°E) with at most 4 decimals', () => {
    for (const { code, latitude, longitude } of PREFECTURE_CAPITALS) {
      expect(latitude, code).toBeGreaterThanOrEqual(24);
      expect(latitude, code).toBeLessThanOrEqual(46);
      expect(longitude, code).toBeGreaterThanOrEqual(122);
      expect(longitude, code).toBeLessThanOrEqual(146);
      expect(Math.round(latitude * 10_000) / 10_000, code).toBe(latitude);
      expect(Math.round(longitude * 10_000) / 10_000, code).toBe(longitude);
    }
  });

  it('places Tokyo (13) at the Tokyo Metropolitan Government Building (1.1)', () => {
    expect(TOKYO_PRESET_CODE).toBe('13');
    expect(prefectureCapital('13')).toEqual({ code: '13', latitude: 35.6895, longitude: 139.6917 });
  });

  it('finds a preset by code and returns undefined for an unknown code', () => {
    expect(prefectureCapital('01')?.latitude).toBe(43.0642);
    expect(prefectureCapital('48')).toBeUndefined();
    expect(prefectureCapital('1')).toBeUndefined();
  });

  it('freezes the table so callers cannot change it', () => {
    expect(Object.isFrozen(PREFECTURE_CAPITALS)).toBe(true);
    expect(PREFECTURE_CAPITALS.every((p) => Object.isFrozen(p))).toBe(true);
  });
});
