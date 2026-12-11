// 日付、タイムゾーン、分への丸め（design.md「AstroResult と ZonedTime」）(1.4, 4.1, 9.1)。
// 計算は UTC で行い、タイムゾーンの日付への変換はここに集める。オフセットは Intl.DateTimeFormat
// だけで求める（Node 固有の機能を使わず、サーバとブラウザで同じ結果にする。5.3）
import type { UtcWindow } from './contract';
import type { AstroResult } from './result';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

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

/** YYYY-MM-DD を読む。年は 0001〜9999 で、実在する日付だけ（先発グレゴリオ暦）(9.1) */
function parseCalendarDate(value: string): CalendarDate | null {
  const match = CALENDAR_DATE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

/** 年、月、日、時、分、秒を UTC の時刻の値にする。Date.UTC は 0〜99 年を 1900 年代にするので使わない */
function utcMillis(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  return date.getTime();
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** タイムゾーンごとの書式を作って使い回す。不正な名前なら RangeError を投げる */
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      era: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

function isValidTimeZone(timeZone: string): boolean {
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

/**
 * UTC の時刻 utc（ミリ秒）での、そのタイムゾーンの壁時計の時刻を、UTC の時刻の値として返す。
 * 紀元前の年（era が BC）は天文学的な年（1 BC = 0 年）にする
 */
function wallClockMillis(utc: number, timeZone: string): number {
  const fields: Record<string, string> = {};
  for (const part of formatterFor(timeZone).formatToParts(new Date(utc))) fields[part.type] = part.value;
  const yearOfEra = Number(fields.year);
  const year = fields.era === 'BC' || fields.era === 'B' ? 1 - yearOfEra : yearOfEra;
  return utcMillis(year, Number(fields.month), Number(fields.day), Number(fields.hour), Number(fields.minute), Number(fields.second));
}

/** UTC の時刻 utc でのオフセット（ミリ秒。東が正）。Intl は秒までなので、秒に切り捨てて比べる */
function offsetAt(utc: number, timeZone: string): number {
  const seconds = Math.floor(utc / 1000) * 1000;
  return wallClockMillis(seconds, timeZone) - seconds;
}

/**
 * タイムゾーンの日付の 0 時の UTC の時刻。前後 1 日のオフセットを候補にして、壁時計が 0 時に戻るものを選ぶ。
 * 0 時が 2 回あるとき（戻る切り替わり）は早いほう。0 時がないとき（0 時に進む切り替わり）は
 * 切り替わりの時刻（その日の最初の時刻）にする (4.1)
 */
function startOfZonedDay(date: CalendarDate, timeZone: string): number {
  const local = utcMillis(date.year, date.month, date.day);
  const before = local - offsetAt(local - DAY_MS, timeZone);
  const after = local - offsetAt(local + DAY_MS, timeZone);
  const matches = [before, after].filter((candidate) => wallClockMillis(candidate, timeZone) === local);
  if (matches.length > 0) return Math.min(...matches);
  return before;
}

/** タイムゾーンの日付の範囲（両端を含む）を UTC の窓にする。タイムゾーン名が不正なら invalid-input */
export function zonedDateRangeToUtc(from: string, to: string, timeZone: string): AstroResult<UtcWindow> {
  if (!isValidTimeZone(timeZone)) {
    return { ok: false, error: { code: 'invalid-input', detail: `Invalid time zone: ${timeZone}` } };
  }
  const fromDate = parseCalendarDate(from);
  const toDate = parseCalendarDate(to);
  if (!fromDate || !toDate) {
    return { ok: false, error: { code: 'invalid-input', detail: `Invalid calendar date range: ${from}..${to}` } };
  }
  if (from > to) {
    return { ok: false, error: { code: 'invalid-input', detail: `Range starts after it ends: ${from}..${to}` } };
  }
  // 終わりは to の翌日の 0 時（含まない）。夏時間の切り替わりの日も実際の長さになる
  const next = new Date(utcMillis(toDate.year, toDate.month, toDate.day) + DAY_MS);
  const nextDate = { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
  return {
    ok: true,
    value: { start: new Date(startOfZonedDay(fromDate, timeZone)), end: new Date(startOfZonedDay(nextDate, timeZone)) },
  };
}

/**
 * UTC の時刻を、そのタイムゾーンの YYYY-MM-DD にする。
 * timeZone は検証済みであること（不正な名前なら Intl の RangeError がそのまま投げられる）
 */
export function zonedDate(at: Date, timeZone: string): string {
  const wall = new Date(wallClockMillis(at.getTime(), timeZone));
  const year = String(wall.getUTCFullYear()).padStart(4, '0');
  const month = String(wall.getUTCMonth() + 1).padStart(2, '0');
  const day = String(wall.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 最も近い分に丸める（30 秒以上は切り上げ。1970 年より前も時刻の進む向きに切り上げる） */
export function roundToMinute(at: Date): Date {
  return new Date(Math.floor((at.getTime() + MINUTE_MS / 2) / MINUTE_MS) * MINUTE_MS);
}

/** YYYY-MM-DD（年は 0001〜9999）で、実在する日付か (9.1) */
export function isCalendarDate(value: string): boolean {
  return parseCalendarDate(value) !== null;
}
