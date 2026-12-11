// 暦のための太陽黄経と朔の探索（design.md「MoonSearch、PlanetSearch、ApproachSearch、SunSearch」の SunSearch）(5.1, 5.2)。
// almanac-calendar（040）が二十四節気や朔を求めるために使う。
// - 太陽黄経：太陽の視黄経（その日の分点）が指定の値に達する時刻を、SearchSunLongitude を窓の中で区切って繰り返して求める
// - 朔：月の現象の新月と同じ関数（moon.ts の searchMoonPhases）を使い、値を食い違わせない
// 時刻は UTC の ISO 文字列で返す。窓は start を含み end を含まない
import { SearchSunLongitude } from 'astronomy-engine';
import type { UtcWindow } from './contract';
import { searchMoonPhases } from './moon';
import { attempt, type AstroResult } from './result';

/**
 * 探索を窓の始まりより前から始める長さ（日）。astronomy-engine の探索は始まりの時刻ちょうどの現象を
 * 落とすことがあるので、少し前から探して窓で切る（moon.ts と同じ）
 */
const SEARCH_LEAD_DAYS = 1;
/**
 * 1 回の SearchSunLongitude で探す長さ（日）。Search は区間の両端で符号が負から正に変わるときだけ 0 を探すので、
 * 黄経の差の折り返し（+180° から −180°）を挟まず、1 区間に 0 が 2 つ入らないよう、半年より十分短く区切る
 */
const SEARCH_CHUNK_DAYS = 30;
const DAY_MS = 86_400_000;

function isInside(ms: number, window: UtcWindow): boolean {
  return ms >= window.start.getTime() && ms < window.end.getTime();
}

/**
 * 太陽の視黄経が longitudeDeg（0 以上 360 未満）に達するすべての時刻 (5.1)。
 * 黄経が範囲の外か有限でなければ invalid-input、計算が例外を投げたら not-computable (9.3)
 */
export function findSunLongitudeTimes(longitudeDeg: number, window: UtcWindow): AstroResult<readonly string[]> {
  if (!Number.isFinite(longitudeDeg) || longitudeDeg < 0 || longitudeDeg >= 360) {
    return { ok: false, error: { code: 'invalid-input', detail: `Sun longitude out of range: ${String(longitudeDeg)}` } };
  }
  return attempt(() => {
    const times: string[] = [];
    const endMs = window.end.getTime();
    for (let fromMs = window.start.getTime() - SEARCH_LEAD_DAYS * DAY_MS; fromMs < endMs; fromMs += SEARCH_CHUNK_DAYS * DAY_MS) {
      const limitDays = Math.min(SEARCH_CHUNK_DAYS, (endMs - fromMs) / DAY_MS);
      const found = SearchSunLongitude(longitudeDeg, new Date(fromMs), limitDays);
      if (found !== null && isInside(found.date.getTime(), window)) times.push(found.date.toISOString());
    }
    return times;
  });
}

/** 窓の中の朔の時刻 (5.2)。月の現象の新月（findMoonEvents の new-moon）と同じ値を返す */
export function findNewMoons(window: UtcWindow): AstroResult<readonly string[]> {
  return attempt(() => {
    if (!(window.start.getTime() < window.end.getTime())) return [];
    return searchMoonPhases(window)
      .filter((event) => event.type === 'new-moon')
      .map((event) => event.at);
  });
}
