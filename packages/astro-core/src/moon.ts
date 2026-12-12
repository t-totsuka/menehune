// 月の現象の探索（design.md「MoonSearch、PlanetSearch、ApproachSearch、SunSearch」）(1.1, 1.2, 1.3)。
// 定義は国立天文台に合わせる（research.md）：
// - 朔弦望：月と太陽の視黄経の差が 0°、90°、180°、270°（SearchMoonQuarter／NextMoonQuarter）
// - 近地点と遠地点：地心距離の極小と極大（SearchLunarApsis／NextLunarApsis）
// - 最北と最南：地心の月の位置をその日の分点の赤道座標に回した赤緯の極大と極小（findExtrema）
// 時刻は UTC で求め、日本時間への変換は表示のときに行う (1.4)。窓は start を含み end を含まない。
// 窓の前後の広げ方は EventFinder（events.ts）が決めるので、ここでは渡された窓の中だけを返す
import {
  ApsisKind,
  type AstroTime,
  EquatorFromVector,
  GeoMoon,
  NextLunarApsis,
  NextMoonQuarter,
  RotateVector,
  Rotation_EQJ_EQD,
  SearchLunarApsis,
  SearchMoonQuarter,
} from 'astronomy-engine';
import type { AstroEvent, AstroEventKind, AstroEventType, UtcWindow } from './contract';
import { attempt, type AstroResult } from './result';
import { findExtrema, type TimeFn } from './search';

/** 月の関数の走査の刻み（日）。design.md「SearchKit」 */
const MOON_STEP_DAYS = 0.25;
/**
 * 探索を窓の始まりより前から始める長さ（日）。astronomy-engine の探索は始まりの時刻ちょうどの現象を
 * 落とすことがあるので、少し前から探して窓で切る
 */
const SEARCH_LEAD_DAYS = 1;
const DAY_MS = 86_400_000;

/** MoonQuarter.quarter（0〜3）の順 */
const QUARTER_TYPES: readonly AstroEventType[] = ['new-moon', 'first-quarter', 'full-moon', 'last-quarter'];

function isInside(at: AstroTime, window: UtcWindow): boolean {
  const ms = at.date.getTime();
  return ms >= window.start.getTime() && ms < window.end.getTime();
}

function moonEvent(kind: AstroEventKind, type: AstroEventType, at: AstroTime): AstroEvent {
  return { kind, type, at: at.date.toISOString(), bodies: ['moon'] };
}

function leadStart(window: UtcWindow): Date {
  return new Date(window.start.getTime() - SEARCH_LEAD_DAYS * DAY_MS);
}

/** 窓の中の朔・上弦・望・下弦 (1.1)。朔の一覧（sun.ts の findNewMoons）もこの関数を使う (5.2) */
export function searchMoonPhases(window: UtcWindow): readonly AstroEvent[] {
  const events: AstroEvent[] = [];
  const endMs = window.end.getTime();
  for (let quarter = SearchMoonQuarter(leadStart(window)); quarter.time.date.getTime() < endMs; quarter = NextMoonQuarter(quarter)) {
    const type = QUARTER_TYPES[quarter.quarter];
    if (type === undefined) throw new Error(`Unexpected moon quarter: ${String(quarter.quarter)}`);
    if (isInside(quarter.time, window)) events.push(moonEvent('moon-phase', type, quarter.time));
  }
  return events;
}

/** 窓の中の近地点と遠地点 (1.2) */
function searchApsides(window: UtcWindow): readonly AstroEvent[] {
  const events: AstroEvent[] = [];
  const endMs = window.end.getTime();
  for (let apsis = SearchLunarApsis(leadStart(window)); apsis.time.date.getTime() < endMs; apsis = NextLunarApsis(apsis)) {
    const type: AstroEventType = apsis.kind === ApsisKind.Pericenter ? 'perigee' : 'apogee';
    if (isInside(apsis.time, window)) events.push(moonEvent('moon-apsis', type, apsis.time));
  }
  return events;
}

/** 地心の月の赤緯（度）。J2000 の赤道座標をその日の分点の赤道座標に回して求める (1.3) */
const declinationOfDate: TimeFn = (t) => EquatorFromVector(RotateVector(Rotation_EQJ_EQD(t), GeoMoon(t))).dec;

/** 窓の中の赤緯の極大（最北）と極小（最南） (1.3) */
function searchDeclinationExtrema(window: UtcWindow): readonly AstroEvent[] {
  // 窓の始まりちょうどの極値を走査の端で落とさないよう、前から探して窓で切る
  const widened: UtcWindow = { start: leadStart(window), end: window.end };
  const north = findExtrema(declinationOfDate, widened, MOON_STEP_DAYS, 'max').map(({ at }) =>
    moonEvent('moon-declination', 'max-north', at),
  );
  const south = findExtrema(declinationOfDate, widened, MOON_STEP_DAYS, 'min').map(({ at }) =>
    moonEvent('moon-declination', 'max-south', at),
  );
  return [...north, ...south].filter((event) => {
    const ms = Date.parse(event.at);
    return ms >= window.start.getTime() && ms < window.end.getTime();
  });
}

/**
 * 窓の中の月の現象のうち、kinds で選ばれた種類（moon-phase、moon-apsis、moon-declination）を時刻の順に返す。
 * ほかの種類は無視する。計算が例外を投げたら not-computable (9.3)
 */
export function findMoonEvents(window: UtcWindow, kinds: ReadonlySet<AstroEventKind>): AstroResult<readonly AstroEvent[]> {
  return attempt(() => {
    if (!(window.start.getTime() < window.end.getTime())) return [];
    const events: AstroEvent[] = [];
    if (kinds.has('moon-phase')) events.push(...searchMoonPhases(window));
    if (kinds.has('moon-apsis')) events.push(...searchApsides(window));
    if (kinds.has('moon-declination')) events.push(...searchDeclinationExtrema(window));
    return events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  });
}
