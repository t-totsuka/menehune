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
