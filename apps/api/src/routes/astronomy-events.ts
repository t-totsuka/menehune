// 天文の窓口（design.md「AstronomyRoute」）(4.3–4.5, 6.8, 8.1–8.5, 9.1–9.4)。/api/astronomy の下に置き、認証を求めない。
// GET /sky は 050 の星図の空（050 の design.md「SkyRoute」）。
// DB を使わず、要求ごとに @menehune/astro-core で計算する（キャッシュしない）。時刻の分への丸めと、
// 日本時間の日付での期間の切り出しはこのルートだけが行う（Web は返った at と date をそのまま使う）
import { zValidator } from '@hono/zod-validator';
import {
  computeSky,
  findEvents,
  findRiseSet,
  roundToMinute,
  VERIFIED_YEAR_RANGE,
  zonedDate,
  zonedDateRangeToUtc,
  type AstroError,
  type AstroEventKind,
  type AstroEventType,
  type BodyId,
  type BodyRiseSet,
  type SkySnapshot,
} from '@menehune/astro-core';
import { Hono } from 'hono';
import { ApiError, validationHook } from '../http/errors';
import type { Logger } from '../http/logger';
import { DEFAULT_RISE_SET_TIME_ZONE, eventsQuerySchema, jstDateTimeToUtc, parseKinds, riseSetQuerySchema, skyQuerySchema } from './astronomy-schemas';

/** 天文現象の期間の日付を読むタイムゾーン（日本時間） */
const EVENTS_TIME_ZONE = 'Asia/Tokyo';

export interface EventDto {
  /** `${type}:${bodies.join('-')}:${at}`（期間によらず同じ現象は同じ id） */
  readonly id: string;
  readonly kind: AstroEventKind;
  readonly type: AstroEventType;
  /** 分に丸めた UTC。例 '2027-01-15T03:25:00Z' */
  readonly at: string;
  /** at の日本時間の日付 YYYY-MM-DD */
  readonly date: string;
  readonly bodies: readonly BodyId[];
}

export interface EventsResponse {
  readonly from: string;
  readonly to: string;
  /** at の昇順 */
  readonly events: readonly EventDto[];
  readonly accuracy: { readonly verified: boolean };
}

export interface BodyRiseSetDto {
  /** 分に丸めた UTC。その日に起こらないときは null (4.3, 4.4, 9.4) */
  readonly rise: string | null;
  readonly set: string | null;
  /** 日の始まりに地平線の上にあるか */
  readonly aboveHorizonAtStart: boolean;
}

export interface RiseSetResponse {
  /** YYYY-MM-DD（timeZone での日付） */
  readonly date: string;
  /** IANA のタイムゾーン名 */
  readonly timeZone: string;
  readonly sun: BodyRiseSetDto;
  readonly moon: BodyRiseSetDto;
  readonly accuracy: { readonly verified: boolean };
}

/** GET /sky の応答（050 の design.md「SkyRoute」）。数値は丸めない */
export interface SkyResponse extends SkySnapshot {
  readonly observer: { readonly latitude: number; readonly longitude: number };
  /** at の日本時間の年が、照合で確かめた範囲に入るか (050 の 11.3) */
  readonly accuracy: { readonly verified: boolean };
}

/** 分に丸めた時刻を、秒まで（ミリ秒なし）の UTC の ISO 8601 にする (9.4) */
const minuteIso = (at: Date): string => `${at.toISOString().slice(0, 16)}:00Z`;

/** 年の範囲（両端を含む）のすべてが、照合で確かめた範囲に入るか (9.2) */
export function isVerifiedYears(fromYear: number, toYear: number): boolean {
  return fromYear >= VERIFIED_YEAR_RANGE.from && toYear <= VERIFIED_YEAR_RANGE.to;
}

const yearOf = (date: string): number => Number(date.slice(0, 4));

/** astro-core の出没の時刻（秒まで）を分に丸める (9.4) */
const roundedTime = (at: string | null): string | null => (at === null ? null : minuteIso(roundToMinute(new Date(at))));

const toBodyRiseSetDto = ({ rise, set, aboveHorizonAtStart }: BodyRiseSet): BodyRiseSetDto => ({
  rise: roundedTime(rise),
  set: roundedTime(set),
  aboveHorizonAtStart,
});

/**
 * astro-core の失敗を共通の形の入力の誤りにする。計算できない日付は専用の文言のキーで返し、
 * 入力と detail を warn で記録する（利用者の情報を含まない）(8.3, 9.3)
 */
function toApiError(error: AstroError, logger: Logger, input: Readonly<Record<string, string>>): ApiError {
  if (error.code === 'not-computable') {
    logger.warn('astro not computable', { ...input, detail: error.detail });
    return new ApiError('bad_request', 'error.astro-not-computable');
  }
  return new ApiError('bad_request', 'error.validation');
}

/** app.ts のチェーンに `.route('/astronomy', astronomyEventsRoute({ logger }))` で足す */
export function astronomyEventsRoute({ logger }: { logger: Logger }) {
  return new Hono().get('/events', zValidator('query', eventsQuerySchema, validationHook), (c) => {
    const { from, to, kinds } = c.req.valid('query');
    const window = zonedDateRangeToUtc(from, to, EVENTS_TIME_ZONE);
    if (!window.ok) throw toApiError(window.error, logger, { from, to });
    // findEvents は窓の前後 1 日を広げて探し、切り戻さずに返す（tasks.md 2.6）。丸めたあとの日本時間の日付で切る
    const found = findEvents(window.value, parseKinds(kinds));
    if (!found.ok) throw toApiError(found.error, logger, { from, to });

    const events: EventDto[] = [];
    for (const event of found.value) {
      const rounded = roundToMinute(new Date(event.at));
      const date = zonedDate(rounded, EVENTS_TIME_ZONE);
      if (date < from || date > to) continue;
      const at = minuteIso(rounded);
      events.push({ id: `${event.type}:${event.bodies.join('-')}:${at}`, kind: event.kind, type: event.type, at, date, bodies: event.bodies });
    }
    // 丸めは単調なので、findEvents の昇順のまま at の昇順になる
    const body: EventsResponse = { from, to, events, accuracy: { verified: isVerifiedYears(yearOf(from), yearOf(to)) } };
    return c.json(body, 200);
  })
    .get('/rise-set', zValidator('query', riseSetQuerySchema, validationHook), (c) => {
      const { date, lat, lon, tz } = c.req.valid('query');
      const timeZone = tz ?? DEFAULT_RISE_SET_TIME_ZONE;
      // 高さは窓口で受け取らないので 0 m（国立天文台の東京の値と同じ）。地点はログに出さない（design.md「Security Considerations」）
      const found = findRiseSet(date, { latitude: lat, longitude: lon, heightMeters: 0 }, timeZone);
      if (!found.ok) throw toApiError(found.error, logger, { date, timeZone });
      const body: RiseSetResponse = {
        date,
        timeZone,
        sun: toBodyRiseSetDto(found.value.sun),
        moon: toBodyRiseSetDto(found.value.moon),
        accuracy: { verified: isVerifiedYears(yearOf(date), yearOf(date)) },
      };
      return c.json(body, 200);
    })
    .get('/sky', zValidator('query', skyQuerySchema, validationHook), (c) => {
      const { at, lat, lon } = c.req.valid('query');
      // 検証に通った at は必ず読める。高さは受け取らないので 0 m
      const utc = jstDateTimeToUtc(at) ?? new Date(Number.NaN);
      const found = computeSky(utc, { latitude: lat, longitude: lon, heightMeters: 0 });
      // 検索の引数（日時と地点）はログに書かない（050 の design.md「Security Considerations」、050 の 3.4）
      if (!found.ok) throw toApiError(found.error, logger, {});
      const body: SkyResponse = {
        ...found.value,
        observer: { latitude: lat, longitude: lon },
        accuracy: { verified: isVerifiedYears(yearOf(at), yearOf(at)) },
      };
      return c.json(body, 200);
    });
}
