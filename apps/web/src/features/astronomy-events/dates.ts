// 天文現象の画面の日付の純粋な関数（design.md「WebDates」）(6.1, 6.4–6.6, 7.1)。
// 日付は YYYY-MM-DD の文字列で扱い、計算は UTC の 0 時の時刻で行う（実行する環境のタイムゾーンによらない）。
// apps/web は astro-core の本体を読めない（契約だけ）ので、期間の検証は API の規則
// （apps/api/src/routes/astronomy-schemas.ts の eventsQuerySchema と lastDayOfYearFrom）をここに写す

const DAY_MS = 86_400_000;
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TOKYO_TIME_ZONE = 'Asia/Tokyo';

const tokyoDateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TOKYO_TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

interface CalendarDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/** YYYY-MM-DD（年は 0001〜9999）で実在する日付なら年月日、そうでなければ null（API の isCalendarDate と同じ） */
function parseCalendarDate(value: string): CalendarDate | null {
  const match = CALENDAR_DATE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

/** 年月日を UTC の 0 時の時刻にする。Date.UTC は 0〜99 年を 1900 年代に読み替えるので setUTCFullYear を使う（日のあふれは繰り上がる） */
function utcMidnight(year: number, month: number, day: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getTime();
}

/** 検証済みの YYYY-MM-DD を UTC の 0 時の時刻にする */
function toUtcMidnight(value: string): number {
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  return utcMidnight(year, month, day);
}

function formatUtcDate(millis: number): string {
  const date = new Date(millis);
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 日本時間の今日 YYYY-MM-DD（サーバで 1 回求め、部品に渡す） */
export function todayInTokyo(now: Date = new Date()): string {
  const parts = tokyoDateFormat.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((p) => p.type === type)?.value);
  return formatUtcDate(utcMidnight(part('year'), part('month'), part('day')));
}

/** 今月の 1 日から月末まで (6.1) */
export function monthRange(today: string): { from: string; to: string } {
  const [year, month] = today.split('-').map(Number) as [number, number];
  return { from: formatUtcDate(utcMidnight(year, month, 1)), to: formatUtcDate(utcMidnight(year, month, daysInMonth(year, month))) };
}

/** 今日から 14 日後まで (7.1) */
export function upcomingRange(today: string): { from: string; to: string } {
  return { from: today, to: formatUtcDate(toUtcMidnight(today) + 14 * DAY_MS) };
}

/** 日付で数えた今日からの日数（時刻は見ない）。今日より前は 'past'、今日は 0 (6.5, 6.6) */
export function relativeDays(date: string, today: string): 'past' | number {
  const days = Math.round((toUtcMidnight(date) - toUtcMidnight(today)) / DAY_MS);
  return days < 0 ? 'past' : days;
}

export type PeriodProblem = 'from-after-to' | 'longer-than-year' | 'invalid-date';

/**
 * 期間（両端を含む）の誤り。誤りがなければ null (6.4)。API の GET /events と同じ規則：
 * from ≤ to で、to は from の 1 年後の前日まで。1 年後に同じ日がない 2 月 29 日は、3 月 1 日を 1 年後として 2 月 28 日まで。
 * 例：2026-01-01..2026-12-31（365 日）と 2028-01-01..2028-12-31（366 日）は通し、2026-01-01..2027-01-01 は長すぎる
 */
export function validatePeriod(from: string, to: string): PeriodProblem | null {
  const start = parseCalendarDate(from);
  const end = parseCalendarDate(to);
  if (!start || !end) return 'invalid-date';
  if (from > to) return 'from-after-to';
  const lastDay = utcMidnight(start.year + 1, start.month, start.day - 1);
  if (utcMidnight(end.year, end.month, end.day) > lastDay) return 'longer-than-year';
  return null;
}
