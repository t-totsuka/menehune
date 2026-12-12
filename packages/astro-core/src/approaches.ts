// 接近の探索（design.md「MoonSearch、PlanetSearch、ApproachSearch、SunSearch」）(3.1, 3.2, 3.3)。
// 定義（research.md「接近は地心の角距離の極小で求める」）：
// - 見かけの地心の方向（光行差を含む GeoVector(body, t, true)）の角距離が極小になる時刻を探し、
//   そのときの角距離が、月と惑星は 5° 以内、惑星どうしは 2° 以内のものを接近にする
// - 組は月と 7 惑星の 7 組と、7 惑星どうしの 21 組。国立天文台の「月との合」「惑星の合」は赤経の合で
//   別の定義なので、照合の対象にしない（要件 10 にも含めない）
// 時刻は UTC で求める。窓は start を含み end を含まない。
// 窓の前後の広げ方は EventFinder（events.ts）が決めるので、ここでは渡された窓の中だけを返す
import { Body, type AstroTime, GeoVector, type Vector } from 'astronomy-engine';
import { PLANETS, type AstroEvent, type BodyId, type PlanetId, type UtcWindow } from './contract';
import { attempt, type AstroResult } from './result';
import { findExtrema, type TimeFn } from './search';

/** 月を含む組の関数の走査の刻み（日）。design.md「SearchKit」の月の関数の刻み */
const MOON_STEP_DAYS = 0.25;
/** 惑星どうしの組の関数の走査の刻み（日）。design.md「SearchKit」の惑星の関数の刻み */
const PLANET_STEP_DAYS = 1;
/** 月と惑星の接近の角距離の上限（度、含む）(3.1) */
export const MOON_PLANET_LIMIT_DEG = 5;
/** 惑星どうしの接近の角距離の上限（度、含む）(3.2) */
export const PLANET_PAIR_LIMIT_DEG = 2;
/**
 * 探索を窓の始まりより前から始める長さ（日）。始まりの時刻ちょうどの極小を走査の端で落とさないよう、
 * 少し前から探して窓で切る
 */
const SEARCH_LEAD_DAYS = 1;
const DAY_MS = 86_400_000;
const RAD_TO_DEG = 180 / Math.PI;

const BODY_OF: Readonly<Record<'moon' | PlanetId, Body>> = {
  moon: Body.Moon,
  mercury: Body.Mercury,
  venus: Body.Venus,
  mars: Body.Mars,
  jupiter: Body.Jupiter,
  saturn: Body.Saturn,
  uranus: Body.Uranus,
  neptune: Body.Neptune,
};

interface ApproachPair {
  /** 名前の文言「{body1}と{body2}が接近」の引数の順 */
  readonly bodies: readonly ['moon' | PlanetId, PlanetId];
  readonly stepDays: number;
  readonly limitDeg: number;
}

/**
 * 接近を探す組の順。月と惑星（PLANETS の順）の 7 組の後に、惑星どうしの 21 組を PLANETS の順の
 * 前の惑星を先にして並べる（例 ['mercury', 'venus']、['venus', 'jupiter']）(3.3)。
 * 同じ時刻の接近はこの順で返す
 */
export const APPROACH_PAIRS: readonly ApproachPair[] = Object.freeze([
  ...PLANETS.map((planet): ApproachPair => ({ bodies: ['moon', planet], stepDays: MOON_STEP_DAYS, limitDeg: MOON_PLANET_LIMIT_DEG })),
  ...PLANETS.flatMap((first, i) =>
    PLANETS.slice(i + 1).map(
      (second): ApproachPair => ({ bodies: [first, second], stepDays: PLANET_STEP_DAYS, limitDeg: PLANET_PAIR_LIMIT_DEG }),
    ),
  ),
]);

/**
 * 2 つの方向の角距離（度）。acos は小さな角で精度が落ちるので、外積の大きさと内積の atan2 で求める
 */
function angleBetween(a: Vector, b: Vector): number {
  const cx = a.y * b.z - a.z * b.y;
  const cy = a.z * b.x - a.x * b.z;
  const cz = a.x * b.y - a.y * b.x;
  const dot = a.x * b.x + a.y * b.y + a.z * b.z;
  return Math.atan2(Math.hypot(cx, cy, cz), dot) * RAD_TO_DEG;
}

/** 見かけの地心の方向（光行差を含む）の角距離（度）(3.1, 3.2) */
function apparentSeparation(first: Body, second: Body): TimeFn {
  return (t: AstroTime) => angleBetween(GeoVector(first, t, true), GeoVector(second, t, true));
}

function isInside(at: AstroTime, window: UtcWindow): boolean {
  const ms = at.date.getTime();
  return ms >= window.start.getTime() && ms < window.end.getTime();
}

/**
 * 窓の中の接近（close-approach）を時刻の順に返す。月と 7 惑星は角距離 5° 以内、7 惑星どうしは 2° 以内の
 * 極小 (3.1, 3.2, 3.3)。separationDeg は極小のときの角距離。同じ時刻なら APPROACH_PAIRS の順。
 * 計算が例外を投げたら not-computable (9.3)
 */
export function findCloseApproaches(window: UtcWindow): AstroResult<readonly AstroEvent[]> {
  return attempt(() => {
    if (!(window.start.getTime() < window.end.getTime())) return [];
    const lead: UtcWindow = { start: new Date(window.start.getTime() - SEARCH_LEAD_DAYS * DAY_MS), end: window.end };
    const events: AstroEvent[] = [];
    for (const { bodies, stepDays, limitDeg } of APPROACH_PAIRS) {
      const separation = apparentSeparation(BODY_OF[bodies[0]], BODY_OF[bodies[1]]);
      // 極小は角距離の微分が負から正へ変わる点なので、窓の端で単調なだけのものは拾わない
      for (const { at, value } of findExtrema(separation, lead, stepDays, 'min')) {
        if (!isInside(at, window) || value > limitDeg) continue;
        const pair: readonly BodyId[] = [bodies[0], bodies[1]];
        events.push({ kind: 'close-approach', type: 'close-approach', at: at.date.toISOString(), bodies: pair, separationDeg: value });
      }
    }
    // Array.prototype.sort は安定なので、同じ時刻は組の順のまま
    return events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  });
}
