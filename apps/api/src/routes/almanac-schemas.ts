// 暦の窓口の入力のスキーマ（design.md「AlmanacRoute」の入力の検証。almanac.ts だけが使う）(9.2)。
// 誤りは validationHook で bad_request にし、fields に項目名を付ける
import { isInAlmanacRange } from '@menehune/almanac-core';
import { z } from 'zod';
import { lastDayOfYearFrom } from './astronomy-schemas';

/** YYYY-MM-DD で実在し、対象期間（ALMANAC_RANGE、1900-01-01〜2100-12-31）の中の日付 */
const almanacDate = z.string().refine(isInAlmanacRange);

/**
 * GET /days の query。from と to は日本時間の日付で両端を含み、どちらも対象期間の中で、from ≤ to。
 * to は from の 1 年後の前日まで（030 の lastDayOfYearFrom と同じ規則。2028-02-29 からは 2029-02-28 まで）
 */
export const almanacDaysQuerySchema = z
  .object({
    from: almanacDate,
    to: almanacDate,
  })
  .superRefine(({ from, to }, ctx) => {
    // zod 4 は項目の refine が通らなくても、ここを呼ぶ。日付の誤りは項目の側だけで返す
    if (!isInAlmanacRange(from) || !isInAlmanacRange(to)) return;
    // 対象期間の中では年は 4 桁なので、UTC の日付の文字列のまま比べられる
    const lastDay = new Date(lastDayOfYearFrom(from)).toISOString().slice(0, 10);
    if (from > to || to > lastDay) ctx.addIssue({ code: 'custom', path: ['to'], message: 'invalid period' });
  });
