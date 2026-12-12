// 六曜（design.md「RokuyoCalc」）の単体テスト (2.1, 2.2)。
// - 各月の 1 日：1 月と 7 月が先勝、2 月と 8 月が友引、……、6 月と 12 月が赤口（要件 2.1）
// - 日ごとの進み方：1 日ごとに先勝、友引、先負、仏滅、大安、赤口の順に進み、赤口の次は先勝に戻る
// - 閏月：同じ番号の月と同じ規則（要件 2.2）
// 2033 年問題の期間（要件 2.3）は旧暦の日付を決める側（lunar.ts）の受け持ちで、ここでは月と日だけを見る
import { describe, expect, it } from 'vitest';
import { ROKUYO_IDS, type LunarDate, type RokuyoId } from './contract';
import { rokuyoOf } from './rokuyo';

/** 各月の 1 日の六曜の期待値（要件 2.1 の文をそのまま表にしたもの） */
const FIRST_DAY: readonly (readonly [number, RokuyoId])[] = [
  [1, 'sensho'],
  [2, 'tomobiki'],
  [3, 'sakimake'],
  [4, 'butsumetsu'],
  [5, 'taian'],
  [6, 'shakko'],
  [7, 'sensho'],
  [8, 'tomobiki'],
  [9, 'sakimake'],
  [10, 'butsumetsu'],
  [11, 'taian'],
  [12, 'shakko'],
];

function lunar(month: number, day: number, leap = false): LunarDate {
  return { month, day, leap, ambiguous: false };
}

describe('rokuyoOf', () => {
  it.each(FIRST_DAY)('%i 月 1 日は %s', (month, expected) => {
    expect(rokuyoOf({ month, day: 1 })).toBe(expected);
  });

  it('1 日ごとに先勝から赤口の順に進み、赤口の次は先勝に戻る（すべての月の 1〜30 日）', () => {
    for (let month = 1; month <= 12; month += 1) {
      const first = ROKUYO_IDS.indexOf(rokuyoOf({ month, day: 1 }));
      for (let day = 1; day <= 30; day += 1) {
        expect(rokuyoOf({ month, day }), `${String(month)} 月 ${String(day)} 日`).toBe(ROKUYO_IDS[(first + day - 1) % 6]);
      }
    }
  });

  it('既知の日の六曜：1 月の 1〜7 日と、月末の日', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((day) => rokuyoOf({ month: 1, day }))).toEqual([
      'sensho',
      'tomobiki',
      'sakimake',
      'butsumetsu',
      'taian',
      'shakko',
      'sensho',
    ]);
    // 6 月 30 日：赤口から 29 日進む → 29 % 6 = 5 → 赤口の 5 つ先は大安
    expect(rokuyoOf({ month: 6, day: 30 })).toBe('taian');
    // 12 月 29 日：赤口から 28 日進む → 28 % 6 = 4 → 赤口の 4 つ先は仏滅
    expect(rokuyoOf({ month: 12, day: 29 })).toBe('butsumetsu');
  });

  it('閏月は同じ番号の月と同じ規則にする（2023 年の閏 2 月、2025 年の閏 6 月など、すべての月と日）', () => {
    // 閏 2 月 1 日は友引、閏 6 月 1 日は赤口
    expect(rokuyoOf(lunar(2, 1, true))).toBe('tomobiki');
    expect(rokuyoOf(lunar(6, 1, true))).toBe('shakko');
    for (let month = 1; month <= 12; month += 1) {
      for (let day = 1; day <= 30; day += 1) {
        expect(rokuyoOf(lunar(month, day, true)), `閏 ${String(month)} 月 ${String(day)} 日`).toBe(rokuyoOf(lunar(month, day)));
      }
    }
  });

  it('LunarDate をそのまま受け取れる（2033 年問題の期間の日も月と日だけで決まる）', () => {
    const date: LunarDate = { month: 11, day: 1, leap: true, ambiguous: true };
    expect(rokuyoOf(date)).toBe('taian');
  });
});
