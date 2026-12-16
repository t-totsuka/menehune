// 天文の窓口の入力のスキーマ（design.md「AstronomyRoute」の入力の検証。astronomy-events.ts だけが使う）(8.3)。
// 誤りは validationHook で bad_request にし、fields に項目名を付ける
import { ASTRO_EVENT_KINDS, isCalendarDate, type AstroEventKind } from '@menehune/astro-core';
import { z } from 'zod';

const KNOWN_KINDS: ReadonlySet<string> = new Set(ASTRO_EVENT_KINDS);

const isKind = (value: string): value is AstroEventKind => KNOWN_KINDS.has(value);

/** YYYY-MM-DD（年は 0001〜9999）で、実在する日付 */
const calendarDate = z.string().refine(isCalendarDate);

/**
 * 期間の終わりにできる最後の日（from の 1 年後の前日）を UTC の 0 時の時刻で返す。
 * 1 年後に同じ日がないとき（2 月 29 日）は 3 月 1 日を 1 年後とし、その前日の 2 月 28 日までにする。
 * 例：2026-01-01 → 2026-12-31、2028-02-29 → 2029-02-28（research.md「期間」の決め方）
 */
export function lastDayOfYearFrom(from: string): number {
  const [year, month, day] = from.split('-').map(Number) as [number, number, number];
  const date = new Date(0);
  // Date.UTC は 0〜99 年を 1900 年代に読み替えるので、setUTCFullYear で年を置く
  date.setUTCFullYear(year + 1, month - 1, day - 1);
  return date.getTime();
}

const utcMidnight = (value: string): number => {
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getTime();
};

/**
 * GET /events の query。from と to は日本時間の日付で両端を含み、from ≤ to で、to は from の 1 年後の前日まで。
 * kinds はカンマ区切りの既知の種類（重複してよい）。省略はすべての種類
 */
export const eventsQuerySchema = z
  .object({
    from: calendarDate,
    to: calendarDate,
    kinds: z
      .string()
      .refine((value) => value.split(',').every(isKind))
      .optional(),
  })
  .superRefine(({ from, to }, ctx) => {
    // zod 4 は項目の refine が通らなくても、ここを呼ぶ。日付の誤りは項目の側だけで返す
    if (!isCalendarDate(from) || !isCalendarDate(to)) return;
    if (from > to || utcMidnight(to) > lastDayOfYearFrom(from)) ctx.addIssue({ code: 'custom', path: ['to'], message: 'invalid period' });
  });

/** 検証に通った kinds を種類の集合にする（省略はすべて） */
export function parseKinds(kinds: string | undefined): ReadonlySet<AstroEventKind> {
  if (kinds === undefined) return new Set(ASTRO_EVENT_KINDS);
  return new Set(kinds.split(',').filter(isKind));
}

/** 出没の tz の既定（日本時間） */
export const DEFAULT_RISE_SET_TIME_ZONE = 'Asia/Tokyo';

/** Intl が受け付ける IANA のタイムゾーン名か（astro-core の zonedDate は不正な名前で RangeError を投げるため、先に確かめる） */
export function isTimeZone(value: string): boolean {
  if (value === '') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** 10 進の度（例 35.6581、-139.7、+0.5）。指数や空の値は受け付けない */
const decimalDegrees = (min: number, max: number) =>
  z
    .string()
    .regex(/^[+-]?(\d+(\.\d*)?|\.\d+)$/)
    .transform(Number)
    .pipe(z.number().min(min).max(max));

/**
 * GET /rise-set の query。date は tz での日付、lat は −90〜90、lon は −180〜180（必須。東京を既定にしない）、
 * tz は Intl が受け付ける名前で、省略は日本時間 (4.5, 8.3)
 */
export const riseSetQuerySchema = z.object({
  date: calendarDate,
  lat: decimalDegrees(-90, 90),
  lon: decimalDegrees(-180, 180),
  tz: z.string().refine(isTimeZone).optional(),
});

/** 日本時間（UTC+9、夏時間なし）の時差（ミリ秒） */
const JST_OFFSET_MS = 9 * 3_600_000;
const JST_DATE_TIME = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * 日本時間の `YYYY-MM-DDTHH:mm`（年は 0001〜9999、実在する日付、00:00〜23:59）を UTC の時刻にする。
 * 形が違えば null。0〜99 年も読み替えないよう setUTCFullYear で年を置く（050 の design.md「SkyRoute」）
 */
export function jstDateTimeToUtc(value: string): Date | null {
  const match = JST_DATE_TIME.exec(value);
  if (!match || !isCalendarDate(match[1] ?? '')) return null;
  const [year, month, day] = (match[1] ?? '').split('-').map(Number) as [number, number, number];
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(Number(match[2]), Number(match[3]), 0, 0);
  return new Date(date.getTime() - JST_OFFSET_MS);
}

/**
 * GET /sky の query（050 の design.md「SkyRoute」）。at は日本時間の日時（地点によらない、050 の 2.3）、
 * lat は −90〜90、lon は −180〜180（必須）
 */
export const skyQuerySchema = z.object({
  at: z.string().refine((value) => jstDateTimeToUtc(value) !== null),
  lat: decimalDegrees(-90, 90),
  lon: decimalDegrees(-180, 180),
});
