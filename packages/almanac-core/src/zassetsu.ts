// 雑節（design.md「ZassetsuCalc」）(5.1–5.6)。
// - 節分は立春の前日、彼岸の入りは春分・秋分の日の 3 日前 (5.1, 5.2)
// - 社日は春分・秋分の日に最も近い戊の日。前後の戊の日が同じだけ（5 日）離れているときは、春分・秋分の瞬間の
//   日本時間の時が 12 未満（午前）なら前、12 以上（午後）なら後（明治 14 年暦以後の規則）(5.3)
// - 八十八夜・二百十日・二百二十日は、立春の日を 1 日目に数えて 88・210・220 日目（立春の日に 87・209・219 日を足す）(5.4)
// - 入梅 80°、半夏生 100°、土用の入りは 297°（冬）・27°（春）・117°（夏）・207°（秋）の瞬間を含む日本時間の日 (5.5, 5.6)
// 黄経の瞬間は solar-terms.ts の findTermTimes で求めた TermTimes で受け取る。立春 315°・春分 0°・秋分 180° は
// 七十二候の角度（KOU_LONGITUDES）に含まれるので、呼び出し側は KOU_LONGITUDES と ZASSETSU_LONGITUDES を合わせて求める
import { addDays, eventDateOf, eventHourOf, sexagenaryDayIndex } from './calendar-date';
import { ZASSETSU_IDS, type ZassetsuId } from './contract';
import type { TermTimes } from './solar-terms';

/** 黄経の瞬間を含む日がそのまま雑節の日になるもの (5.5, 5.6) */
const LONGITUDE_ZASSETSU: readonly (readonly [number, ZassetsuId])[] = [
  [80, 'nyubai'],
  [100, 'hangesho'],
  [297, 'doyo-winter'],
  [27, 'doyo-spring'],
  [117, 'doyo-summer'],
  [207, 'doyo-autumn'],
];

/** 入梅・半夏生・土用の入りの黄経（度）。七十二候の角度とあわせて findTermTimes に渡す (5.5, 5.6) */
export const ZASSETSU_LONGITUDES: readonly number[] = Object.freeze(LONGITUDE_ZASSETSU.map(([longitude]) => longitude));

const RISSHUN = 315;
const SHUNBUN = 0;
const SHUBUN = 180;

/** 立春の日からの日数（立春を 1 日目に数えて n 日目は n - 1 日後）(5.4) */
const FROM_RISSHUN: readonly (readonly [number, ZassetsuId])[] = [
  [-1, 'setsubun'],
  [87, 'hachijuhachiya'],
  [209, 'nihyakutoka'],
  [219, 'nihyakuhatsuka'],
];

/** 彼岸の入りは春分・秋分の日の 3 日前 (5.2) */
const HIGAN_OFFSET = -3;

/** 十干で戊は甲から 4 番目（0 始まり）(5.3) */
const TSUCHINOE = 4;
const STEMS = 10;
/** 前後の戊の日が同じだけ離れるときの日数 */
const TIE_DISTANCE = STEMS / 2;
/** 社日の同点で、日本時間のこの時より前を午前とする (5.3) */
const NOON_HOUR = 12;

/** 春分・秋分の瞬間（UTC の ISO）から社日の日付を求める (5.3) */
function shanichiOf(equinox: string): string {
  const date = eventDateOf(equinox);
  // 次の戊の日（その日を含む）までの日数。0 ならその日が戊の日
  const forward = (((TSUCHINOE - (sexagenaryDayIndex(date) % STEMS)) % STEMS) + STEMS) % STEMS;
  if (forward < TIE_DISTANCE) return addDays(date, forward);
  if (forward > TIE_DISTANCE) return addDays(date, forward - STEMS);
  return eventHourOf(equinox) < NOON_HOUR ? addDays(date, -TIE_DISTANCE) : addDays(date, TIE_DISTANCE);
}

/** terms[longitude] の瞬間のうち、日本時間の日付が year の年にあるもの */
function timesInYear(terms: TermTimes, longitude: number, year: number): readonly string[] {
  const prefix = `${String(year).padStart(4, '0')}-`;
  return (terms[longitude] ?? []).filter((at) => eventDateOf(at).startsWith(prefix));
}

/**
 * year の年の雑節を、日本時間の日付ごとに ZASSETSU_IDS の順で求める (5.1–5.6)。
 * terms には KOU_LONGITUDES と ZASSETSU_LONGITUDES の角度の瞬間を、year の年を含む窓で求めて渡す（窓が年の外に
 * 広がっていてもよい。年の外の日は入れない）。
 * 例外は投げない（design.md の Implementation Notes）。terms に角度が抜けているときは、その角度から決まる雑節を入れない
 */
export function zassetsuOfYear(year: number, terms: TermTimes): ReadonlyMap<string, readonly ZassetsuId[]> {
  const prefix = `${String(year).padStart(4, '0')}-`;
  const found: [string, ZassetsuId][] = [];

  for (const risshun of timesInYear(terms, RISSHUN, year)) {
    const date = eventDateOf(risshun);
    for (const [days, id] of FROM_RISSHUN) found.push([addDays(date, days), id]);
  }
  for (const [longitude, higan, shanichi] of [
    [SHUNBUN, 'higan-spring', 'shanichi-spring'],
    [SHUBUN, 'higan-autumn', 'shanichi-autumn'],
  ] as const) {
    for (const equinox of timesInYear(terms, longitude, year)) {
      found.push([addDays(eventDateOf(equinox), HIGAN_OFFSET), higan]);
      found.push([shanichiOf(equinox), shanichi]);
    }
  }
  for (const [longitude, id] of LONGITUDE_ZASSETSU) {
    for (const at of timesInYear(terms, longitude, year)) found.push([eventDateOf(at), id]);
  }

  const byDate = new Map<string, ZassetsuId[]>();
  // 節分（立春の前日）などが年の外に出ることは対象期間ではないが、出たら入れない
  for (const [date, id] of found) {
    if (!date.startsWith(prefix)) continue;
    const ids = byDate.get(date) ?? [];
    if (!ids.includes(id)) ids.push(id);
    byDate.set(date, ids);
  }
  for (const ids of byDate.values()) ids.sort((a, b) => ZASSETSU_IDS.indexOf(a) - ZASSETSU_IDS.indexOf(b));
  return byDate;
}
