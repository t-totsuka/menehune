// 日付の文字列の計算（design.md「CalendarDate」）の単体テスト (5.3, 7.3)。
// 実行環境のタイムゾーンに頼らないことを、TZ を変えて再計算することと、ソースにローカル時刻の
// メソッドが無いことの 2 つで確かめる
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { addDays, datesOfYear, daysBetween, eventDateOf, eventHourOf, jstDateOf, jstHourOf, sexagenaryDayIndex, weekdayOf } from './calendar-date';

describe('addDays', () => {
  it.each([
    ['2024-02-28', 1, '2024-02-29'],
    ['2024-02-29', 1, '2024-03-01'],
    ['2024-03-01', -1, '2024-02-29'],
    ['2023-02-28', 1, '2023-03-01'],
    ['1900-02-28', 1, '1900-03-01'],
    ['2000-02-28', 1, '2000-02-29'],
    ['2024-12-31', 1, '2025-01-01'],
    ['2025-01-01', -1, '2024-12-31'],
    ['1900-01-01', 0, '1900-01-01'],
    ['2100-12-30', 1, '2100-12-31'],
    ['2024-01-01', 366, '2025-01-01'],
    ['2025-01-01', -366, '2024-01-01'],
  ] as const)('%s + %i = %s', (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });
});

describe('daysBetween', () => {
  it.each([
    ['2024-02-28', '2024-03-01', 2],
    ['2023-02-28', '2023-03-01', 1],
    ['2024-12-31', '2025-01-01', 1],
    ['2025-01-01', '2024-12-31', -1],
    ['2024-05-05', '2024-05-05', 0],
    ['1900-01-01', '2100-12-31', 73_413],
  ] as const)('from %s to %s is %i', (from, to, expected) => {
    expect(daysBetween(from, to)).toBe(expected);
  });

  it('is the inverse of addDays', () => {
    expect(addDays('1900-01-01', daysBetween('1900-01-01', '2033-11-22'))).toBe('2033-11-22');
  });
});

describe('weekdayOf', () => {
  it.each([
    ['1900-01-01', 1], // 月曜
    ['2100-12-31', 5], // 金曜
    ['2000-01-01', 6], // 土曜
    ['2024-02-29', 4], // 木曜
    ['2026-12-13', 0], // 日曜
  ] as const)('%s is %i (0 = Sunday)', (date, expected) => {
    expect(weekdayOf(date)).toBe(expected);
  });
});

describe('sexagenaryDayIndex', () => {
  it.each([
    ['1949-10-01', 0], // 甲子
    ['2024-01-01', 0], // 甲子
    ['2000-01-01', 54], // 戊午
    ['2024-01-05', 4], // 戊辰
    ['2023-12-31', 59], // 癸亥
  ] as const)('%s is %i (0 = 甲子)', (date, expected) => {
    expect(sexagenaryDayIndex(date)).toBe(expected);
  });

  it('identifies 戊 days every 10 days and stays in 0..59 across the whole range', () => {
    expect(sexagenaryDayIndex('2024-01-05') % 10).toBe(4);
    expect(sexagenaryDayIndex('2024-01-15') % 10).toBe(4);
    expect(sexagenaryDayIndex('2024-01-14') % 10).not.toBe(4);
    for (const date of ['1900-01-01', '1900-03-01', '2100-12-31']) {
      const index = sexagenaryDayIndex(date);
      expect(Number.isInteger(index) && index >= 0 && index < 60).toBe(true);
    }
    expect(sexagenaryDayIndex(addDays('1900-01-01', 60))).toBe(sexagenaryDayIndex('1900-01-01'));
  });
});

describe('datesOfYear', () => {
  it.each([
    [1900, 365],
    [2000, 366],
    [2023, 365],
    [2024, 366],
    [2100, 365],
  ] as const)('%i has %i days', (year, count) => {
    const dates = datesOfYear(year);
    expect(dates).toHaveLength(count);
    expect(dates[0]).toBe(`${year}-01-01`);
    expect(dates.at(-1)).toBe(`${year}-12-31`);
  });

  it('lists consecutive dates in ascending order', () => {
    const dates = datesOfYear(1900);
    expect(dates).not.toContain('1900-02-29');
    dates.slice(1).forEach((date, i) => expect(addDays(dates[i] ?? '', 1)).toBe(date));
  });
});

describe('jstDateOf and jstHourOf', () => {
  it.each([
    ['2024-12-31T14:59:59Z', '2024-12-31', 23], // 日本時間 0 時の 1 秒前
    ['2024-12-31T15:00:00Z', '2025-01-01', 0], // 日本時間 0 時ちょうど
    ['2024-12-31T15:00:01Z', '2025-01-01', 0], // 日本時間 0 時の 1 秒後
    ['2024-02-28T15:00:00.000Z', '2024-02-29', 0],
    ['2024-03-20T02:59:59Z', '2024-03-20', 11], // 正午の 1 秒前
    ['2024-03-20T03:00:00Z', '2024-03-20', 12], // 正午
    ['2024-03-20T03:00:01Z', '2024-03-20', 12], // 正午の 1 秒後
    ['1899-12-31T15:00:00Z', '1900-01-01', 0],
    ['2100-12-31T14:59:59Z', '2100-12-31', 23],
  ] as const)('%s is %s %i h in JST', (iso, date, hour) => {
    expect(jstDateOf(iso)).toBe(date);
    expect(jstHourOf(iso)).toBe(hour);
  });

  it('accepts an ISO string with an offset', () => {
    expect(jstDateOf('2025-01-01T00:00:00+09:00')).toBe('2025-01-01');
    expect(jstHourOf('2025-01-01T11:59:59+09:00')).toBe(11);
  });
});

describe('eventDateOf and eventHourOf (rounded to the minute, as 030 does)', () => {
  it.each([
    ['2024-12-31T14:59:29.999Z', '2024-12-31', 23], // 23:59:29.999 は 23:59
    ['2024-12-31T14:59:30.000Z', '2025-01-01', 0], // 23:59:30 は翌日の 0:00
    ['2024-03-20T02:59:29.999Z', '2024-03-20', 11], // 11:59:29.999 は午前
    ['2024-03-20T02:59:30.000Z', '2024-03-20', 12], // 11:59:30 は正午に丸めて午後
    ['2100-12-31T14:59:29Z', '2100-12-31', 23],
  ] as const)('%s is %s %i h in JST', (iso, date, hour) => {
    expect(eventDateOf(iso)).toBe(date);
    expect(eventHourOf(iso)).toBe(hour);
  });
});

describe('time zone independence', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  /** 実行環境のタイムゾーンで結果が変わりうる値をまとめて求める */
  function snapshot(): unknown {
    return {
      add: [addDays('2024-02-28', 1), addDays('2024-12-31', 1), addDays('2025-01-01', -1)],
      between: daysBetween('1900-01-01', '2100-12-31'),
      weekday: [weekdayOf('1900-01-01'), weekdayOf('2100-12-31'), weekdayOf('2024-03-31')],
      sexagenary: sexagenaryDayIndex('2024-01-01'),
      years: [datesOfYear(1900).length, datesOfYear(2000).length, datesOfYear(2024).slice(58, 61)],
      jst: [
        jstDateOf('2024-12-31T14:59:59Z'),
        jstDateOf('2024-12-31T15:00:00Z'),
        jstHourOf('2024-03-20T02:59:59Z'),
        jstHourOf('2024-03-20T03:00:00Z'),
      ],
    };
  }

  it('gives the same results under different TZ settings', () => {
    process.env.TZ = 'UTC';
    // TZ の変更が Date のローカル時刻に効く環境であることを先に確かめる
    const utcOffset = new Date(Date.UTC(2024, 6, 1)).getTimezoneOffset();
    const expected = snapshot();
    for (const tz of ['Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      process.env.TZ = tz;
      expect(new Date(Date.UTC(2024, 6, 1)).getTimezoneOffset()).not.toBe(utcOffset);
      expect(snapshot()).toEqual(expected);
    }
  });

  it('does not use local-time Date methods or Intl in the source', () => {
    const source = readFileSync(new URL('./calendar-date.ts', import.meta.url), 'utf8');
    const local =
      /\.(getFullYear|getMonth|getDate|getDay|getHours|getMinutes|getTimezoneOffset|setFullYear|setMonth|setDate|setHours|toLocale\w*|toDateString|toTimeString)\(|new Date\(\s*\d|Intl\./;
    expect(source).not.toMatch(local);
  });
});
