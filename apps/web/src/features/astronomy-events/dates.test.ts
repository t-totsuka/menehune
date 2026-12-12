import { describe, expect, it } from 'vitest';
import { monthRange, relativeDays, todayInTokyo, upcomingRange, validatePeriod } from './dates';

describe('todayInTokyo', () => {
  it('日本時間の日付を返す（UTC の 15 時で日付が変わる）', () => {
    expect(todayInTokyo(new Date('2026-12-12T14:59:59Z'))).toBe('2026-12-12');
    expect(todayInTokyo(new Date('2026-12-12T15:00:00Z'))).toBe('2026-12-13');
    expect(todayInTokyo(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01');
  });

  it('now を省略すると今の時刻で求める', () => {
    expect(todayInTokyo()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('monthRange (6.1)', () => {
  it('今月の 1 日から月末まで', () => {
    expect(monthRange('2026-12-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthRange('2027-04-30')).toEqual({ from: '2027-04-01', to: '2027-04-30' });
  });

  it('2 月は平年 28 日、閏年 29 日まで', () => {
    expect(monthRange('2027-02-14')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(monthRange('2028-02-01')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2100-02-10')).toEqual({ from: '2100-02-01', to: '2100-02-28' });
  });
});

describe('upcomingRange (7.1)', () => {
  it('今日から 14 日後まで（月と年をまたぐ）', () => {
    expect(upcomingRange('2026-12-12')).toEqual({ from: '2026-12-12', to: '2026-12-26' });
    expect(upcomingRange('2026-12-25')).toEqual({ from: '2026-12-25', to: '2027-01-08' });
    expect(upcomingRange('2028-02-20')).toEqual({ from: '2028-02-20', to: '2028-03-05' });
  });
});

describe('relativeDays (6.5, 6.6)', () => {
  it('今日は 0、明日は 1、昨日は過去', () => {
    expect(relativeDays('2026-12-12', '2026-12-12')).toBe(0);
    expect(relativeDays('2026-12-13', '2026-12-12')).toBe(1);
    expect(relativeDays('2026-12-11', '2026-12-12')).toBe('past');
  });

  it('日付で数え、月と年と閏日をまたいでも正しい', () => {
    expect(relativeDays('2027-01-01', '2026-12-31')).toBe(1);
    expect(relativeDays('2028-03-01', '2028-02-28')).toBe(2);
    expect(relativeDays('2027-12-12', '2026-12-12')).toBe(365);
    expect(relativeDays('2020-01-01', '2026-12-12')).toBe('past');
  });
});

describe('validatePeriod (6.4)：API の期間の検証と同じ規則', () => {
  it('1 日から 1 年後の前日までは通す', () => {
    expect(validatePeriod('2026-12-12', '2026-12-12')).toBeNull();
    // 365 日（平年）
    expect(validatePeriod('2026-01-01', '2026-12-31')).toBeNull();
    // 366 日（閏年の 1 年）
    expect(validatePeriod('2028-01-01', '2028-12-31')).toBeNull();
    // 閏日をまたぐ 1 年は 366 日
    expect(validatePeriod('2027-03-01', '2028-02-29')).toBeNull();
  });

  it('1 年より長い期間は longer-than-year', () => {
    // 平年からの 366 日
    expect(validatePeriod('2026-01-01', '2027-01-01')).toBe('longer-than-year');
    // 閏年の 367 日
    expect(validatePeriod('2028-01-01', '2029-01-01')).toBe('longer-than-year');
    expect(validatePeriod('2027-03-01', '2028-03-01')).toBe('longer-than-year');
  });

  it('2 月 29 日からは、翌年の 2 月 28 日まで', () => {
    expect(validatePeriod('2028-02-29', '2029-02-28')).toBeNull();
    expect(validatePeriod('2028-02-29', '2029-03-01')).toBe('longer-than-year');
  });

  it('開始日が終了日より後なら from-after-to', () => {
    expect(validatePeriod('2026-12-13', '2026-12-12')).toBe('from-after-to');
    expect(validatePeriod('2027-01-01', '2026-12-31')).toBe('from-after-to');
  });

  it('実在しない日付と形の誤りは invalid-date', () => {
    expect(validatePeriod('2027-02-29', '2027-03-01')).toBe('invalid-date');
    expect(validatePeriod('2026-12-01', '2026-13-01')).toBe('invalid-date');
    expect(validatePeriod('', '2026-12-01')).toBe('invalid-date');
    expect(validatePeriod('2026-12-1', '2026-12-31')).toBe('invalid-date');
    expect(validatePeriod('0000-01-01', '0000-01-02')).toBe('invalid-date');
  });
});
