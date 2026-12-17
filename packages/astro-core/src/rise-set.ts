// 日月の出没（design.md「RiseSetCalc」）(4.1–4.5)。
// 国立天文台 暦計算室と同じ定義で求める (4.2)：太陽は上縁、月は中心が地平線に接する時刻で、水平の大気差は 35′8″。
// astronomy-engine の SearchRiseSet は月も上縁、大気差 34′ なので使わず、SearchAltitude（地表から見た中心の
// 大気差を含まない高度）に次の高度を与える（research.md：東京 2027-01-10 の月の出 国立天文台 8:19、計算 08:19:20）
// - 太陽：−(35′8″ + その日の視半径)
// - 月：−35′8″
// - 標高が 0 より大きいときは、地平線の伏角（眼高差）2.12′√h を、さらに低い側へ加える
// 日の範囲は timeZone の 0 時から翌日の 0 時（夏時間の切り替わりの日は 23 時間・25 時間）。
// その中の最初の出と最初の入りを返し、なければ null (4.3, 4.4)
import { Body, Equator, Horizon, KM_PER_AU, Observer as EngineObserver, SearchAltitude, type AstroTime } from 'astronomy-engine';
import type { BodyRiseSet, Observer, RiseSetDay, UtcWindow } from './contract';
import { attempt, type AstroResult } from './result';
import { zonedDateRangeToUtc } from './time';

const DAY_MS = 86_400_000;
/** 水平の大気差 35′8″（度）(4.2) */
const HORIZONTAL_REFRACTION_DEG = (35 + 8 / 60) / 60;
/** 地平線の伏角の係数（度/√m）。国立天文台の眼高差 2.12′√h */
const DIP_DEG_PER_SQRT_METER = 2.12 / 60;
/** 太陽の半径（km）。視半径を地心距離から求めるため */
const SUN_RADIUS_KM = 696_000;

type RiseSetBody = Body.Sun | Body.Moon;

function invalid(detail: string): AstroResult<RiseSetDay> {
  return { ok: false, error: { code: 'invalid-input', detail } };
}

/** 緯度経度と標高を確かめる。不正なら英語の理由、正しければ null (4.5) */
function observerProblem(observer: Observer): string | null {
  const { latitude, longitude, heightMeters } = observer;
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) return `Latitude out of range: ${String(latitude)}`;
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) return `Longitude out of range: ${String(longitude)}`;
  if (!Number.isFinite(heightMeters) || heightMeters < 0) return `Height out of range: ${String(heightMeters)}`;
  return null;
}

/** 地表から見た天体の中心の高度（度。大気差を含まない） */
function topocentricAltitude(body: RiseSetBody, at: Date | AstroTime, observer: EngineObserver): number {
  const ofDate = Equator(body, at, observer, true, true);
  return Horizon(at, observer, ofDate.ra, ofDate.dec).altitude;
}

/** 太陽の視半径（度）。日の中ほどの地心距離で求める（1 日の変化は 0.1″ に満たない） */
function solarSemidiameterDeg(at: Date): number {
  const geocenter = new EngineObserver(0, 0, 0);
  const distanceKm = Equator(Body.Sun, at, geocenter, true, true).dist * KM_PER_AU;
  return (Math.asin(SUN_RADIUS_KM / distanceKm) * 180) / Math.PI;
}

/** 地平線の伏角（度）。標高 0 では 0 */
function horizonDipDeg(observer: Observer): number {
  return observer.heightMeters > 0 ? DIP_DEG_PER_SQRT_METER * Math.sqrt(observer.heightMeters) : 0;
}

/**
 * 太陽の出没とみなす中心の高度（度）(4.2)：−(35′8″ + at の視半径 + 地平線の伏角)。
 * 日の出・日の入りと同じ定義で、星図の昼間の判定（050 の design.md「AstroSky」）が使う。
 * パッケージの中だけで使い、公開の入口（index.ts）からは書き出さない
 */
export function sunHorizonAltitudeDeg(at: Date, observer: Observer): number {
  return -(HORIZONTAL_REFRACTION_DEG + solarSemidiameterDeg(at) + horizonDipDeg(observer));
}

/** 出没とみなす中心の高度（度）(4.2)。太陽の視半径は日の中ほどで求める */
function targetAltitudeDeg(body: RiseSetBody, observer: Observer, day: UtcWindow): number {
  if (body === Body.Sun) {
    const midday = new Date((day.start.getTime() + day.end.getTime()) / 2);
    return sunHorizonAltitudeDeg(midday, observer);
  }
  return -(HORIZONTAL_REFRACTION_DEG + horizonDipDeg(observer));
}

/**
 * 日の範囲の中の最初の出（direction=+1）か入り（−1）。SearchAltitude は始まりから limitDays の中で
 * 最初に高度を横切る時刻を返し、範囲を越えれば null を返す
 */
function searchCrossing(body: RiseSetBody, observer: EngineObserver, direction: 1 | -1, day: UtcWindow, altitude: number): string | null {
  const limitDays = (day.end.getTime() - day.start.getTime()) / DAY_MS;
  const found = SearchAltitude(body, observer, direction, day.start, limitDays, altitude);
  if (found === null) return null;
  const ms = found.date.getTime();
  return ms >= day.start.getTime() && ms < day.end.getTime() ? found.date.toISOString() : null;
}

function bodyRiseSet(body: RiseSetBody, observer: Observer, day: UtcWindow): BodyRiseSet {
  const engineObserver = new EngineObserver(observer.latitude, observer.longitude, observer.heightMeters);
  const altitude = targetAltitudeDeg(body, observer, day);
  return {
    rise: searchCrossing(body, engineObserver, 1, day, altitude),
    set: searchCrossing(body, engineObserver, -1, day, altitude),
    aboveHorizonAtStart: topocentricAltitude(body, day.start, engineObserver) > altitude,
  };
}

/**
 * date（timeZone での YYYY-MM-DD）の日の出・日の入り・月の出・月の入り (4.1–4.4)。
 * 緯度経度・標高・タイムゾーン・日付が不正なら invalid-input (4.5)、計算が例外を投げたら not-computable (9.3)
 */
export function findRiseSet(date: string, observer: Observer, timeZone: string): AstroResult<RiseSetDay> {
  const problem = observerProblem(observer);
  if (problem !== null) return invalid(problem);
  // タイムゾーン名と日付は zonedDateRangeToUtc が確かめる（不正なら invalid-input）
  const range = zonedDateRangeToUtc(date, date, timeZone);
  if (!range.ok) return range;
  const day = range.value;
  return attempt(() => ({
    date,
    timeZone,
    sun: bodyRiseSet(Body.Sun, observer, day),
    moon: bodyRiseSet(Body.Moon, observer, day),
  }));
}
