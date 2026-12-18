// 1 年と期間の暦の組み立て（design.md「AlmanacAssembler」）の単体テスト (2.3, 6.4, 9.1, 9.5)。
// - 期間（両端を含む）の全日が昇順でそろう。年をまたぐ期間は、各年の 1 年の暦をつないだものと同じ
// - 範囲の外と誤った日付、向きの誤りは invalid-input。同じ入力に同じ結果を返す
// - 2033 年問題の期間の旧暦は LUNAR_2033_MONTHS の表から決まり、六曜はその旧暦から求まる (2.3)
// - 春分の日・秋分の日が、二十四節気の春分・秋分の日と一致する (6.4)
// - 対象期間の端の年（1900 年と 2100 年）も、窓（1899-11-01〜、〜2101-05-01）で計算できる
// - 対象期間のすべての年（1900〜2100 年）が not-computable にならない（API が 400 を返す年がない）。201 年の計算で数秒かかる
import { describe, expect, it } from 'vitest';
import { computeAlmanacYear, findAlmanacDays, isInAlmanacRange } from './almanac';
import { addDays, datesOfYear, daysBetween, weekdayOf } from './calendar-date';
import { LUNAR_2033_PERIOD, ZASSETSU_IDS, type AlmanacDay } from './contract';
import { LUNAR_2033_MONTHS } from './lunar';
import { rokuyoOf } from './rokuyo';

function yearOf(year: number): readonly AlmanacDay[] {
  const result = computeAlmanacYear(year);
  if (!result.ok) throw new Error(`computeAlmanacYear(${String(year)}) failed: ${result.error.detail}`);
  return result.value;
}

function daysOf(from: string, to: string): readonly AlmanacDay[] {
  const result = findAlmanacDays(from, to);
  if (!result.ok) throw new Error(`findAlmanacDays(${from}, ${to}) failed: ${result.error.detail}`);
  return result.value;
}

/** dates が from から 1 日ずつ昇順に並ぶか */
function expectConsecutive(days: readonly AlmanacDay[], from: string, to: string): void {
  expect(days).toHaveLength(daysBetween(from, to) + 1);
  for (const [index, day] of days.entries()) expect(day.date).toBe(addDays(from, index));
}

describe('isInAlmanacRange', () => {
  it('accepts real dates from 1900-01-01 to 2100-12-31', () => {
    for (const date of ['1900-01-01', '2000-02-29', '2027-03-21', '2100-12-31']) expect(isInAlmanacRange(date)).toBe(true);
  });

  it('rejects dates outside the range and malformed or non-existent dates', () => {
    for (const date of ['1899-12-31', '2101-01-01', '2027-02-29', '1900-02-29', '2027-13-01', '2027-1-01', '2027-01-01T00:00', '', 'abc']) {
      expect(isInAlmanacRange(date)).toBe(false);
    }
  });
});

describe('computeAlmanacYear (9.1)', () => {
  it('returns every day of the year in ascending order with consistent fields', () => {
    const days = yearOf(2027);
    expect(days.map((day) => day.date)).toEqual(datesOfYear(2027));
    for (const day of days) {
      expect(day.weekday).toBe(weekdayOf(day.date));
      expect(day.lunar.day).toBeGreaterThanOrEqual(1);
      expect(day.lunar.day).toBeLessThanOrEqual(30);
      expect(day.lunar.month).toBeGreaterThanOrEqual(1);
      expect(day.lunar.month).toBeLessThanOrEqual(12);
      expect(day.lunar.ambiguous).toBe(false);
      expect(day.rokuyo).toBe(rokuyoOf(day.lunar));
      expect(Number.isFinite(day.moonAge)).toBe(true);
      expect(day.moonAge).toBeGreaterThanOrEqual(0);
      expect(day.moonAge).toBeLessThan(30);
      expect(day.kou.day).toBeGreaterThanOrEqual(1);
      expect(day.kou.day).toBeLessThanOrEqual(6);
      expect(day.kou.start).toBe(day.kou.day === 1);
      expect([...day.zassetsu].sort((a, b) => ZASSETSU_IDS.indexOf(a) - ZASSETSU_IDS.indexOf(b))).toEqual(day.zassetsu);
    }
  });

  it('puts the 24 sekki, about 48 moon phases and the holidays of the year on their days', () => {
    const days = yearOf(2027);
    expect(days.filter((day) => day.sekki !== null)).toHaveLength(24);
    expect(days.filter((day) => day.kou.start)).toHaveLength(72);
    const phases = days.filter((day) => day.moonPhase !== null).length;
    expect(phases).toBeGreaterThanOrEqual(48);
    expect(phases).toBeLessThanOrEqual(50);
    expect(days.find((day) => day.date === '2027-01-01')?.holiday).toBe('ganjitsu');
    expect(days.find((day) => day.date === '2027-02-04')?.sekki).toBe('risshun');
    expect(days.find((day) => day.date === '2027-02-03')?.zassetsu).toEqual(['setsubun']);
    expect(days.filter((day) => day.holiday !== null).length).toBeGreaterThanOrEqual(16);
  });

  it('starts the lunar month on the day of the new moon', () => {
    const days = yearOf(2027);
    const firsts = days.filter((day) => day.lunar.day === 1);
    expect(firsts.length).toBeGreaterThanOrEqual(12);
    for (const day of firsts) {
      expect(day.moonPhase, day.date).toBe('new-moon');
      // 正午月齢は、朔が正午より前なら 0.x、正午より後なら前の朔からの値（29 前後）
      expect(day.moonAge < 1 || day.moonAge > 28, day.date).toBe(true);
    }
  });

  it('computes the edge years 1900 and 2100 with the window from 1899-11-01 to 2101-05-01', () => {
    const first = yearOf(1900);
    expect(first).toHaveLength(365);
    expect(first[0]?.date).toBe('1900-01-01');
    expect(first.every((day) => day.holiday === null)).toBe(true);
    const last = yearOf(2100);
    expect(last).toHaveLength(365);
    expect(last.at(-1)?.date).toBe('2100-12-31');
    expect(last.find((day) => day.date === '2100-01-01')?.holiday).toBe('ganjitsu');
  });

  // 201 年で約 3.5 秒。カバレッジを測る実行では遅くなるので、時間の上限を広くとる（性能の検査ではないので PERF_SKIP では飛ばさない）
  it('computes every year from 1900 to 2100 without not-computable', () => {
    const failed: string[] = [];
    for (let year = 1900; year <= 2100; year += 1) {
      const result = computeAlmanacYear(year);
      if (!result.ok) failed.push(`${String(year)} ${result.error.code} ${result.error.detail}`);
      else if (result.value.length !== datesOfYear(year).length) failed.push(`${String(year)} has ${String(result.value.length)} days`);
    }
    expect(failed).toEqual([]);
  }, 60_000);

  it('returns invalid-input for years outside 1900..2100 and non-integer years', () => {
    for (const year of [1899, 2101, 2027.5, Number.NaN]) {
      const result = computeAlmanacYear(year);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('invalid-input');
    }
  });
});

describe('findAlmanacDays (9.1, 9.5)', () => {
  it('returns every day of the period, both ends included, in ascending order', () => {
    expectConsecutive(daysOf('2027-03-01', '2027-03-31'), '2027-03-01', '2027-03-31');
    expectConsecutive(daysOf('2027-03-21', '2027-03-21'), '2027-03-21', '2027-03-21');
  });

  it('joins the years of a period across the year boundary', () => {
    const days = daysOf('2026-12-20', '2027-01-10');
    expectConsecutive(days, '2026-12-20', '2027-01-10');
    const expected = [...yearOf(2026).filter((day) => day.date >= '2026-12-20'), ...yearOf(2027).filter((day) => day.date <= '2027-01-10')];
    expect(days).toEqual(expected);
    // 年をまたいでも、旧暦の日と候の日数は 1 日ずつ続く
    for (let index = 1; index < days.length; index += 1) {
      const previous = days[index - 1];
      const current = days[index];
      if (previous === undefined || current === undefined) continue;
      if (current.lunar.day !== 1) expect(current.lunar.day).toBe(previous.lunar.day + 1);
      if (!current.kou.start) expect(current.kou.day).toBe(previous.kou.day + 1);
    }
  });

  it('covers a whole year period across two calendar years', () => {
    expectConsecutive(daysOf('2026-07-01', '2027-06-30'), '2026-07-01', '2027-06-30');
  });

  it('covers both ends of the range', () => {
    expectConsecutive(daysOf('1900-01-01', '1900-01-31'), '1900-01-01', '1900-01-31');
    expectConsecutive(daysOf('2100-12-01', '2100-12-31'), '2100-12-01', '2100-12-31');
  });

  it('returns invalid-input for dates outside the range, malformed dates and a reversed period', () => {
    const cases: readonly (readonly [string, string])[] = [
      ['1899-12-31', '1900-01-05'],
      ['2100-12-25', '2101-01-01'],
      ['2027-02-30', '2027-03-01'],
      ['2027-03-01', '2027-3-31'],
      ['not-a-date', '2027-03-01'],
      ['2027-03-31', '2027-03-01'],
    ];
    for (const [from, to] of cases) {
      const result = findAlmanacDays(from, to);
      expect(result.ok, `${from}..${to}`).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('invalid-input');
    }
  });

  it('returns the same result for the same input (9.5)', () => {
    expect(findAlmanacDays('2027-12-15', '2028-01-15')).toEqual(findAlmanacDays('2027-12-15', '2028-01-15'));
  });
});

describe('lunar 2033 problem (2.3, 1.5)', () => {
  it('takes the lunar dates of the period from the table and the rokuyo from those dates', () => {
    const days = daysOf('2033-08-20', '2034-03-25');
    for (const day of days) {
      const inPeriod = day.date >= LUNAR_2033_PERIOD.from && day.date <= LUNAR_2033_PERIOD.to;
      expect(day.lunar.ambiguous, day.date).toBe(inPeriod);
      expect(day.rokuyo, day.date).toBe(rokuyoOf(day.lunar));
    }
    for (const month of LUNAR_2033_MONTHS) {
      const day = days.find((candidate) => candidate.date === month.start);
      expect(day?.lunar, month.start).toMatchObject({ month: month.month, leap: month.leap, day: 1 });
    }
    // 閏 11 月 1 日（2033-12-22）は 11 月と同じ規則で大安、2034-01-20（12 月 1 日）は赤口
    expect(days.find((day) => day.date === '2033-12-22')).toMatchObject({ lunar: { month: 11, leap: true, day: 1, ambiguous: true }, rokuyo: 'taian' });
    expect(days.find((day) => day.date === '2034-01-20')).toMatchObject({ lunar: { month: 12, leap: false, day: 1 }, rokuyo: 'shakko' });
  });
});

describe('equinox holidays (6.4)', () => {
  it('puts shunbun-no-hi and shubun-no-hi on the days of the sekki shunbun and shubun', () => {
    for (const year of [1949, 1980, 2000, 2012, 2027, 2033, 2060, 2099, 2100]) {
      const days = yearOf(year);
      const shunbun = days.filter((day) => day.sekki === 'shunbun').map((day) => day.date);
      const shubun = days.filter((day) => day.sekki === 'shubun').map((day) => day.date);
      expect(shunbun, String(year)).toHaveLength(1);
      expect(shubun, String(year)).toHaveLength(1);
      expect(days.filter((day) => day.holiday === 'shunbun-no-hi').map((day) => day.date)).toEqual(shunbun);
      expect(days.filter((day) => day.holiday === 'shubun-no-hi').map((day) => day.date)).toEqual(shubun);
    }
  });
});
