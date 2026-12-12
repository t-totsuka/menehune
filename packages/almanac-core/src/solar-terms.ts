// 二十四節気と七十二候（design.md「SolarTerms」）(4.1, 4.2, 4.3)。
// - 太陽の視黄経が指定の角度に達する瞬間を、030 の findSunLongitudeTimes で角度ごとに求める
// - 瞬間は calendar-date.ts の eventDateOf で日本時間の日付に直してから日に割り当てる（「ある瞬間を含む日」）
// - 七十二候は 315° から 5° ごとの 72 の角度。そのうち 15° の倍数が二十四節気で、候 3 つに 1 つが節気の候
// - 各日の候は、その日以前で最も近い候の始まりの日で決め、始まりの日を 1 日目に数える。年をまたぐ候は、
//   呼び出し側が計算の窓を前後に広げ（前の年の 11 月 1 日から次の年の 5 月 1 日まで。年末の旧暦の月の番号に次の年の春分の月が要るため。almanac.ts の windowOf）、前の年の始まりを含めて渡す
import { findSunLongitudeTimes, type AstroResult, type UtcWindow } from '@menehune/astro-core';
import { daysBetween, eventDateOf } from './calendar-date';
import { KOU_IDS, SEKKI_IDS, type AlmanacDay, type SekkiId } from './contract';

/** 黄経（度）ごとの、太陽の視黄経がその値に達する瞬間（UTC の ISO の昇順） */
export interface TermTimes {
  readonly [longitudeDeg: number]: readonly string[];
}

/** 七十二候の始まりの黄経。KOU_IDS と同じ順（k01 が 315°、5° ごとに 360° で折り返して k72 が 310°）(4.2) */
export const KOU_LONGITUDES: readonly number[] = Object.freeze(KOU_IDS.map((_, index) => (315 + index * 5) % 360));

/** 1 つの候が何個おきに節気の候になるか（15° ÷ 5°） */
const KOU_PER_SEKKI = 3;

/** 候の日数の上限。候は約 5.07 日なので、始まりの日を 1 日目に数えて 6 日を超えることはない (4.3) */
const MAX_KOU_DAYS = 6;

/**
 * 窓の中で、太陽の視黄経が各角度に達する瞬間を求める (4.1, 4.2)。
 * どれか 1 つの角度で失敗したら、その失敗（invalid-input か not-computable）をそのまま返す
 */
export function findTermTimes(window: UtcWindow, longitudes: readonly number[]): AstroResult<TermTimes> {
  const terms: Record<number, readonly string[]> = {};
  for (const longitude of longitudes) {
    const result = findSunLongitudeTimes(longitude, window);
    if (!result.ok) return result;
    terms[longitude] = result.value;
  }
  return { ok: true, value: terms };
}

interface KouStart {
  /** 日本時間の YYYY-MM-DD */
  readonly date: string;
  /** KOU_IDS の添字 */
  readonly index: number;
}

/** terms から七十二候の始まりの日を集め、日付の昇順に並べる */
function kouStartsOf(terms: TermTimes): readonly KouStart[] {
  const starts = KOU_LONGITUDES.flatMap((longitude, index) => (terms[longitude] ?? []).map((at) => ({ date: eventDateOf(at), index })));
  return starts.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** starts（昇順）のうち、date 以前で最も近い始まり。なければ undefined */
function latestStartOnOrBefore(starts: readonly KouStart[], date: string): KouStart | undefined {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((starts[middle]?.date ?? '') <= date) low = middle + 1;
    else high = middle;
  }
  return starts[low - 1];
}

/**
 * 各日の二十四節気（節気の日だけ。ほかは null）と、候、候の何日目か、候の始まりの日かを求める (4.1, 4.2, 4.3)。
 * terms には KOU_LONGITUDES の角度の瞬間を、dates のどの日よりも前の候の始まりを含む窓で求めて渡す。
 * 例外は投げない（design.md の Implementation Notes）。その日以前に候の始まりがない日と、terms の角度が抜けて
 * 候の日数が 6 日を超える日は、窓や入力の誤りとして Map に入れない。
 * 呼び出し側（2.7）は dates のすべてが Map にあることを確かめ、欠けていれば not-computable にする
 */
export function sekkiAndKouByDate(dates: readonly string[], terms: TermTimes): ReadonlyMap<string, { sekki: SekkiId | null; kou: AlmanacDay['kou'] }> {
  const starts = kouStartsOf(terms);
  const result = new Map<string, { sekki: SekkiId | null; kou: AlmanacDay['kou'] }>();
  for (const date of dates) {
    const start = latestStartOnOrBefore(starts, date);
    const id = start === undefined ? undefined : KOU_IDS[start.index];
    if (start === undefined || id === undefined) continue;
    const day = daysBetween(start.date, date) + 1;
    if (day > MAX_KOU_DAYS) continue;
    const isStart = start.date === date;
    // 節気の日は、節気に重なる候（3 つに 1 つ）の始まりの日と同じ（どちらも同じ 15° の倍数の瞬間から決まる）
    const sekki = isStart && start.index % KOU_PER_SEKKI === 0 ? (SEKKI_IDS[start.index / KOU_PER_SEKKI] ?? null) : null;
    result.set(date, { sekki, kou: { id, day, start: isStart } });
  }
  return result;
}
