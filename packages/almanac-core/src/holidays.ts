// 祝日（design.md「HolidayRules」）(6.1, 6.2, 6.4)。
// - 祝日法（昭和23年法律第178号、1948-07-20 施行）の改正の歴史を、期間つきの規則の表で持つ
//   （research.md「祝日は規則で生成し、公的な表と照合する」）。法律が変わったら表に行を足す
// - 五輪の年（2020、2021 年）の移動と一度きりの祝日は別の表で持つ
// - 振替休日は 1973-04-12 の施行から 2006 年までと 2007 年からで規則が違う。国民の休日は 1985-12-27 の施行から
// - 春分の日と秋分の日は、呼び出し側が SolarTerms（0°、180°）で求めた日付を引数で受け取る (6.4)
// - HOLIDAY_LAW_START より前の日は祝日にしない (6.2)
// - 例外を投げない（design の Implementation Notes）。日付は YYYY-MM-DD の文字列だけで比べる
import { addDays, weekdayOf } from './calendar-date';
import { HOLIDAY_LAW_START, type HolidayId } from './contract';

/** 規則の日付の決め方 */
type HolidayDate =
  | { readonly kind: 'fixed'; readonly month: number; readonly day: number }
  | { readonly kind: 'nth-monday'; readonly month: number; readonly nth: number }
  | { readonly kind: 'equinox'; readonly which: 'spring' | 'autumn' };

/** 期間つきの規則（from〜to の年に適用。to が null なら現行） */
interface HolidayRule {
  readonly id: HolidayId;
  readonly from: number;
  readonly to: number | null;
  readonly date: HolidayDate;
}

function fixed(month: number, day: number): HolidayDate {
  return { kind: 'fixed', month, day };
}

function nthMonday(month: number, nth: number): HolidayDate {
  return { kind: 'nth-monday', month, nth };
}

/** 祝日法の改正の歴史（design.md の規則の表） */
const HOLIDAY_RULES: readonly HolidayRule[] = Object.freeze([
  { id: 'ganjitsu', from: 1949, to: null, date: fixed(1, 1) },
  { id: 'seijin-no-hi', from: 1949, to: 1999, date: fixed(1, 15) },
  { id: 'seijin-no-hi', from: 2000, to: null, date: nthMonday(1, 2) },
  { id: 'kenkoku-kinen-no-hi', from: 1967, to: null, date: fixed(2, 11) },
  { id: 'tenno-tanjobi', from: 1949, to: 1988, date: fixed(4, 29) },
  { id: 'tenno-tanjobi', from: 1989, to: 2018, date: fixed(12, 23) },
  { id: 'tenno-tanjobi', from: 2020, to: null, date: fixed(2, 23) },
  { id: 'shunbun-no-hi', from: 1949, to: null, date: { kind: 'equinox', which: 'spring' } },
  { id: 'midori-no-hi', from: 1989, to: 2006, date: fixed(4, 29) },
  { id: 'midori-no-hi', from: 2007, to: null, date: fixed(5, 4) },
  { id: 'showa-no-hi', from: 2007, to: null, date: fixed(4, 29) },
  { id: 'kenpo-kinenbi', from: 1949, to: null, date: fixed(5, 3) },
  { id: 'kodomo-no-hi', from: 1949, to: null, date: fixed(5, 5) },
  { id: 'umi-no-hi', from: 1996, to: 2002, date: fixed(7, 20) },
  { id: 'umi-no-hi', from: 2003, to: null, date: nthMonday(7, 3) },
  { id: 'yama-no-hi', from: 2016, to: null, date: fixed(8, 11) },
  { id: 'keiro-no-hi', from: 1966, to: 2002, date: fixed(9, 15) },
  { id: 'keiro-no-hi', from: 2003, to: null, date: nthMonday(9, 3) },
  { id: 'shubun-no-hi', from: 1948, to: null, date: { kind: 'equinox', which: 'autumn' } },
  { id: 'taiiku-no-hi', from: 1966, to: 1999, date: fixed(10, 10) },
  { id: 'taiiku-no-hi', from: 2000, to: 2019, date: nthMonday(10, 2) },
  { id: 'sports-no-hi', from: 2020, to: null, date: nthMonday(10, 2) },
  { id: 'bunka-no-hi', from: 1948, to: null, date: fixed(11, 3) },
  { id: 'kinro-kansha-no-hi', from: 1948, to: null, date: fixed(11, 23) },
] satisfies HolidayRule[]);

/** 五輪の年の移動（東京オリンピック・パラリンピック特別措置法）。その年は規則の日付の代わりにこの日 */
const OLYMPIC_MOVES: Readonly<Record<number, Partial<Readonly<Record<HolidayId, string>>>>> = Object.freeze({
  2020: { 'umi-no-hi': '2020-07-23', 'sports-no-hi': '2020-07-24', 'yama-no-hi': '2020-08-10' },
  2021: { 'umi-no-hi': '2021-07-22', 'sports-no-hi': '2021-07-23', 'yama-no-hi': '2021-08-08' },
});

/** 一度きりの祝日（それぞれの特別の法律による。振替休日と国民の休日では祝日として数える） */
const ONE_TIME_HOLIDAYS: readonly { readonly date: string; readonly id: HolidayId }[] = Object.freeze([
  { date: '1959-04-10', id: 'kekkon-no-gi-1959' },
  { date: '1989-02-24', id: 'taiso-no-rei' },
  { date: '1990-11-12', id: 'sokuirei-seiden-no-gi' },
  { date: '1993-06-09', id: 'kekkon-no-gi-1993' },
  { date: '2019-05-01', id: 'sokui-no-hi' },
  { date: '2019-10-22', id: 'sokuirei-seiden-no-gi' },
] satisfies { date: string; id: HolidayId }[]);

/** 振替休日の施行日（昭和48年の改正）。これより前の日曜の祝日には振替休日がない */
const FURIKAE_START = '1973-04-12';
/** 振替休日が「日曜の祝日の後の最初の祝日でない日」になり、国民の休日が振替休日の日を除かなくなる日（平成17年の改正） */
const RULES_2007_START = '2007-01-01';
/** 国民の休日の施行日（昭和60年の改正） */
const KOKUMIN_START = '1985-12-27';

function pad(value: number, length: number): string {
  return String(value).padStart(length, '0');
}

function ymd(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** その月の第 n 月曜 */
function nthMondayOf(year: number, month: number, nth: number): string {
  const first = ymd(year, month, 1);
  const offset = (1 - weekdayOf(first) + 7) % 7;
  return addDays(first, offset + (nth - 1) * 7);
}

function dateOfRule(year: number, date: HolidayDate, equinoxDates: { spring: string; autumn: string }): string {
  switch (date.kind) {
    case 'fixed':
      return ymd(year, date.month, date.day);
    case 'nth-monday':
      return nthMondayOf(year, date.month, date.nth);
    case 'equinox':
      return date.which === 'spring' ? equinoxDates.spring : equinoxDates.autumn;
  }
}

/**
 * その年の祝日と休日（日付 → ID。日付の昇順）(6.1, 6.2, 6.4)。
 * equinoxDates はその年の春分の日と秋分の日（日本時間の YYYY-MM-DD。SolarTerms の 0° と 180° の日）
 */
export function holidaysOfYear(year: number, equinoxDates: { spring: string; autumn: string }): ReadonlyMap<string, HolidayId> {
  // 1. 国民の祝日（規則の表、五輪の年の移動、一度きりの祝日）
  const shukujitsu = new Map<string, HolidayId>();
  const moves = OLYMPIC_MOVES[year] ?? {};
  for (const rule of HOLIDAY_RULES) {
    if (year < rule.from || (rule.to !== null && year > rule.to)) continue;
    shukujitsu.set(moves[rule.id] ?? dateOfRule(year, rule.date, equinoxDates), rule.id);
  }
  for (const holiday of ONE_TIME_HOLIDAYS) {
    if (holiday.date.startsWith(`${pad(year, 4)}-`)) shukujitsu.set(holiday.date, holiday.id);
  }
  // 祝日法の施行より前の日は祝日にしない (6.2)
  for (const date of [...shukujitsu.keys()]) {
    if (date < HOLIDAY_LAW_START) shukujitsu.delete(date);
  }

  const result = new Map<string, HolidayId>(shukujitsu);

  // 2. 振替休日
  for (const date of shukujitsu.keys()) {
    if (date < FURIKAE_START || weekdayOf(date) !== 0) continue;
    if (date < RULES_2007_START) {
      // 2006 年まで：日曜の祝日の翌日（翌日が祝日なら休日は増えない）
      const next = addDays(date, 1);
      if (!shukujitsu.has(next)) result.set(next, 'furikae-kyujitsu');
    } else {
      // 2007 年から：日曜の祝日の後の最初の祝日でない日
      let next = addDays(date, 1);
      while (shukujitsu.has(next)) next = addDays(next, 1);
      result.set(next, 'furikae-kyujitsu');
    }
  }

  // 3. 国民の休日：前日と翌日が祝日で、祝日でない日。2006 年までは日曜と振替休日の日を除く（旧 3 条 3 項）。
  //    2007 年からの 3 条 3 項は「国民の祝日でない日に限る」だけで、日曜を除かない
  for (const date of shukujitsu.keys()) {
    const candidate = addDays(date, 1);
    if (candidate < KOKUMIN_START) continue;
    if (candidate < RULES_2007_START && weekdayOf(candidate) === 0) continue;
    if (shukujitsu.has(candidate) || !shukujitsu.has(addDays(candidate, 1))) continue;
    // 振替休日の日：2006 年までは国民の休日にしない。2007 年からも、同じ日を振替休日として数える
    if (result.has(candidate)) continue;
    result.set(candidate, 'kokumin-no-kyujitsu');
  }

  // 年の中の日だけを、日付の昇順で返す
  const prefix = `${pad(year, 4)}-`;
  return new Map([...result].filter(([date]) => date.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
