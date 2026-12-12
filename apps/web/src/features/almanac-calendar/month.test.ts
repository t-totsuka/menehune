import { afterEach, describe, expect, it, vi } from 'vitest';
import { canMove, isAlmanacDate, monthDays, monthGrid, parseMonth, shiftMonth, thisMonthInTokyo } from './month';

afterEach(() => {
  vi.useRealTimers();
});

describe('thisMonthInTokyo (7.1)', () => {
  it('日本時間の月を返す（UTC では前の月の瞬間でも、日本時間で翌月なら翌月）', () => {
    expect(thisMonthInTokyo(new Date('2026-12-31T14:59:59Z'))).toBe('2026-12');
    expect(thisMonthInTokyo(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01');
    expect(thisMonthInTokyo(new Date('2027-02-28T15:00:00Z'))).toBe('2027-03');
  });

  it('引数を省くと今の時刻の日本時間の月', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-03-31T15:30:00Z'));
    expect(thisMonthInTokyo()).toBe('2027-04');
  });
});

describe('parseMonth (7.2, 7.9)', () => {
  // 今月は日本時間で 2027-01（UTC ではまだ 2026-12-31）
  const NOW = new Date('2026-12-31T16:00:00Z');
  const withNow = <T>(fn: () => T): T => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    return fn();
  };

  it('対象期間の中の YYYY-MM はその月を返し、問題なし', () => {
    expect(parseMonth('2027-03')).toEqual({ month: '2027-03', problem: null });
    expect(parseMonth('1900-01')).toEqual({ month: '1900-01', problem: null });
    expect(parseMonth('2100-12')).toEqual({ month: '2100-12', problem: null });
  });

  it('未指定は今月で、問題なし', () => {
    expect(withNow(() => parseMonth(undefined))).toEqual({ month: '2027-01', problem: null });
  });

  it('形の誤りは今月と invalid（2027-13 は月が範囲の外の形の誤り）', () => {
    withNow(() => {
      for (const value of ['2027-13', '2027-00', '2027-3', '202703', '2027-03-01', 'abcd-ef', '', ' 2027-03']) {
        expect(parseMonth(value), value).toEqual({ month: '2027-01', problem: 'invalid' });
      }
    });
  });

  it('対象期間（1900-01〜2100-12）の外は今月と out-of-range', () => {
    withNow(() => {
      expect(parseMonth('1899-12')).toEqual({ month: '2027-01', problem: 'out-of-range' });
      expect(parseMonth('2101-01')).toEqual({ month: '2027-01', problem: 'out-of-range' });
    });
  });
});

describe('shiftMonth と canMove (7.6, 7.10)', () => {
  it('前後の月（年の境目を越える）', () => {
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-03', 1)).toBe('2027-04');
    expect(shiftMonth('2027-03', -1)).toBe('2027-02');
  });

  it('1900-01 では前へ、2100-12 では次へ移れない', () => {
    expect(canMove('1900-01', -1)).toBe(false);
    expect(canMove('1900-01', 1)).toBe(true);
    expect(canMove('2100-12', 1)).toBe(false);
    expect(canMove('2100-12', -1)).toBe(true);
    expect(canMove('1900-02', -1)).toBe(true);
    expect(canMove('2100-11', 1)).toBe(true);
  });
});

describe('monthDays (7.2)', () => {
  it('月の 1 日と月末（うるう年の 2 月を含む）', () => {
    expect(monthDays('2027-03')).toEqual({ from: '2027-03-01', to: '2027-03-31' });
    expect(monthDays('2027-04')).toEqual({ from: '2027-04-01', to: '2027-04-30' });
    expect(monthDays('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthDays('1900-02')).toEqual({ from: '1900-02-01', to: '1900-02-28' });
    expect(monthDays('2000-02')).toEqual({ from: '2000-02-01', to: '2000-02-29' });
  });
});

describe('monthGrid (7.3)', () => {
  it('月曜始まりの週で、月の外は null（2027-03 は 1 日が月曜）', () => {
    const grid = monthGrid('2027-03');
    expect(grid).toHaveLength(5);
    expect(grid[0]).toEqual(['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05', '2027-03-06', '2027-03-07']);
    expect(grid[4]).toEqual(['2027-03-29', '2027-03-30', '2027-03-31', null, null, null, null]);
  });

  it('1 日が日曜の月は、最初の週の月曜〜土曜が空（2026-11）', () => {
    const grid = monthGrid('2026-11');
    expect(grid[0]).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(grid.at(-1)).toEqual(['2026-11-30', null, null, null, null, null, null]);
    expect(grid).toHaveLength(6);
  });

  it('すべての週が 7 日で、月の日がちょうど 1 回ずつ昇順に並ぶ（1900-01、2100-12、2028-02）', () => {
    for (const month of ['1900-01', '2100-12', '2028-02', '2027-02']) {
      const grid = monthGrid(month);
      expect(grid.every((week) => week.length === 7)).toBe(true);
      const days = grid.flat().filter((d): d is string => d !== null);
      const { from, to } = monthDays(month);
      expect(days[0]).toBe(from);
      expect(days.at(-1)).toBe(to);
      expect(days).toHaveLength(Number(to.slice(8)));
      // 最初と最後の週は空でない
      expect(grid[0]?.some((d) => d !== null)).toBe(true);
      expect(grid.at(-1)?.some((d) => d !== null)).toBe(true);
    }
  });

  it('1900-01-01 は月曜、2100-12-31 は金曜の列', () => {
    expect(monthGrid('1900-01')[0]?.[0]).toBe('1900-01-01');
    const last = monthGrid('2100-12').at(-1);
    expect(last?.[4]).toBe('2100-12-31');
    expect(last?.[5]).toBeNull();
  });
});

describe('isAlmanacDate (8.6)', () => {
  it('対象期間の中の実在する YYYY-MM-DD は true（端の日とうるう日を含む）', () => {
    expect(isAlmanacDate('2027-03-20')).toBe(true);
    expect(isAlmanacDate('1900-01-01')).toBe(true);
    expect(isAlmanacDate('2100-12-31')).toBe(true);
    expect(isAlmanacDate('2028-02-29')).toBe(true);
    expect(isAlmanacDate('2000-02-29')).toBe(true);
  });

  it('存在しない日付は false（2 月 30 日、平年の 2 月 29 日、1900 年と 2100 年の 2 月 29 日、31 日のない月）', () => {
    expect(isAlmanacDate('2027-02-30')).toBe(false);
    expect(isAlmanacDate('2027-02-29')).toBe(false);
    expect(isAlmanacDate('1900-02-29')).toBe(false);
    expect(isAlmanacDate('2100-02-29')).toBe(false);
    expect(isAlmanacDate('2027-04-31')).toBe(false);
    expect(isAlmanacDate('2027-13-01')).toBe(false);
    expect(isAlmanacDate('2027-00-10')).toBe(false);
    expect(isAlmanacDate('2027-01-00')).toBe(false);
  });

  it('YYYY-MM-DD の形でなければ false', () => {
    for (const value of ['', '2027-3-20', '2027-03-2', '20270320', '2027-03', '2027-03-20T00:00', ' 2027-03-20', '２０２７-03-20', 'abcd-ef-gh']) {
      expect(isAlmanacDate(value)).toBe(false);
    }
  });

  it('対象期間（1900-01-01〜2100-12-31）の外は false', () => {
    expect(isAlmanacDate('1899-12-31')).toBe(false);
    expect(isAlmanacDate('2101-01-01')).toBe(false);
    expect(isAlmanacDate('0001-01-01')).toBe(false);
  });
});
