// Date and time formatting fixed to Japan time in 24-hour notation (6.1–6.4), moved from the
// mockups' i18n.js. Strings are assembled from Intl.DateTimeFormat#formatToParts so the
// punctuation does not depend on the ICU version.
//
//   style        ja                          en
//   date-long    2026年11月16日(月)           Mon, Nov 16, 2026
//   date-short   11月16日(月)                 Mon, Nov 16
//   weekday      月                          Mon
//   time         18:42                       18:42
//   datetime     2026年11月16日(月) 18:42     Mon, Nov 16, 2026, 18:42
//   month-year   2026年11月                   November 2026
import type { Locale } from './locales';

export type DateStyle = 'date-long' | 'date-short' | 'weekday' | 'time' | 'datetime' | 'month-year';

export interface FormatDateOptions {
  locale: Locale;
  /** Defaults to Asia/Tokyo. Any other zone appends its offset, e.g. " (GMT-5)" (6.4). */
  timeZone?: string;
}

const TOKYO = 'Asia/Tokyo';
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/** BCP 47 tag per locale. Adding a language: add its tag here and its function to ASSEMBLERS. */
const LOCALE_TAGS: Readonly<Record<Locale, string>> = { ja: 'ja-JP', en: 'en-US' };

interface Parts {
  year: string;
  monthNum: string;
  monthShort: string;
  monthLong: string;
  day: string;
  weekday: string;
  time: string;
}

/**
 * The instant to format and the zone to read it in. A date (YYYY-MM-DD) means that calendar day
 * wherever it is shown, so it is read at UTC midnight in UTC. A date-time without an offset is
 * read as Tokyo time.
 */
function parse(value: string): { date: Date; dateOnly: boolean } | null {
  const day = DATE_ONLY.exec(value);
  if (day) {
    const [y, m, d] = [Number(day[1]), Number(day[2]), Number(day[3])];
    const date = new Date(Date.UTC(y, m - 1, d));
    const valid = date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
    return valid ? { date, dateOnly: true } : null;
  }
  let iso = value;
  if (LOCAL_DATE_TIME.test(value)) iso = `${value}+09:00`;
  else if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : { date, dateOnly: false };
}

function partsOf(locale: Locale, date: Date, timeZone: string): Parts {
  const read = (opts: Intl.DateTimeFormatOptions): Record<string, string> => {
    const out: Record<string, string> = {};
    const fmt = new Intl.DateTimeFormat(LOCALE_TAGS[locale], { timeZone, calendar: 'gregory', ...opts });
    for (const p of fmt.formatToParts(date)) out[p.type] = p.value;
    return out;
  };
  const numeric = read({ year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' });
  const hm = read({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return {
    year: numeric['year'] ?? '',
    monthNum: numeric['month'] ?? '',
    monthShort: read({ month: 'short' })['month'] ?? '',
    monthLong: read({ month: 'long' })['month'] ?? '',
    day: numeric['day'] ?? '',
    weekday: numeric['weekday'] ?? '',
    time: `${hm['hour'] ?? ''}:${hm['minute'] ?? ''}`,
  };
}

function assembleJa(style: DateStyle, p: Parts): string {
  const dateLong = `${p.year}年${p.monthNum}月${p.day}日(${p.weekday})`;
  switch (style) {
    case 'date-long': return dateLong;
    case 'date-short': return `${p.monthNum}月${p.day}日(${p.weekday})`;
    case 'weekday': return p.weekday;
    case 'time': return p.time;
    case 'datetime': return `${dateLong} ${p.time}`;
    case 'month-year': return `${p.year}年${p.monthNum}月`;
  }
}

function assembleEn(style: DateStyle, p: Parts): string {
  const dateLong = `${p.weekday}, ${p.monthShort} ${p.day}, ${p.year}`;
  switch (style) {
    case 'date-long': return dateLong;
    case 'date-short': return `${p.weekday}, ${p.monthShort} ${p.day}`;
    case 'weekday': return p.weekday;
    case 'time': return p.time;
    case 'datetime': return `${dateLong}, ${p.time}`;
    case 'month-year': return `${p.monthLong} ${p.year}`;
  }
}

/** How each language puts the parts together. Adding a language: add its function here. */
const ASSEMBLERS: Readonly<Record<Locale, (style: DateStyle, p: Parts) => string>> = { ja: assembleJa, en: assembleEn };

/** "GMT-5", "GMT+5:30" for the zone at that instant (the same notation in every language). */
function offsetOf(date: Date, timeZone: string): string {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' });
  return fmt.formatToParts(date).find((p) => p.type === 'timeZoneName')?.value ?? timeZone;
}

/**
 * Formats 'YYYY-MM-DD' (that calendar day) or an ISO 8601 date-time (no offset = Japan time).
 * An invalid value is returned as it is with a warning. An unknown timeZone throws a RangeError.
 */
export function formatDate(value: string, style: DateStyle, options: FormatDateOptions): string {
  const timeZone = options.timeZone ?? TOKYO;
  const parsed = parse(value);
  if (parsed === null) {
    console.warn(`[i18n] invalid date "${value}"`);
    return value;
  }
  const { date, dateOnly } = parsed;
  const text = ASSEMBLERS[options.locale](style, partsOf(options.locale, date, dateOnly ? 'UTC' : timeZone));
  if (timeZone === TOKYO) return text;
  // For a date, the offset of that day around noon in the zone.
  const at = dateOnly ? new Date(date.getTime() + 12 * 3600_000) : date;
  return `${text} (${offsetOf(at, timeZone)})`;
}
