// 照合で確かめた範囲の期限の警告（design.md「NaojVerification」、要件 9.2）。
// VERIFIED_YEAR_RANGE.to が「今年の翌年」より前なら、国立天文台の資料の取り込みを促す警告を stderr に出す。
// 警告だけで、終了コードは 0（CI を落とさない）。今年は日本時間で数える（国立天文台の資料の年と同じ）。
//
// 使い方（`pnpm check` から呼ぶ。Node 24 が型を除いて動かす）：
//   node scripts/check-verified-range.ts [YYYY-MM-DD]   # 日付を省くと今日。テストのために差し替えられる
// 日付の形が不正なときだけ、使い方の誤りとして終了コード 1 にする。
import { fileURLToPath } from 'node:url';
import { VERIFIED_YEAR_RANGE } from '../src/contract.ts';

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** today（UTC の時刻）の日本時間の年の翌年が range に入らなければ英語の警告、入れば null */
export function verifiedRangeWarning(
  today: Date,
  range: { readonly from: number; readonly to: number } = VERIFIED_YEAR_RANGE,
): string | null {
  const nextYear = new Date(today.getTime() + JST_OFFSET_MS).getUTCFullYear() + 1;
  if (range.to >= nextYear) return null;
  return (
    `astro-core: VERIFIED_YEAR_RANGE (${range.from}-${range.to}) ends before next year (${nextYear}). ` +
    `Import the NAOJ data with scripts/fetch-naoj-fixtures.ts and extend VERIFIED_YEAR_RANGE ` +
    `(see packages/astro-core/fixtures/naoj/README.md).`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2];
  const today = arg === undefined ? new Date() : new Date(`${arg}T00:00:00+09:00`);
  if (arg !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(arg) || Number.isNaN(today.getTime()))) {
    console.error(`check-verified-range: invalid date "${arg}" (expected YYYY-MM-DD)`);
    process.exitCode = 1;
  } else {
    const warning = verifiedRangeWarning(today);
    if (warning !== null) console.error(warning);
  }
}
