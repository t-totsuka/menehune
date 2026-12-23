// 公開位置の時刻帯（design.md「TimeZoneLookup」）を確かめる (6.3)。
// 国外は実際の geo-tz のデータで引く。国内は geo-tz を読まずに日本時間を返すことを、差し替えた読み込みで確かめる
import { describe, expect, it, vi } from 'vitest';
import { createTimeZoneLookup, type TimeZoneFinder } from './time-zone';

const CHIYODA = { latitude: 35.694, longitude: 139.7536 };
const PARIS = { latitude: 48.8566, longitude: 2.3522 };
const HONOLULU = { latitude: 21.3069, longitude: -157.8583 };
/** 太平洋の真ん中（赤道、西経 140 度）。陸から遠い */
const OPEN_OCEAN = { latitude: 0, longitude: -140 };

describe('createTimeZoneLookup', () => {
  it('国内の点は geo-tz を読まずに日本時間を返す', () => {
    const finder = vi.fn<TimeZoneFinder>(() => ['Europe/Paris']);
    const loadFinder = vi.fn(() => finder);
    const lookup = createTimeZoneLookup({ loadFinder });

    expect(lookup.timeZoneAt(CHIYODA, true)).toBe('Asia/Tokyo');
    // 国内の判定は座標を見ない（国外の座標でも国内なら日本時間）
    expect(lookup.timeZoneAt(PARIS, true)).toBe('Asia/Tokyo');
    expect(loadFinder).not.toHaveBeenCalled();
    expect(finder).not.toHaveBeenCalled();
  });

  it('作っただけでは geo-tz を読まず、国外の最初の呼び出しで 1 回だけ読む', () => {
    const finder = vi.fn<TimeZoneFinder>(() => ['Europe/Paris', 'Europe/Monaco']);
    const loadFinder = vi.fn(() => finder);
    const lookup = createTimeZoneLookup({ loadFinder });
    expect(loadFinder).not.toHaveBeenCalled();

    expect(lookup.timeZoneAt(PARIS, false)).toBe('Europe/Paris');
    expect(lookup.timeZoneAt(PARIS, false)).toBe('Europe/Paris');
    expect(loadFinder).toHaveBeenCalledTimes(1);
    expect(finder).toHaveBeenCalledWith(PARIS.latitude, PARIS.longitude);
  });

  it('geo-tz が何も返さなければ失敗する', () => {
    const lookup = createTimeZoneLookup({ loadFinder: () => () => [] });
    expect(() => lookup.timeZoneAt(PARIS, false)).toThrow();
  });

  describe('実際の geo-tz のデータ', () => {
    const lookup = createTimeZoneLookup();

    it('パリは Europe/Paris', () => {
      expect(lookup.timeZoneAt(PARIS, false)).toBe('Europe/Paris');
    });

    it('ホノルルは Pacific/Honolulu', () => {
      expect(lookup.timeZoneAt(HONOLULU, false)).toBe('Pacific/Honolulu');
    });

    it('外洋の点は Etc/GMT±N をそのまま返す', () => {
      expect(lookup.timeZoneAt(OPEN_OCEAN, false)).toMatch(/^Etc\/GMT[+-]\d{1,2}$/);
    });
  });
});
