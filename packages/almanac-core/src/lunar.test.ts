// 旧暦（design.md「LunarCalc」）の単体テスト (1.1, 1.2, 1.3, 1.4, 1.5, 1.6)。
// - 朔が日本時間の 0 時の前後にある月の 1 日：暦要項の朔の日時（fixtures/yoko/{year}.json）で 0 時の前後数分にある例を選び、
//   030 の朔の計算から求めた月の 1 日がその日付になることを確かめる
// - 閏月の位置：2023 年の閏 2 月と 2025 年の閏 6 月。暦要項の朔と二十四節気（fixture）を入力にした場合と、実際の計算の両方
// - 2033 年問題の期間：月の並びを fixtures/lunar-2033.json（暦Wiki の案 1）と比べ、期間の日だけ ambiguous になる
// - 1900〜2100 年のすべての年で、規則が矛盾しない（not-computable にならない）
import { readFileSync } from 'node:fs';
import { findNewMoons, type UtcWindow } from '@menehune/astro-core';
import { describe, expect, it } from 'vitest';
import { addDays, datesOfYear, eventDateOf } from './calendar-date';
import { LUNAR_2033_PERIOD, type SekkiId } from './contract';
import { buildLunarMonths, CHUKI_LONGITUDES, chukiDatesOf, lunarDateOf, LUNAR_2033_MONTHS, type LunarMonth } from './lunar';
import { findTermTimes } from './solar-terms';

interface YokoFixture {
  readonly sekki: readonly { readonly id: SekkiId; readonly longitude: number; readonly jst: string }[];
  readonly newMoons: readonly { readonly jst: string }[];
}

function yoko(year: number): YokoFixture {
  return JSON.parse(readFileSync(new URL(`../fixtures/yoko/${String(year)}.json`, import.meta.url), 'utf8')) as YokoFixture;
}

/** 暦要項の日本時間の YYYY-MM-DDTHH:mm を UTC の ISO にする */
function utcOf(jst: string): string {
  return new Date(`${jst}:00+09:00`).toISOString();
}

interface Lunar2033Fixture {
  readonly months: readonly { readonly newMoon: string; readonly month: number; readonly leap: boolean }[];
}

const LUNAR_2033_FIXTURE = JSON.parse(readFileSync(new URL('../fixtures/lunar-2033.json', import.meta.url), 'utf8')) as Lunar2033Fixture;

/** 窓（日本時間の 0 時の区切り）の朔と中気を 030 で求め、旧暦の月を組む */
function computeMonths(fromDate: string, toDate: string): ReturnType<typeof buildLunarMonths> {
  const window: UtcWindow = { start: new Date(`${fromDate}T00:00:00+09:00`), end: new Date(`${toDate}T00:00:00+09:00`) };
  const newMoons = findNewMoons(window);
  if (!newMoons.ok) throw new Error(`findNewMoons failed: ${newMoons.error.detail}`);
  const terms = findTermTimes(window, CHUKI_LONGITUDES);
  if (!terms.ok) throw new Error(`findTermTimes failed: ${terms.error.detail}`);
  return buildLunarMonths(newMoons.value.map(eventDateOf), chukiDatesOf(terms.value));
}

function monthsOf(fromDate: string, toDate: string): readonly LunarMonth[] {
  const result = computeMonths(fromDate, toDate);
  if (!result.ok) throw new Error(`buildLunarMonths failed: ${result.error.detail}`);
  return result.value;
}

/** 暦要項の朔と二十四節気（fixture）だけから旧暦の月を組む */
function yokoMonths(years: readonly number[]): ReturnType<typeof buildLunarMonths> {
  const fixtures = years.map(yoko);
  const newMoons = fixtures.flatMap((fixture) => fixture.newMoons.map((moon) => moon.jst.slice(0, 10)));
  const terms: Record<number, string[]> = {};
  for (const sekki of fixtures.flatMap((fixture) => fixture.sekki)) {
    (terms[sekki.longitude] ??= []).push(utcOf(sekki.jst));
  }
  return buildLunarMonths(newMoons, chukiDatesOf(terms));
}

describe('CHUKI_LONGITUDES and chukiDatesOf (1.2)', () => {
  it('lists the 12 chuki from usui (330) to daikan (300)', () => {
    expect(CHUKI_LONGITUDES).toEqual([330, 0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300]);
  });

  it('numbers usui as month 1, shunbun 2, geshi 5, shubun 8, toji 11 and daikan 12, on the JST date of the instant', () => {
    const chuki = chukiDatesOf({
      330: ['2025-02-18T14:59:29.999Z'],
      0: ['2025-03-20T09:01:00.000Z'],
      90: ['2025-06-21T02:42:00.000Z'],
      180: ['2025-09-22T18:19:00.000Z'],
      270: ['2025-12-21T15:03:00.000Z'],
      300: ['2026-01-20T05:45:00.000Z'],
    });
    expect(chuki).toEqual([
      { date: '2025-02-18', month: 1 },
      { date: '2025-03-20', month: 2 },
      { date: '2025-06-21', month: 5 },
      { date: '2025-09-23', month: 8 },
      { date: '2025-12-22', month: 11 },
      { date: '2026-01-20', month: 12 },
    ]);
  });
});

describe('buildLunarMonths with given dates', () => {
  // 2025 年の朔と中気（暦要項の日付）。夏至の月（5 月）から秋分の月（8 月）までの間に閏 6 月が入る
  const NEW_MOONS_2025 = ['2025-04-28', '2025-05-27', '2025-06-25', '2025-07-25', '2025-08-23', '2025-09-22', '2025-10-21', '2025-11-20'];
  const CHUKI_2025 = [
    { date: '2025-05-21', month: 4 },
    { date: '2025-06-21', month: 5 },
    { date: '2025-07-22', month: 6 },
    { date: '2025-08-23', month: 7 },
    { date: '2025-09-23', month: 8 },
    { date: '2025-10-23', month: 9 },
  ];
  const MONTHS_2025: readonly LunarMonth[] = [
    { start: '2025-05-27', month: 5, leap: false },
    { start: '2025-06-25', month: 6, leap: false },
    { start: '2025-07-25', month: 6, leap: true },
    { start: '2025-08-23', month: 7, leap: false },
    { start: '2025-09-22', month: 8, leap: false },
  ];

  it('numbers a month by its chuki and makes a month without chuki the leap month of the previous number (1.1, 1.2, 1.3)', () => {
    // 夏至の月より前（4 月）と秋分の月より後（9 月）は、前後の二分二至の月がそろわないので含めない
    expect(buildLunarMonths(NEW_MOONS_2025, CHUKI_2025)).toEqual({ ok: true, value: MONTHS_2025 });
  });

  it('accepts new moon dates in any order and with duplicates', () => {
    const shuffled = [...NEW_MOONS_2025].reverse().concat(NEW_MOONS_2025.slice(0, 3));
    expect(buildLunarMonths(shuffled, CHUKI_2025)).toEqual({ ok: true, value: MONTHS_2025 });
  });

  it('gives priority to the equinox and solstice months when a month has two chuki and another has none (1.4)', () => {
    // 秋分の月（8 月）と冬至の月（11 月）の間が 2 か月なら、中気のない月も閏月にせず 9 月、10 月とする
    const result = buildLunarMonths(
      ['2040-08-27', '2040-09-25', '2040-10-24', '2040-11-23', '2040-12-23'],
      [
        { date: '2040-09-22', month: 8 },
        { date: '2040-10-24', month: 9 },
        { date: '2040-11-22', month: 10 },
        { date: '2040-12-21', month: 11 },
      ],
    );
    expect(result).toEqual({
      ok: true,
      value: [
        { start: '2040-08-27', month: 8, leap: false },
        { start: '2040-09-25', month: 9, leap: false },
        { start: '2040-10-24', month: 10, leap: false },
        { start: '2040-11-23', month: 11, leap: false },
      ],
    });
  });

  it('returns not-computable instead of throwing when the equinox and solstice months are too close (1.4)', () => {
    // 秋分の月（8 月）と冬至の月（11 月）の間に 1 か月しかない（2033 年問題の型を期間の外に置いたもの）
    const result = buildLunarMonths(
      ['2040-08-27', '2040-09-25', '2040-10-24', '2040-11-23'],
      [
        { date: '2040-09-22', month: 8 },
        { date: '2040-10-24', month: 9 },
        { date: '2040-11-22', month: 11 },
      ],
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('not-computable');
  });

  it('returns not-computable when the leap month is not unique', () => {
    // 冬至の月（11 月）と春分の月（2 月）の間に 3 か月あり、中気のない月が 2 つある（どちらを閏月にしても規則に反しない）
    const result = buildLunarMonths(
      ['2040-11-23', '2040-12-23', '2041-01-21', '2041-02-20', '2041-03-21', '2041-04-19'],
      [
        { date: '2040-12-21', month: 11 },
        { date: '2041-01-21', month: 12 },
        { date: '2041-02-19', month: 1 },
        { date: '2041-03-21', month: 2 },
      ],
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('not-computable');
  });

  it('returns not-computable when too many months lie between the equinox and solstice months', () => {
    const result = buildLunarMonths(
      ['2040-06-01', '2040-07-01', '2040-07-30', '2040-08-29', '2040-09-27', '2040-10-27', '2040-11-25'],
      [
        { date: '2040-06-21', month: 5 },
        { date: '2040-10-30', month: 8 },
      ],
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('not-computable');
  });

  it('returns not-computable when a computed new moon in the 2033 period is not in the table', () => {
    const result = buildLunarMonths(
      ['2033-05-28', '2033-06-27', '2033-07-26', '2033-08-26', '2033-09-23'],
      [
        { date: '2033-06-21', month: 5 },
        { date: '2033-08-23', month: 7 },
      ],
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('not-computable');
  });
});

describe('lunarDateOf (1.1, 1.6)', () => {
  const months: readonly LunarMonth[] = [
    { start: '2025-06-25', month: 6, leap: false },
    { start: '2025-07-25', month: 6, leap: true },
    { start: '2025-08-23', month: 7, leap: false },
  ];

  it('counts the day from 1 on the new moon date up to the day before the next new moon', () => {
    expect(lunarDateOf('2025-06-25', months)).toEqual({ month: 6, leap: false, day: 1, ambiguous: false });
    expect(lunarDateOf('2025-07-24', months)).toEqual({ month: 6, leap: false, day: 30, ambiguous: false });
    expect(lunarDateOf('2025-07-25', months)).toEqual({ month: 6, leap: true, day: 1, ambiguous: false });
    expect(lunarDateOf('2025-08-22', months)).toEqual({ month: 6, leap: true, day: 29, ambiguous: false });
    expect(lunarDateOf('2025-08-23', months)).toEqual({ month: 7, leap: false, day: 1, ambiguous: false });
  });

  it('returns NaN fields instead of throwing for a date before the first month or more than 30 days after the last start', () => {
    const before = lunarDateOf('2025-06-24', months);
    expect(before.month).toBeNaN();
    expect(before.day).toBeNaN();
    expect(lunarDateOf('2025-09-22', months).day).toBeNaN();
  });
});

describe('leap months from the yoko new moons and sekki (1.2, 1.3)', () => {
  it('puts leap month 2 of 2023 from 2023-03-22 to 2023-04-19', () => {
    const result = yokoMonths([2022, 2023]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.filter((month) => month.start >= '2023-01-22' && month.start < '2023-05-20')).toEqual([
      { start: '2023-01-22', month: 1, leap: false },
      { start: '2023-02-20', month: 2, leap: false },
      { start: '2023-03-22', month: 2, leap: true },
      { start: '2023-04-20', month: 3, leap: false },
    ]);
  });

  it('puts leap month 6 of 2025 from 2025-07-25 to 2025-08-22', () => {
    const result = yokoMonths([2025]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.filter((month) => month.start >= '2025-05-27' && month.start <= '2025-08-23')).toEqual([
      { start: '2025-05-27', month: 5, leap: false },
      { start: '2025-06-25', month: 6, leap: false },
      { start: '2025-07-25', month: 6, leap: true },
      { start: '2025-08-23', month: 7, leap: false },
    ]);
  });
});

describe('leap months from the computed new moons and chuki (1.1, 1.2, 1.3, 1.6)', () => {
  it('gives leap month 2 of 2023', () => {
    const months = monthsOf('2022-11-01', '2024-05-01');
    expect(lunarDateOf('2023-03-21', months)).toEqual({ month: 2, leap: false, day: 30, ambiguous: false });
    expect(lunarDateOf('2023-03-22', months)).toEqual({ month: 2, leap: true, day: 1, ambiguous: false });
    expect(lunarDateOf('2023-04-19', months)).toEqual({ month: 2, leap: true, day: 29, ambiguous: false });
    expect(lunarDateOf('2023-04-20', months)).toEqual({ month: 3, leap: false, day: 1, ambiguous: false });
    expect(months.filter((month) => month.leap && month.start.startsWith('2023'))).toEqual([{ start: '2023-03-22', month: 2, leap: true }]);
  });

  it('gives leap month 6 of 2025', () => {
    const months = monthsOf('2024-11-01', '2026-05-01');
    expect(lunarDateOf('2025-07-24', months)).toEqual({ month: 6, leap: false, day: 30, ambiguous: false });
    expect(lunarDateOf('2025-07-25', months)).toEqual({ month: 6, leap: true, day: 1, ambiguous: false });
    expect(lunarDateOf('2025-08-22', months)).toEqual({ month: 6, leap: true, day: 29, ambiguous: false });
    expect(lunarDateOf('2025-08-23', months)).toEqual({ month: 7, leap: false, day: 1, ambiguous: false });
    expect(months.filter((month) => month.leap && month.start.startsWith('2025'))).toEqual([{ start: '2025-07-25', month: 6, leap: true }]);
  });

  it('starts each month of 2023 and 2025 on the yoko new moon date', () => {
    for (const year of [2023, 2025]) {
      const starts = monthsOf(`${String(year - 1)}-11-01`, `${String(year + 1)}-05-01`)
        .map((month) => month.start)
        .filter((start) => start.startsWith(String(year)));
      expect(starts).toEqual(yoko(year).newMoons.map((moon) => moon.jst.slice(0, 10)));
    }
  });
});

describe('the first day of a month whose new moon is near midnight in JST (1.1)', () => {
  // 暦要項の朔が日本時間の 0 時の前後数分にある例（0 時の後は当日、前は前の日が 1 日）
  it.each([
    ['2005-12-02T00:01', 2005],
    ['2012-06-20T00:02', 2012],
    ['2017-02-26T23:58', 2017],
    ['2015-08-14T23:53', 2015],
  ] as const)('makes the JST date of the new moon %s day 1', (jst, year) => {
    const date = jst.slice(0, 10);
    expect(yoko(year).newMoons.some((moon) => moon.jst === jst)).toBe(true);
    const months = monthsOf(`${String(year - 1)}-11-01`, `${String(year + 1)}-05-01`);
    expect(lunarDateOf(date, months).day).toBe(1);
    expect(lunarDateOf(addDays(date, -1), months).day).toBeGreaterThanOrEqual(29);
    expect(lunarDateOf(addDays(date, 1), months).day).toBe(2);
  });
});

describe('months with two chuki resolved by the equinox and solstice months (1.2, 1.3, 1.4)', () => {
  // 1900〜2100 年で 1 つの月に中気が 2 つ入るのは、2033 年問題のほかに次の 3 回（030 の計算で確かめた）。
  // 天保暦の規則では二分二至の月の間の月の数で番号が決まる（暦Wiki「旧暦2033年問題」の「天保暦ルールで解決」）
  it('makes no leap month in 1965 although the month from 1965-09-25 has no chuki', () => {
    // 秋分の月（8 月）と冬至の月（11 月）の間が 2 か月なので 9 月、10 月。10-24 の月は霜降と小雪の 2 つを含む
    const months = monthsOf('1964-11-01', '1966-05-01');
    expect(months.filter((month) => month.start >= '1965-08-27' && month.start <= '1965-11-23')).toEqual([
      { start: '1965-08-27', month: 8, leap: false },
      { start: '1965-09-25', month: 9, leap: false },
      { start: '1965-10-24', month: 10, leap: false },
      { start: '1965-11-23', month: 11, leap: false },
    ]);
    expect(months.some((month) => month.leap && month.start.startsWith('1965'))).toBe(false);
  });

  it('puts leap month 10 in 1984 and month 1 of 1985 from 1985-02-20', () => {
    // 1984-12-22 の月は冬至と大寒の 2 つを含み 11 月。冬至の月と春分の月の間が 2 か月なので、雨水を含む 01-21 の月が 12 月、
    // 中気のない 02-20 の月が 1 月（閏月にしない）
    const months = monthsOf('1983-11-01', '1985-05-01');
    expect(months.filter((month) => month.start >= '1984-11-23' && month.start <= '1985-03-21')).toEqual([
      { start: '1984-11-23', month: 10, leap: true },
      { start: '1984-12-22', month: 11, leap: false },
      { start: '1985-01-21', month: 12, leap: false },
      { start: '1985-02-20', month: 1, leap: false },
      { start: '1985-03-21', month: 2, leap: false },
    ]);
  });

  it('puts leap month 8 in 2052 and month 1 of 2053 from 2053-02-19', () => {
    const months = monthsOf('2051-11-01', '2053-05-01');
    expect(months.filter((month) => month.leap && month.start >= '2052-01-01')).toEqual([{ start: '2052-09-23', month: 8, leap: true }]);
    expect(months.filter((month) => month.start >= '2052-12-21' && month.start <= '2053-03-20')).toEqual([
      { start: '2052-12-21', month: 11, leap: false },
      { start: '2053-01-20', month: 12, leap: false },
      { start: '2053-02-19', month: 1, leap: false },
      { start: '2053-03-20', month: 2, leap: false },
    ]);
  });
});

describe('the 2033 problem (1.4, 1.5)', () => {
  const months = monthsOf('2033-05-01', '2034-08-01');

  it('keeps the plan 1 table equal to the transcribed fixture for the months from 2033-08-25 to 2034-03-20', () => {
    const fixture = LUNAR_2033_FIXTURE.months
      .filter((month) => month.newMoon >= LUNAR_2033_PERIOD.from)
      .map((month) => ({ start: month.newMoon, month: month.month, leap: month.leap }));
    expect(LUNAR_2033_MONTHS).toEqual(fixture);
    expect(LUNAR_2033_MONTHS[0]?.start).toBe(LUNAR_2033_PERIOD.from);
    expect(LUNAR_2033_MONTHS.at(-1)?.start).toBe(addDays(LUNAR_2033_PERIOD.to, 1));
  });

  it('builds the months of plan 1 with leap month 11, matching the fixture and the computed new moons', () => {
    const fixture = LUNAR_2033_FIXTURE.months.map((month) => ({ start: month.newMoon, month: month.month, leap: month.leap }));
    expect(months.filter((month) => month.start >= '2033-07-26' && month.start <= '2034-03-20')).toEqual(fixture);
    // 前後の月は規則から（research.md：2033-06-27 は 6 月、2034-04-19 は 3 月）
    expect(months.find((month) => month.start === '2033-06-27')).toEqual({ start: '2033-06-27', month: 6, leap: false });
    expect(months.find((month) => month.start === '2034-04-19')).toEqual({ start: '2034-04-19', month: 3, leap: false });
  });

  it('marks only the days from 2033-08-25 to 2034-03-19 as ambiguous', () => {
    expect(lunarDateOf('2033-08-24', months)).toEqual({ month: 7, leap: false, day: 30, ambiguous: false });
    expect(lunarDateOf('2033-08-25', months)).toEqual({ month: 8, leap: false, day: 1, ambiguous: true });
    expect(lunarDateOf('2033-12-22', months)).toEqual({ month: 11, leap: true, day: 1, ambiguous: true });
    expect(lunarDateOf('2034-01-01', months)).toEqual({ month: 11, leap: true, day: 11, ambiguous: true });
    expect(lunarDateOf('2034-03-19', months)).toEqual({ month: 1, leap: false, day: 29, ambiguous: true });
    expect(lunarDateOf('2034-03-20', months)).toEqual({ month: 2, leap: false, day: 1, ambiguous: false });
  });
});

describe('no contradiction from 1900 to 2100 (1.1, 1.2, 1.3, 1.4, 1.6)', () => {
  it('builds months for every year window and gives every day a lunar date', () => {
    // 201 年分の朔と中気を一度に求め、年ごとの窓（前の年の 11 月 1 日から次の年の 5 月 1 日まで）に切り分ける。
    // 旧暦の月の番号は前後の二分二至の月で決まるので、年末の月には次の年の春分の月の終わりまでが要る
    const window: UtcWindow = { start: new Date('1899-11-01T00:00:00+09:00'), end: new Date('2101-05-01T00:00:00+09:00') };
    const newMoons = findNewMoons(window);
    const terms = findTermTimes(window, CHUKI_LONGITUDES);
    if (!newMoons.ok || !terms.ok) throw new Error('astro-core failed');
    const newMoonDates = newMoons.value.map(eventDateOf);
    const chuki = chukiDatesOf(terms.value);

    const whole = buildLunarMonths(newMoonDates, chuki);
    expect(whole.ok ? 'ok' : whole.error.detail).toBe('ok');

    const failures: string[] = [];
    for (let year = 1900; year <= 2100; year += 1) {
      const from = `${String(year - 1)}-11-01`;
      const to = `${String(year + 1)}-05-01`;
      const result = buildLunarMonths(
        newMoonDates.filter((date) => date >= from && date < to),
        chuki.filter((entry) => entry.date >= from && entry.date < to),
      );
      if (!result.ok) {
        failures.push(`${String(year)}: ${result.error.detail}`);
        continue;
      }
      let leapMonths = 0;
      for (const date of datesOfYear(year)) {
        const lunar = lunarDateOf(date, result.value);
        const valid = Number.isInteger(lunar.month) && lunar.month >= 1 && lunar.month <= 12 && lunar.day >= 1 && lunar.day <= 30;
        if (!valid) failures.push(`${date}: ${JSON.stringify(lunar)}`);
        if (lunar.leap && lunar.day === 1) leapMonths += 1;
        const inPeriod = date >= LUNAR_2033_PERIOD.from && date <= LUNAR_2033_PERIOD.to;
        if (lunar.ambiguous !== inPeriod) failures.push(`${date}: ambiguous ${String(lunar.ambiguous)}`);
      }
      if (leapMonths > 1) failures.push(`${String(year)}: ${String(leapMonths)} leap months`);
    }
    expect(failures).toEqual([]);
  }, 60_000);
});
