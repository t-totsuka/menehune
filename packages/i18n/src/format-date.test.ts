import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { formatDate, type DateStyle } from './format-date';

const DATE = '2026-11-16';
const DATETIME = '2026-11-16T18:42:00+09:00';

// The table of the mockups' i18n.js (glossary formats, 6.3).
const EXPECTED: Record<'ja' | 'en', Record<DateStyle, [string, string]>> = {
  ja: {
    'date-long': [DATE, '2026年11月16日(月)'],
    'date-short': [DATE, '11月16日(月)'],
    weekday: [DATE, '月'],
    time: [DATETIME, '18:42'],
    datetime: [DATETIME, '2026年11月16日(月) 18:42'],
    'month-year': [DATE, '2026年11月'],
  },
  en: {
    'date-long': [DATE, 'Mon, Nov 16, 2026'],
    'date-short': [DATE, 'Mon, Nov 16'],
    weekday: [DATE, 'Mon'],
    time: [DATETIME, '18:42'],
    datetime: [DATETIME, 'Mon, Nov 16, 2026, 18:42'],
    'month-year': [DATE, 'November 2026'],
  },
};

const ORIGINAL_TZ = process.env['TZ'];

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each([['Asia/Tokyo'], ['America/New_York']])('formatDate on a device in %s', (deviceZone) => {
  beforeAll(() => {
    process.env['TZ'] = deviceZone;
  });
  afterAll(() => {
    if (ORIGINAL_TZ === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ORIGINAL_TZ;
  });

  it('runs in that device time zone', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(deviceZone);
  });

  for (const locale of ['ja', 'en'] as const) {
    for (const [style, [input, expected]] of Object.entries(EXPECTED[locale])) {
      it(`${locale} ${style}: ${input} -> ${expected}`, () => {
        expect(formatDate(input, style as DateStyle, { locale })).toBe(expected);
      });
    }
  }

  it('shows Tokyo time in 24-hour notation whatever the input offset', () => {
    expect(formatDate('2026-11-16T09:42:00Z', 'time', { locale: 'ja' })).toBe('18:42');
    expect(formatDate('2026-11-16T15:05:00Z', 'datetime', { locale: 'ja' })).toBe('2026年11月17日(火) 00:05');
    expect(formatDate('2026-11-16T15:05:00Z', 'datetime', { locale: 'en' })).toBe('Tue, Nov 17, 2026, 00:05');
    expect(formatDate('2026-11-16T04:07:00+09:00', 'time', { locale: 'en' })).toBe('04:07');
  });

  it('reads a date-time without an offset as Tokyo time and a date as that day in Tokyo', () => {
    expect(formatDate('2026-11-16T00:30', 'datetime', { locale: 'en' })).toBe('Mon, Nov 16, 2026, 00:30');
    expect(formatDate('2026-01-01', 'date-long', { locale: 'ja' })).toBe('2026年1月1日(木)');
    expect(formatDate('2026-12-31', 'weekday', { locale: 'ja' })).toBe('木');
  });

  it('adds the offset when another time zone is given (6.4)', () => {
    const ny = { timeZone: 'America/New_York' };
    expect(formatDate(DATETIME, 'datetime', { locale: 'en', ...ny })).toBe('Mon, Nov 16, 2026, 04:42 (GMT-5)');
    expect(formatDate(DATETIME, 'datetime', { locale: 'ja', ...ny })).toBe('2026年11月16日(月) 04:42 (GMT-5)');
    expect(formatDate('2026-07-01T12:00:00+09:00', 'time', { locale: 'en', ...ny })).toBe('23:00 (GMT-4)');
    expect(formatDate(DATETIME, 'time', { locale: 'en', timeZone: 'Asia/Kolkata' })).toBe('15:12 (GMT+5:30)');
    expect(formatDate(DATE, 'date-long', { locale: 'en', ...ny })).toBe('Mon, Nov 16, 2026 (GMT-5)');
  });

  it('adds no offset for Asia/Tokyo given explicitly', () => {
    expect(formatDate(DATETIME, 'datetime', { locale: 'ja', timeZone: 'Asia/Tokyo' })).toBe('2026年11月16日(月) 18:42');
  });
});

describe('formatDate on invalid input', () => {
  it('returns an invalid value as it is and warns', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(formatDate('not-a-date', 'date-long', { locale: 'ja' })).toBe('not-a-date');
    expect(formatDate('2026-13-45', 'date-long', { locale: 'ja' })).toBe('2026-13-45');
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('throws on an unknown time zone', () => {
    expect(() => formatDate(DATETIME, 'time', { locale: 'en', timeZone: 'Mars/Olympus' })).toThrow(RangeError);
  });
});
