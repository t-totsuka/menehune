// 旧暦（design.md「LunarCalc」）(1.1, 1.2, 1.3, 1.4, 1.5, 1.6)。
// - 朔の瞬間を含む日本時間の日を月の 1 日とし、次の朔を含む日の前日までをその月にする (1.1)
// - 中気（30° の倍数。雨水 330° が 1 月、春分 0° が 2 月、……、冬至 270° が 11 月、大寒 300° が 12 月）を含む月に
//   その番号を付け (1.2)、含まない月を前の月と同じ番号の閏月にする (1.3)
// - 二分二至を含む月の番号（2、5、8、11 月）を優先する (1.4)。1 つの月に中気が 2 つ入ると 1.2・1.3 だけでは番号が足りないが、
//   天保暦の規則では二分二至の月の間の月の数で決まる（暦Wiki「旧暦2033年問題」。対象期間では 1965、1984〜1985、2052〜2053 年）
// - 二分二至の規則を満たせないか閏月が定まらないのは、対象期間（1900〜2100 年）では旧暦 2033 年問題だけ。
//   その期間にかかる月は規則を使わず、閏 11 月の案（暦Wiki の案 1）の表 LUNAR_2033_MONTHS で決める (1.5)。
//   それ以外で規則が矛盾すれば not-computable を返す（起こらないことをテストで確かめる）
// - 瞬間の日本時間の日付への変換は calendar-date.ts の eventDateOf だけで行う。どの関数も例外を投げない
import type { AstroResult } from '@menehune/astro-core';
import { daysBetween, eventDateOf } from './calendar-date';
import { LUNAR_2033_PERIOD, type LunarDate } from './contract';
import type { TermTimes } from './solar-terms';

/** 旧暦の 1 か月。start は朔を含む日本時間の YYYY-MM-DD */
export interface LunarMonth {
  readonly start: string;
  /** 1〜12 */
  readonly month: number;
  readonly leap: boolean;
}

/** 中気の黄経。旧暦の 1 月（雨水 330°）から 12 月（大寒 300°）の順 (1.2) */
export const CHUKI_LONGITUDES: readonly number[] = Object.freeze(Array.from({ length: 12 }, (_, index) => (330 + index * 30) % 360));

/**
 * 旧暦 2033 年問題の期間にかかる月と、期間の次の月（期間の終わりを示す）。
 * 閏 11 月を置く案（日本カレンダー暦文化振興協会の見解、暦Wiki の案 1）。
 * 照合のため同じ並びを fixtures/lunar-2033.json に書き写してあり、テストで比べる (1.5)
 */
export const LUNAR_2033_MONTHS: readonly LunarMonth[] = Object.freeze([
  { start: '2033-08-25', month: 8, leap: false },
  { start: '2033-09-23', month: 9, leap: false },
  { start: '2033-10-23', month: 10, leap: false },
  { start: '2033-11-22', month: 11, leap: false },
  { start: '2033-12-22', month: 11, leap: true },
  { start: '2034-01-20', month: 12, leap: false },
  { start: '2034-02-19', month: 1, leap: false },
  { start: '2034-03-20', month: 2, leap: false },
]);

const TABLE_FIRST = LUNAR_2033_MONTHS[0]?.start ?? LUNAR_2033_PERIOD.from;
const TABLE_LAST = LUNAR_2033_MONTHS.at(-1)?.start ?? LUNAR_2033_PERIOD.to;

/** 旧暦の日の上限 */
const MAX_LUNAR_DAY = 30;

/**
 * terms の中気の瞬間を、日本時間の日付と旧暦の月の番号にする（日付の昇順）(1.2)。
 * terms には CHUKI_LONGITUDES の角度の瞬間を入れる。ほかの角度は無視する
 */
export function chukiDatesOf(terms: TermTimes): readonly { date: string; month: number }[] {
  const chuki = CHUKI_LONGITUDES.flatMap((longitude, index) => (terms[longitude] ?? []).map((at) => ({ date: eventDateOf(at), month: index + 1 })));
  return chuki.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function notComputable(detail: string): AstroResult<never> {
  return { ok: false, error: { code: 'not-computable', detail } };
}

/** 二分二至の中気の月の番号（春分 2 月、夏至 5 月、秋分 8 月、冬至 11 月）(1.4) */
const EQUINOX_SOLSTICE_MONTHS: ReadonlySet<number> = new Set([2, 5, 8, 11]);

interface Span {
  readonly start: string;
  /** 含む中気の月の番号 */
  readonly chuki: readonly number[];
}

/** 番号の決まった月（二分二至を含む月か、2033 年問題の表の月）と、その月の添字 */
interface Fixed {
  readonly index: number;
  readonly month: number;
  readonly leap: boolean;
}

/** 番号の 1 つ後（12 の次は 1） */
function nextNumber(month: number): number {
  return (month % 12) + 1;
}

/**
 * 番号の決まった 2 つの月 from と to の間の月に番号を付ける (1.2, 1.3, 1.4)。
 * 間の月の数が、to の前までに要る番号の数と同じなら、閏月なしで順に付ける（中気の番号より二分二至の規則を優先する）。
 * 1 つ多ければ、中気を含まない月を閏月にする。中気を含まない月がちょうど 1 つでなければ定まらない。
 * それ以外の数は二分二至の規則を満たせない（2033 年問題の型）ので not-computable
 */
function numberBetween(spans: readonly Span[], from: Fixed, to: Fixed): AstroResult<readonly LunarMonth[]> {
  const between = spans.slice(from.index + 1, to.index);
  // to が閏月なら、間の最後の月は to と同じ番号まで。そうでなければ to の 1 つ前の番号まで
  const lastNumber = to.leap ? to.month : ((to.month + 10) % 12) + 1;
  const needed = (lastNumber - from.month + 12) % 12;
  let leapIndex = -1;
  if (between.length === needed + 1) {
    const withoutChuki = between.flatMap((span, index) => (span.chuki.length === 0 ? [index] : []));
    const [only, second] = withoutChuki;
    if (only === undefined || second !== undefined) {
      return notComputable(`Leap month between ${String(from.month)} and ${String(to.month)} from ${spans[from.index]?.start ?? ''} is not unique`);
    }
    leapIndex = only;
  } else if (between.length !== needed) {
    return notComputable(`Lunar months from ${spans[from.index]?.start ?? ''} cannot keep the equinox and solstice months`);
  }
  const months: LunarMonth[] = [];
  let previous: { month: number; leap: boolean } = from;
  for (const [index, span] of between.entries()) {
    const leap = index === leapIndex;
    if (leap && previous.leap) return notComputable(`Lunar months before ${span.start} are both leap months`);
    const month = leap ? previous.month : nextNumber(previous.month);
    months.push({ start: span.start, month, leap });
    previous = { month, leap };
  }
  if (to.leap && previous.leap) return notComputable(`Lunar months before ${spans[to.index]?.start ?? ''} are both leap months`);
  return { ok: true, value: months };
}

/**
 * 朔の日付（日本時間。順と重複は問わない）と中気の日付から、旧暦の月を組む (1.1–1.5)。
 * 月は朔の日付から次の朔の日付の前日まで。最後の朔は終わりの印にだけ使い、その月は組まない。
 * 二分二至を含む月の番号を先に決め (1.4)、その間の月に番号を付ける (1.2, 1.3)。2033 年問題の表の範囲の朔は表で決める (1.5)。
 * 最初の二分二至の月より前と、最後の二分二至の月より後の月は番号が決まらないので含めない。
 * 呼び出し側は、求めたい日の前の二分二至の月と、後の二分二至の月の終わり（次の朔）まで入る窓で渡す。
 * 表にない朔の日付が表の範囲に出たとき、二分二至の規則を満たせないとき、閏月が定まらないときは not-computable を返す
 */
export function buildLunarMonths(
  newMoonDates: readonly string[],
  chukiDates: readonly { date: string; month: number }[],
): AstroResult<readonly LunarMonth[]> {
  const starts = [...new Set(newMoonDates)].sort();
  const spans: Span[] = [];
  for (let index = 0; index + 1 < starts.length; index += 1) {
    const start = starts[index] ?? '';
    const end = starts[index + 1] ?? '';
    const chuki = chukiDates.filter((entry) => entry.date >= start && entry.date < end).map((entry) => entry.month);
    spans.push({ start, chuki });
  }

  const fixed: Fixed[] = [];
  for (const [index, span] of spans.entries()) {
    if (span.start >= TABLE_FIRST && span.start <= TABLE_LAST) {
      // 2033 年問題の期間にかかる月は規則を使わず表で決める (1.5)
      const entry = LUNAR_2033_MONTHS.find((candidate) => candidate.start === span.start);
      if (entry === undefined) return notComputable(`New moon ${span.start} is not in the 2033 table`);
      fixed.push({ index, month: entry.month, leap: entry.leap });
      continue;
    }
    const anchors = span.chuki.filter((month) => EQUINOX_SOLSTICE_MONTHS.has(month));
    const [anchor, second] = anchors;
    if (second !== undefined) return notComputable(`Lunar month from ${span.start} has two equinox or solstice chuki`);
    if (anchor !== undefined) fixed.push({ index, month: anchor, leap: false });
  }

  const months: LunarMonth[] = [];
  for (const [position, current] of fixed.entries()) {
    const previous = fixed[position - 1];
    if (previous !== undefined) {
      const between = numberBetween(spans, previous, current);
      if (!between.ok) return between;
      months.push(...between.value);
    }
    months.push({ start: spans[current.index]?.start ?? '', month: current.month, leap: current.leap });
  }
  return { ok: true, value: months };
}

/**
 * その日の旧暦の日付 (1.6)。months は buildLunarMonths の結果（start の昇順）。
 * 2033 年問題の期間（LUNAR_2033_PERIOD）の日は ambiguous を true にする (1.5)。
 * 最初の月より前の日と、最後の月の始まりから 30 日を超える日は、例外を投げずに month と day を NaN にする。
 * 最後の月の終わり（次の朔の日）は months からはわからないので、呼び出し側はそれより前の日だけを渡す
 */
export function lunarDateOf(date: string, months: readonly LunarMonth[]): LunarDate {
  const ambiguous = date >= LUNAR_2033_PERIOD.from && date <= LUNAR_2033_PERIOD.to;
  let low = 0;
  let high = months.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((months[middle]?.start ?? '') <= date) low = middle + 1;
    else high = middle;
  }
  const month = months[low - 1];
  const day = month === undefined ? Number.NaN : daysBetween(month.start, date) + 1;
  if (month === undefined || day > MAX_LUNAR_DAY) return { month: Number.NaN, leap: false, day: Number.NaN, ambiguous };
  return { month: month.month, leap: month.leap, day, ambiguous };
}
