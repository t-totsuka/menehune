// 暦の窓口（design.md「AlmanacRoute」）(6.3, 8.7, 9.1–9.5, 10.1)。/api/almanac の下に置き、認証を求めない。
// DB を使わず、要求ごとに @menehune/almanac-core で計算する（保存もキャッシュもしない）。
// 祝日の「予定」の印は日付と今日で決まるので、計算の結果には含めず、このルートが付ける
import { zValidator } from '@hono/zod-validator';
import { ALMANAC_VERIFIED_YEAR_RANGE, findAlmanacDays, type AlmanacDay, type HolidayId } from '@menehune/almanac-core';
import { zonedDate, type AstroError } from '@menehune/astro-core';
import { Hono } from 'hono';
import { ApiError, validationHook } from '../http/errors';
import type { Logger } from '../http/logger';
import { almanacDaysQuerySchema } from './almanac-schemas';

/** 「今日」の年を読むタイムゾーン（日本時間）(6.3) */
const TODAY_TIME_ZONE = 'Asia/Tokyo';

export interface HolidayDto {
  readonly id: HolidayId;
  /** 日付の年が今日（日本時間）の年より後なら true（まだ確定していない祝日）(6.3) */
  readonly provisional: boolean;
}

export type AlmanacDayDto = Omit<AlmanacDay, 'holiday'> & { readonly holiday: HolidayDto | null };

export interface AlmanacDaysResponse {
  /** from から to までの各日。日付の昇順 */
  readonly days: readonly AlmanacDayDto[];
  /** すべての日が照合した範囲（ALMANAC_VERIFIED_YEAR_RANGE）の年に入るか (10.1) */
  readonly accuracy: { readonly verified: boolean };
}

export interface AlmanacRouteDeps {
  readonly logger: Logger;
  /** 今日を決める時計。既定は実行時の時計。テストで差し替える (6.3) */
  readonly now?: () => Date;
}

const yearOf = (date: string): number => Number(date.slice(0, 4));

/** 年の範囲（両端を含む）のすべてが、照合した範囲に入るか (10.1) */
const isVerifiedYears = (fromYear: number, toYear: number): boolean =>
  fromYear >= ALMANAC_VERIFIED_YEAR_RANGE.from && toYear <= ALMANAC_VERIFIED_YEAR_RANGE.to;

/**
 * almanac-core の失敗を共通の形の入力の誤りにする。計算できない期間は専用の文言のキーで返し、
 * 期間と detail を warn で記録する（030 と同じ扱い。利用者の情報を含まない）
 */
function toApiError(error: AstroError, logger: Logger, input: Readonly<Record<string, string>>): ApiError {
  if (error.code === 'not-computable') {
    logger.warn('almanac not computable', { ...input, detail: error.detail });
    return new ApiError('bad_request', 'error.almanac-not-computable');
  }
  return new ApiError('bad_request', 'error.validation');
}

/** app.ts のチェーンに `.route('/almanac', almanacRoute({ logger }))` で足す */
export function almanacRoute({ logger, now = () => new Date() }: AlmanacRouteDeps) {
  return new Hono().get('/days', zValidator('query', almanacDaysQuerySchema, validationHook), (c) => {
    const { from, to } = c.req.valid('query');
    // 期間の長さ（1 年以内）と範囲は almanacDaysQuerySchema で確かめ済み（findAlmanacDays は長さを確かめない）
    const found = findAlmanacDays(from, to);
    if (!found.ok) throw toApiError(found.error, logger, { from, to });

    const thisYear = yearOf(zonedDate(now(), TODAY_TIME_ZONE));
    const days: AlmanacDayDto[] = found.value.map((day) => ({
      ...day,
      holiday: day.holiday === null ? null : { id: day.holiday, provisional: yearOf(day.date) > thisYear },
    }));
    const body: AlmanacDaysResponse = { days, accuracy: { verified: isVerifiedYears(yearOf(from), yearOf(to)) } };
    return c.json(body, 200);
  });
}
