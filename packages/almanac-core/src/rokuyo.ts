// 六曜（design.md「RokuyoCalc」）(2.1, 2.2)。
// - 旧暦の月と日だけで決まる：1 月 1 日と 7 月 1 日を先勝とし、月が 1 つ進むごとに 1 日の六曜も 1 つ進み、
//   月の中では 1 日ごとに先勝、友引、先負、仏滅、大安、赤口の順に進む（要件 2.1）
// - 閏月は同じ番号の月と同じ規則にする（要件 2.2）。そのため leap を見ない
// - 2033 年問題の期間（要件 2.3）は lunar.ts が決めた旧暦の日付をそのまま受け取る
// - 例外を投げない（design の Implementation Notes）
import { ROKUYO_IDS, type LunarDate, type RokuyoId } from './contract';

/**
 * 旧暦の日付の六曜 (2.1, 2.2)。design の契約の「(month + day) % 6」を、先勝から赤口の順の ROKUYO_IDS の
 * 番号に合わせたもの（1 月 1 日の month + day = 2 が先勝 = 0 番になるよう 2 を引く）。
 * month は 1〜12、day は 1〜30 の整数を前提にする（lunarDateOf の値）
 */
export function rokuyoOf(lunar: Pick<LunarDate, 'month' | 'day'>): RokuyoId {
  const index = (((lunar.month + lunar.day - 2) % 6) + 6) % 6;
  // 前提の外の値（整数でないなど）でも例外を投げず、先勝を返す
  return ROKUYO_IDS[index] ?? 'sensho';
}
