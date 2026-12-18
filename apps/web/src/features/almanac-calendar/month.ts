// 月のカレンダーの月の純粋な関数（design.md「MonthMath」）(7.1, 7.2, 7.3, 7.9, 7.10)と、日の詳細の日付の検証 (8.6)。
// 月は YYYY-MM、日は YYYY-MM-DD の文字列で扱い、曜日と月の日数は UTC の 0 時の時刻で求める
// （実行する環境のタイムゾーンによらない）。日本時間の今日は 030 の todayInTokyo を使う。
// Client の部品（MonthCalendar）からも使うので、サーバでしか使えない module を読み込まない
// （030 の入口 index.ts は Server の部品も書き出すので、純粋な関数のファイルを直接読む）
import { ALMANAC_RANGE } from '@menehune/almanac-core/contract';
import { todayInTokyo } from '../astronomy-events/dates';

const MONTH = /^(\d{4})-(\d{2})$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** 対象期間の最初と最後の月（YYYY-MM） */
const FIRST_MONTH = ALMANAC_RANGE.from.slice(0, 7);
const LAST_MONTH = ALMANAC_RANGE.to.slice(0, 7);

export type MonthProblem = 'invalid' | 'out-of-range';

const pad = (value: number, length: number): string => String(value).padStart(length, '0');

/** 検証済みの YYYY-MM を年と月（1〜12）にする */
function split(month: string): { year: number; month: number } {
  const [year, value] = month.split('-').map(Number) as [number, number];
  return { year, month: value };
}

/** 月の通し番号（年 × 12 + 月 − 1）を YYYY-MM にする */
function fromIndex(index: number): string {
  return `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1, 2)}`;
}

function toIndex(month: string): number {
  const { year, month: value } = split(month);
  return year * 12 + value - 1;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/** 日本時間の今月 YYYY-MM (7.1) */
export function thisMonthInTokyo(now: Date = new Date()): string {
  return todayInTokyo(now).slice(0, 7);
}

/**
 * URL の月を読む (7.2, 7.9)。未指定は今月で問題なし。YYYY-MM（月は 01〜12）でなければ invalid、
 * 対象期間（1900-01〜2100-12）の外なら out-of-range で、どちらも今月を返す
 */
export function parseMonth(value: string | undefined): { month: string; problem: MonthProblem | null } {
  if (value === undefined) return { month: thisMonthInTokyo(), problem: null };
  const match = MONTH.exec(value);
  const month = match === null ? 0 : Number(match[2]);
  if (month < 1 || month > 12) return { month: thisMonthInTokyo(), problem: 'invalid' };
  if (value < FIRST_MONTH || value > LAST_MONTH) return { month: thisMonthInTokyo(), problem: 'out-of-range' };
  return { month: value, problem: null };
}

/**
 * 日の詳細の URL の日付か (8.6)。YYYY-MM-DD の形で実在する日付（2 月 30 日などは false）、かつ
 * 対象期間（1900-01-01〜2100-12-31）の中なら true。false の日付は見つからないページにする
 */
export function isAlmanacDate(value: string): boolean {
  const match = DATE.exec(value);
  if (match === null) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return false;
  return value >= ALMANAC_RANGE.from && value <= ALMANAC_RANGE.to;
}

/** 前（-1）または次（1）の月 (7.6) */
export function shiftMonth(month: string, delta: -1 | 1): string {
  return fromIndex(toIndex(month) + delta);
}

/** 移った先の月が対象期間の中か。1900-01 の前と 2100-12 の次へは false (7.10) */
export function canMove(month: string, delta: -1 | 1): boolean {
  const target = shiftMonth(month, delta);
  return target >= FIRST_MONTH && target <= LAST_MONTH;
}

/** 月の 1 日と月末（YYYY-MM-DD） */
export function monthDays(month: string): { from: string; to: string } {
  const { year, month: value } = split(month);
  return { from: `${month}-01`, to: `${month}-${pad(daysInMonth(year, value), 2)}` };
}

/** 月曜を 0 とする曜日（UTC の 0 時の時刻で求め、実行環境のタイムゾーンによらない） */
function mondayBasedWeekday(year: number, month: number, day: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (date.getUTCDay() + 6) % 7;
}

/** 月曜始まりの週の格子。1 週は 7 日で、月の外のマスは null (7.3) */
export function monthGrid(month: string): readonly (readonly (string | null)[])[] {
  const { year, month: value } = split(month);
  const cells: (string | null)[] = Array.from({ length: mondayBasedWeekday(year, value, 1) }, () => null);
  for (let day = 1; day <= daysInMonth(year, value); day += 1) cells.push(`${month}-${pad(day, 2)}`);
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}
