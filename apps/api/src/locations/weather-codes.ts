// WMO の天気の符号を天候の 8 区分にする表（design.md「WeatherProvider」）(7.4)。
// Open-Meteo の weather_code（WMO 4677 の 0〜99 の一部）を受け、表にない符号は null を返す（呼ぶ側が応答の誤りにする）。
// JMA のモデルの符号には雷と霧が出ないが、区分が表示に出ないだけで問題はない（research.md「Open-Meteo」）
import type { WeatherCondition } from '@menehune/shared';

/** 区分ごとの符号。設計の表のまま */
const CODE_RANGES: ReadonlyArray<readonly [WeatherCondition, readonly number[]]> = [
  ['clear', [0, 1]],
  ['partly-cloudy', [2]],
  ['cloudy', [3]],
  ['fog', [45, 48]],
  ['drizzle', [51, 52, 53, 54, 55, 56, 57]],
  ['rain', [61, 62, 63, 64, 65, 66, 67, 80, 81, 82]],
  ['snow', [71, 72, 73, 74, 75, 76, 77, 85, 86]],
  ['thunderstorm', [95, 96, 97, 98, 99]],
];

const CONDITION_BY_CODE: ReadonlyMap<number, WeatherCondition> = new Map(
  CODE_RANGES.flatMap(([condition, codes]) => codes.map((code) => [code, condition] as const)),
);

/** WMO の符号の区分。整数でない値と表にない符号は null */
export function conditionOfWmoCode(code: number): WeatherCondition | null {
  if (!Number.isInteger(code)) return null;
  return CONDITION_BY_CODE.get(code) ?? null;
}
