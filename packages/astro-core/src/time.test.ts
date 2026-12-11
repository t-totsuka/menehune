// 日付、タイムゾーン、分への丸め（design.md「AstroResult と ZonedTime」）の単体テスト (1.4, 4.1, 9.1)
import { describe, expect, it } from 'vitest';
import { isCalendarDate, roundToMinute, zonedDate, zonedDateRangeToUtc } from './time';

const HOUR = 3_600_000;

/** 成功した窓を取り出す。失敗ならテストを落とす */
function windowOf(from: string, to: string, timeZone: string): { start: Date; end: Date } {
  const result = zonedDateRangeToUtc(from, to, timeZone);
  if (!result.ok) throw new Error(`unexpected error: ${result.error.detail}`);
  return result.value;
}

describe('zonedDateRangeToUtc', () => {
  it('turns a JST date range into a UTC window from 00:00 JST to 00:00 JST of the day after `to` (1.4)', () => {
    const { start, end } = windowOf('2027-01-10', '2027-01-12', 'Asia/Tokyo');
    expect(start.toISOString()).toBe('2027-01-09T15:00:00.000Z');
    expect(end.toISOString()).toBe('2027-01-12T15:00:00.000Z');
    // start を含み end を含まない
    expect(zonedDate(start, 'Asia/Tokyo')).toBe('2027-01-10');
    expect(zonedDate(new Date(start.getTime() - 1), 'Asia/Tokyo')).toBe('2027-01-09');
    expect(zonedDate(new Date(end.getTime() - 1), 'Asia/Tokyo')).toBe('2027-01-12');
    expect(zonedDate(end, 'Asia/Tokyo')).toBe('2027-01-13');
  });

  it('gives a single JST day a 24-hour window', () => {
    const { start, end } = windowOf('2027-01-10', '2027-01-10', 'Asia/Tokyo');
    expect(start.toISOString()).toBe('2027-01-09T15:00:00.000Z');
    expect(end.getTime() - start.getTime()).toBe(24 * HOUR);
  });

  it('makes the New York spring-forward day 23 hours long (4.1)', () => {
    const { start, end } = windowOf('2027-03-14', '2027-03-14', 'America/New_York');
    expect(start.toISOString()).toBe('2027-03-14T05:00:00.000Z'); // 0 時 EST (UTC-5)
    expect(end.toISOString()).toBe('2027-03-15T04:00:00.000Z'); // 0 時 EDT (UTC-4)
    expect(end.getTime() - start.getTime()).toBe(23 * HOUR);
  });

  it('makes the New York fall-back day 25 hours long (4.1)', () => {
    const { start, end } = windowOf('2027-11-07', '2027-11-07', 'America/New_York');
    expect(start.toISOString()).toBe('2027-11-07T04:00:00.000Z'); // 0 時 EDT
    expect(end.toISOString()).toBe('2027-11-08T05:00:00.000Z'); // 0 時 EST
    expect(end.getTime() - start.getTime()).toBe(25 * HOUR);
  });

  it('starts the day at the transition when local midnight does not exist (America/Santiago)', () => {
    // チリは 2026-09-06 の 0 時に 1 時へ進む。その日の始まりは切り替わりの時刻
    const { start, end } = windowOf('2026-09-06', '2026-09-06', 'America/Santiago');
    expect(start.toISOString()).toBe('2026-09-06T04:00:00.000Z');
    expect(end.toISOString()).toBe('2026-09-07T03:00:00.000Z');
    expect(zonedDate(start, 'America/Santiago')).toBe('2026-09-06');
    expect(zonedDate(new Date(start.getTime() - 1), 'America/Santiago')).toBe('2026-09-05');
  });

  it('handles UTC and the edges of the year range 0001..9999 (9.1)', () => {
    const first = windowOf('0001-01-01', '0001-01-01', 'UTC');
    expect(first.start.getTime()).toBe(Date.parse('0001-01-01T00:00:00Z'));
    expect(first.end.getTime() - first.start.getTime()).toBe(24 * HOUR);

    const last = windowOf('9999-12-31', '9999-12-31', 'Asia/Tokyo');
    expect(zonedDate(last.start, 'Asia/Tokyo')).toBe('9999-12-31');
    expect(zonedDate(new Date(last.end.getTime() - 1), 'Asia/Tokyo')).toBe('9999-12-31');
    expect(last.end.getTime() - last.start.getTime()).toBe(24 * HOUR);

    // 0001 年の東京は地方平時（秒を含むオフセット）。それでも 0 時から翌日の 0 時まで
    const tokyo = windowOf('0001-01-01', '0001-01-01', 'Asia/Tokyo');
    expect(zonedDate(tokyo.start, 'Asia/Tokyo')).toBe('0001-01-01');
    expect(zonedDate(new Date(tokyo.start.getTime() - 1), 'Asia/Tokyo')).toBe('0000-12-31');
    expect(tokyo.end.getTime() - tokyo.start.getTime()).toBe(24 * HOUR);
  });

  it('returns invalid-input for an unknown time zone name', () => {
    const result = zonedDateRangeToUtc('2027-01-10', '2027-01-10', 'Mars/Olympus_Mons');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('invalid-input');
  });

  it('returns invalid-input for a non-calendar date or from after to', () => {
    for (const [from, to] of [
      ['2027-02-30', '2027-03-01'],
      ['2027-01-10', '2027-1-11'],
      ['2027-01-12', '2027-01-11'],
    ] as const) {
      const result = zonedDateRangeToUtc(from, to, 'Asia/Tokyo');
      expect(result.ok, `${from}..${to}`).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('invalid-input');
    }
  });
});

describe('zonedDate', () => {
  it('returns the date in the given time zone', () => {
    const at = new Date('2027-01-09T15:30:00Z');
    expect(zonedDate(at, 'Asia/Tokyo')).toBe('2027-01-10');
    expect(zonedDate(at, 'UTC')).toBe('2027-01-09');
    expect(zonedDate(at, 'America/New_York')).toBe('2027-01-09');
  });

  it('writes years before 1000 and 1 BC (year 0) with four digits', () => {
    expect(zonedDate(new Date('0001-01-01T00:00:00Z'), 'America/New_York')).toBe('0000-12-31');
    expect(zonedDate(new Date('0999-06-01T12:00:00Z'), 'UTC')).toBe('0999-06-01');
  });
});

describe('roundToMinute', () => {
  it('rounds 29.999 seconds down and 30 seconds up', () => {
    expect(roundToMinute(new Date('2027-01-10T08:19:29.999Z')).toISOString()).toBe('2027-01-10T08:19:00.000Z');
    expect(roundToMinute(new Date('2027-01-10T08:19:29Z')).toISOString()).toBe('2027-01-10T08:19:00.000Z');
    expect(roundToMinute(new Date('2027-01-10T08:19:30Z')).toISOString()).toBe('2027-01-10T08:20:00.000Z');
    expect(roundToMinute(new Date('2027-01-10T23:59:30Z')).toISOString()).toBe('2027-01-11T00:00:00.000Z');
  });

  it('rounds 30 seconds up for times before 1970 as well', () => {
    expect(roundToMinute(new Date('1900-01-01T00:00:30Z')).toISOString()).toBe('1900-01-01T00:01:00.000Z');
    expect(roundToMinute(new Date('1900-01-01T00:00:29Z')).toISOString()).toBe('1900-01-01T00:00:00.000Z');
  });
});

describe('isCalendarDate', () => {
  it('accepts real dates from 0001-01-01 to 9999-12-31 (9.1)', () => {
    expect(isCalendarDate('0001-01-01')).toBe(true);
    expect(isCalendarDate('9999-12-31')).toBe(true);
    expect(isCalendarDate('2027-01-10')).toBe(true);
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(isCalendarDate('2000-02-29')).toBe(true);
  });

  it('rejects dates that do not exist', () => {
    expect(isCalendarDate('2027-02-30')).toBe(false);
    expect(isCalendarDate('2027-02-29')).toBe(false);
    expect(isCalendarDate('1900-02-29')).toBe(false);
    expect(isCalendarDate('2027-04-31')).toBe(false);
    expect(isCalendarDate('2027-13-01')).toBe(false);
    expect(isCalendarDate('2027-00-10')).toBe(false);
    expect(isCalendarDate('2027-01-00')).toBe(false);
    expect(isCalendarDate('0000-01-01')).toBe(false);
  });

  it('rejects other formats', () => {
    for (const value of ['', '2027-1-10', '27-01-10', '10000-01-01', '+002027-01-10', '2027/01/10', '2027-01-10T00:00:00Z', ' 2027-01-10', '２０２７-01-10']) {
      expect(isCalendarDate(value), value).toBe(false);
    }
  });
});
