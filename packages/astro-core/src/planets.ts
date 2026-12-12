// 惑星現象の探索（design.md「MoonSearch、PlanetSearch、ApproachSearch、SunSearch」）(2.1, 2.2, 2.3, 2.4, 2.5)。
// 定義は国立天文台に合わせる（research.md）：
// - 合と衝、内合と外合：見かけの地心黄経の差 λ(惑星) − λ(太陽) が 0° と 180° になる時刻。
//   水星と金星の 0° は、地心距離が太陽より近ければ内合、遠ければ外合
// - 最大離角：SearchMaxElongation。夕方に見える（evening）なら東方、朝に見える（morning）なら西方
// - 留：見かけの地心赤経（その日の分点）の変化率が 0 になる時刻。外惑星だけ (2.4)
// 時刻は UTC で求める。窓は start を含み end を含まない。
// 窓の前後の広げ方は EventFinder（events.ts）が決めるので、ここでは渡された窓の中だけを返す
import {
  Body,
  type AstroTime,
  Ecliptic,
  EquatorFromVector,
  GeoVector,
  RotateVector,
  Rotation_EQJ_EQD,
  SearchMaxElongation,
  SunPosition,
} from 'astronomy-engine';
import {
  INNER_PLANETS,
  OUTER_PLANETS,
  PLANETS,
  type AstroEvent,
  type AstroEventKind,
  type AstroEventType,
  type PlanetId,
  type UtcWindow,
} from './contract';
import { attempt, type AstroResult } from './result';
import { findZeroCrossings, type TimeFn } from './search';

/** 惑星の関数の走査の刻み（日）。design.md「SearchKit」 */
const PLANET_STEP_DAYS = 1;
/**
 * 探索を窓の始まりより前から始める長さ（日）。始まりの時刻ちょうどの現象を走査の端や
 * SearchMaxElongation で落とさないよう、少し前から探して窓で切る
 */
const SEARCH_LEAD_DAYS = 1;
/**
 * 最大離角を見つけた後、次の探索を始めるまでの日数。同じ最大離角を見つけ直さないため。
 * 水星の最大離角どうしの間は 40 日より長い
 */
const ELONGATION_RESTART_DAYS = 1;
/** 赤経の変化率の数値微分の半幅（日）。1 時間。変化率の 0 の時刻の偏りは半幅の 2 乗に比例し、無視できる */
const RA_RATE_HALF_WIDTH_DAYS = 1 / 24;
const DAY_MS = 86_400_000;
const DEG_TO_RAD = Math.PI / 180;

const BODY_OF: Readonly<Record<PlanetId, Body>> = {
  mercury: Body.Mercury,
  venus: Body.Venus,
  mars: Body.Mars,
  jupiter: Body.Jupiter,
  saturn: Body.Saturn,
  uranus: Body.Uranus,
  neptune: Body.Neptune,
};

function isInside(at: AstroTime, window: UtcWindow): boolean {
  const ms = at.date.getTime();
  return ms >= window.start.getTime() && ms < window.end.getTime();
}

function leadWindow(window: UtcWindow): UtcWindow {
  return { start: new Date(window.start.getTime() - SEARCH_LEAD_DAYS * DAY_MS), end: window.end };
}

function planetEvent(kind: AstroEventKind, type: AstroEventType, at: AstroTime, planet: PlanetId): AstroEvent {
  // 外惑星の合だけ太陽を相手に持つ（文言「太陽と木星が合」の引数の順）。ほかは惑星 1 つ
  const bodies = type === 'conjunction' ? (['sun', planet] as const) : ([planet] as const);
  return { kind, type, at: at.date.toISOString(), bodies };
}

/**
 * 見かけの地心黄経の差 λ(惑星) − λ(太陽) の正弦。差が 0° と 180° のときに 0 になり、
 * 差そのものと違って 360° の折り返しで飛ばないので、0 を横切る点をそのまま探せる (2.1, 2.2)
 */
function longitudeDifferenceSine(body: Body): TimeFn {
  return (t) => Math.sin((Ecliptic(GeoVector(body, t, true)).elon - SunPosition(t).elon) * DEG_TO_RAD);
}

/** 見かけの地心黄経の差の余弦。正なら合（差 0°）、負なら衝（差 180°） */
function longitudeDifferenceCosine(body: Body, t: AstroTime): number {
  return Math.cos((Ecliptic(GeoVector(body, t, true)).elon - SunPosition(t).elon) * DEG_TO_RAD);
}

/** 窓の中の合と衝、内合と外合 (2.1, 2.2) */
function searchConjunctions(window: UtcWindow, kinds: ReadonlySet<AstroEventKind>): readonly AstroEvent[] {
  const events: AstroEvent[] = [];
  for (const planet of PLANETS) {
    const body = BODY_OF[planet];
    const inner = (INNER_PLANETS as readonly PlanetId[]).includes(planet);
    for (const { at } of findZeroCrossings(longitudeDifferenceSine(body), leadWindow(window), PLANET_STEP_DAYS)) {
      if (!isInside(at, window)) continue;
      if (longitudeDifferenceCosine(body, at) < 0) {
        // 水星と金星は太陽から 180° 離れないので、衝は外惑星だけ
        if (kinds.has('planet-opposition')) events.push(planetEvent('planet-opposition', 'opposition', at, planet));
        continue;
      }
      if (!kinds.has('planet-conjunction')) continue;
      if (!inner) {
        events.push(planetEvent('planet-conjunction', 'conjunction', at, planet));
        continue;
      }
      const closerThanSun = GeoVector(body, at, true).Length() < GeoVector(Body.Sun, at, true).Length();
      events.push(planetEvent('planet-conjunction', closerThanSun ? 'inferior-conjunction' : 'superior-conjunction', at, planet));
    }
  }
  return events;
}

/** 窓の中の水星と金星の最大離角 (2.3) */
function searchElongations(window: UtcWindow): readonly AstroEvent[] {
  const events: AstroEvent[] = [];
  const endMs = window.end.getTime();
  for (const planet of INNER_PLANETS) {
    let from = leadWindow(window).start;
    for (;;) {
      const elongation = SearchMaxElongation(BODY_OF[planet], from);
      if (elongation.time.date.getTime() >= endMs) break;
      if (isInside(elongation.time, window)) {
        const type: AstroEventType =
          elongation.visibility === 'evening' ? 'greatest-elongation-east' : 'greatest-elongation-west';
        events.push(planetEvent('planet-elongation', type, elongation.time, planet));
      }
      from = elongation.time.AddDays(ELONGATION_RESTART_DAYS).date;
    }
  }
  return events;
}

/** 見かけの地心赤経（その日の分点、時） */
function rightAscensionOfDate(body: Body, t: AstroTime): number {
  return EquatorFromVector(RotateVector(Rotation_EQJ_EQD(t), GeoVector(body, t, true))).ra;
}

/** 見かけの地心赤経の変化率（時/日）。赤経の 24 時の折り返しをまたいでも続くよう、差を −12〜12 時にする (2.4) */
function rightAscensionRate(body: Body): TimeFn {
  const h = RA_RATE_HALF_WIDTH_DAYS;
  return (t) => {
    const diff = rightAscensionOfDate(body, t.AddDays(h)) - rightAscensionOfDate(body, t.AddDays(-h));
    return (diff - 24 * Math.round(diff / 24)) / (2 * h);
  };
}

/** 窓の中の外惑星の留。変化率が正から負は逆行に移る留、負から正は順行に移る留 (2.4) */
function searchStations(window: UtcWindow): readonly AstroEvent[] {
  const events: AstroEvent[] = [];
  for (const planet of OUTER_PLANETS) {
    for (const { at, rising } of findZeroCrossings(rightAscensionRate(BODY_OF[planet]), leadWindow(window), PLANET_STEP_DAYS)) {
      if (!isInside(at, window)) continue;
      events.push(planetEvent('planet-station', rising ? 'station-prograde' : 'station-retrograde', at, planet));
    }
  }
  return events;
}

/**
 * 窓の中の惑星現象のうち、kinds で選ばれた種類（planet-conjunction、planet-opposition、planet-elongation、
 * planet-station）を時刻の順に返す。対象は水星から海王星の 7 惑星 (2.5)。ほかの種類は無視する。
 * 計算が例外を投げたら not-computable (9.3)
 */
export function findPlanetEvents(window: UtcWindow, kinds: ReadonlySet<AstroEventKind>): AstroResult<readonly AstroEvent[]> {
  return attempt(() => {
    if (!(window.start.getTime() < window.end.getTime())) return [];
    const events: AstroEvent[] = [];
    if (kinds.has('planet-conjunction') || kinds.has('planet-opposition')) events.push(...searchConjunctions(window, kinds));
    if (kinds.has('planet-elongation')) events.push(...searchElongations(window));
    if (kinds.has('planet-station')) events.push(...searchStations(window));
    return events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  });
}
