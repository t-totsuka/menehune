// 祝日（design.md「HolidayRules」）の単体テスト (6.1, 6.2, 6.4)。
// - 1955 年以降の期待値は内閣府の「国民の祝日」の表（fixtures/cao-holidays.json）から選んだ年で確かめる。
//   規則の期間の境目の前後の年を選ぶ（すべての年の照合は naoj の照合のテストで行う）
// - 1948〜1954 年は機械で読める資料がないので、祝日法（昭和23年法律第178号、1948-07-20 施行）の制定時の
//   第 2 条の 9 つの祝日と、振替休日（1973-04-12 施行の改正）がまだないことを根拠にする
// - 春分の日と秋分の日の日付は、引数として渡す値を solar-terms.ts の findTermTimes（0° と 180°）で求める
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { eventDateOf, weekdayOf } from './calendar-date';
import { HOLIDAY_IDS, type HolidayId } from './contract';
import { holidaysOfYear } from './holidays';
import { findTermTimes } from './solar-terms';

interface CaoFixture {
  readonly holidays: readonly { readonly date: string; readonly name: string }[];
}

const cao = JSON.parse(readFileSync(new URL('../fixtures/cao-holidays.json', import.meta.url), 'utf8')) as CaoFixture;

function dictionary(language: 'ja' | 'en'): Record<string, string> {
  return JSON.parse(readFileSync(new URL(`../../i18n/messages/${language}.json`, import.meta.url), 'utf8')) as Record<string, string>;
}

/** 内閣府の表の名称に対応する ID（「休日」などは複数の ID のどれか） */
const CAO_NAME_IDS: Readonly<Record<string, readonly HolidayId[]>> = {
  元日: ['ganjitsu'],
  成人の日: ['seijin-no-hi'],
  建国記念の日: ['kenkoku-kinen-no-hi'],
  天皇誕生日: ['tenno-tanjobi'],
  春分の日: ['shunbun-no-hi'],
  昭和の日: ['showa-no-hi'],
  憲法記念日: ['kenpo-kinenbi'],
  みどりの日: ['midori-no-hi'],
  こどもの日: ['kodomo-no-hi'],
  海の日: ['umi-no-hi'],
  山の日: ['yama-no-hi'],
  敬老の日: ['keiro-no-hi'],
  秋分の日: ['shubun-no-hi'],
  スポーツの日: ['sports-no-hi'],
  文化の日: ['bunka-no-hi'],
  勤労感謝の日: ['kinro-kansha-no-hi'],
  体育の日: ['taiiku-no-hi'],
  // 2019 年の 10 月の第 2 月曜（スポーツの日への改称の施行前）
  '体育の日（スポーツの日）': ['taiiku-no-hi'],
  休日: ['furikae-kyujitsu', 'kokumin-no-kyujitsu'],
  '休日（祝日扱い）': ['sokui-no-hi', 'sokuirei-seiden-no-gi'],
  結婚の儀: ['kekkon-no-gi-1959', 'kekkon-no-gi-1993'],
  大喪の礼: ['taiso-no-rei'],
  即位礼正殿の儀: ['sokuirei-seiden-no-gi'],
};

/** その年の春分の日と秋分の日（太陽の視黄経 0° と 180° の瞬間を含む日本時間の日） */
function equinoxesOf(year: number): { spring: string; autumn: string } {
  const result = findTermTimes(
    { start: new Date(`${String(year)}-01-01T00:00:00+09:00`), end: new Date(`${String(year + 1)}-01-01T00:00:00+09:00`) },
    [0, 180],
  );
  if (!result.ok) throw new Error(`findTermTimes failed: ${result.error.detail}`);
  const spring = result.value[0]?.[0];
  const autumn = result.value[180]?.[0];
  if (spring === undefined || autumn === undefined) throw new Error(`no equinox in ${String(year)}`);
  return { spring: eventDateOf(spring), autumn: eventDateOf(autumn) };
}

function holidaysOf(year: number): ReadonlyMap<string, HolidayId> {
  return holidaysOfYear(year, equinoxesOf(year));
}

describe('holidaysOfYear', () => {
  describe('the holiday ids and the dictionaries (6.1)', () => {
    it.each(['ja', 'en'] as const)('every HOLIDAY_IDS has holiday.<id> in %s.json, and every holiday.* key is a HOLIDAY_IDS', (language) => {
      const messages = dictionary(language);
      expect(HOLIDAY_IDS).toHaveLength(24);
      for (const id of HOLIDAY_IDS) {
        expect(messages[`holiday.${id}`], `holiday.${id}`).toBeTypeOf('string');
      }
      // 「予定」の印の文言（holiday.provisional）は祝日の ID ではない
      const keyIds = Object.keys(messages)
        .filter((key) => key.startsWith('holiday.'))
        .map((key) => key.slice('holiday.'.length))
        .filter((id) => id !== 'provisional');
      expect([...keyIds].sort()).toEqual([...HOLIDAY_IDS].sort());
    });
  });

  describe('the holiday law start (6.2)', () => {
    it('gives no holidays before 1948', () => {
      expect(holidaysOfYear(1947, { spring: '1947-03-21', autumn: '1947-09-24' }).size).toBe(0);
      expect(holidaysOfYear(1900, { spring: '1900-03-21', autumn: '1900-09-23' }).size).toBe(0);
    });

    it('gives only the autumn equinox day, bunka-no-hi and kinro-kansha-no-hi in 1948 (from 1948-07-20)', () => {
      // 祝日法の施行（1948-07-20）より後にある制定時の祝日は、秋分の日、文化の日、勤労感謝の日だけ
      const equinoxes = equinoxesOf(1948);
      expect(equinoxes.autumn).toBe('1948-09-23');
      expect([...holidaysOfYear(1948, equinoxes)]).toEqual([
        ['1948-09-23', 'shubun-no-hi'],
        ['1948-11-03', 'bunka-no-hi'],
        ['1948-11-23', 'kinro-kansha-no-hi'],
      ]);
    });
  });

  describe('the law as enacted (1949-1954)', () => {
    it('gives the 9 holidays of article 2 and no substitute holiday in 1950', () => {
      // 制定時の第 2 条：元日 1/1、成人の日 1/15、春分の日、天皇誕生日 4/29、憲法記念日 5/3、こどもの日 5/5、
      // 秋分の日、文化の日 11/3、勤労感謝の日 11/23。1950-01-15 は日曜だが、振替休日は 1973 年の改正から
      expect(weekdayOf('1950-01-15')).toBe(0);
      const equinoxes = equinoxesOf(1950);
      expect([...holidaysOfYear(1950, equinoxes)]).toEqual([
        ['1950-01-01', 'ganjitsu'],
        ['1950-01-15', 'seijin-no-hi'],
        [equinoxes.spring, 'shunbun-no-hi'],
        ['1950-04-29', 'tenno-tanjobi'],
        ['1950-05-03', 'kenpo-kinenbi'],
        ['1950-05-05', 'kodomo-no-hi'],
        [equinoxes.autumn, 'shubun-no-hi'],
        ['1950-11-03', 'bunka-no-hi'],
        ['1950-11-23', 'kinro-kansha-no-hi'],
      ]);
    });
  });

  describe('whole years against the Cabinet Office table (6.1, 6.4)', () => {
    // 規則の期間の境目の前後の年、振替休日と国民の休日の規則の変わり目、五輪の年、一度きりの祝日の年
    const years = [
      1955, 1959, 1965, 1966, 1967, 1973, 1985, 1986, 1987, 1988, 1989, 1990, 1993, 1995, 1996, 1999, 2000, 2002, 2003, 2006, 2007,
      2008, 2009, 2015, 2016, 2018, 2019, 2020, 2021, 2022, 2026, 2027,
    ];

    it.each(years)('matches the dates and names of %i', (year) => {
      const expected = cao.holidays.filter((holiday) => holiday.date.startsWith(`${String(year)}-`));
      expect(expected.length).toBeGreaterThan(0);
      const actual = holidaysOf(year);
      expect([...actual.keys()]).toEqual(expected.map((holiday) => holiday.date));
      for (const holiday of expected) {
        expect(CAO_NAME_IDS[holiday.name], `${holiday.date} ${holiday.name}`).toContain(actual.get(holiday.date));
      }
    });
  });

  describe('the boundaries of the rule periods (6.1)', () => {
    it('moves seijin-no-hi from 1/15 to the 2nd Monday of January in 2000', () => {
      expect(holidaysOf(1999).get('1999-01-15')).toBe('seijin-no-hi');
      expect(holidaysOf(2000).get('2000-01-10')).toBe('seijin-no-hi');
      expect(holidaysOf(2000).has('2000-01-15')).toBe(false);
    });

    it('starts kenkoku-kinen-no-hi in 1967', () => {
      expect(holidaysOf(1966).has('1966-02-11')).toBe(false);
      expect(holidaysOf(1967).get('1967-02-11')).toBe('kenkoku-kinen-no-hi');
    });

    it('moves tenno-tanjobi 4/29 → 12/23 → (none in 2019) → 2/23', () => {
      expect(holidaysOf(1988).get('1988-04-29')).toBe('tenno-tanjobi');
      expect(holidaysOf(1989).get('1989-12-23')).toBe('tenno-tanjobi');
      expect(holidaysOf(2018).get('2018-12-23')).toBe('tenno-tanjobi');
      expect([...holidaysOf(2019).values()]).not.toContain('tenno-tanjobi');
      expect(holidaysOf(2020).get('2020-02-23')).toBe('tenno-tanjobi');
    });

    it('gives 4/29 to midori-no-hi from 1989 and to showa-no-hi from 2007, and 5/4 to midori-no-hi from 2007', () => {
      expect(holidaysOf(1989).get('1989-04-29')).toBe('midori-no-hi');
      expect(holidaysOf(2006).get('2006-04-29')).toBe('midori-no-hi');
      expect(holidaysOf(2007).get('2007-04-29')).toBe('showa-no-hi');
      expect(holidaysOf(2007).get('2007-05-04')).toBe('midori-no-hi');
    });

    it('starts umi-no-hi on 7/20 in 1996 and moves it to the 3rd Monday of July in 2003', () => {
      expect([...holidaysOf(1995).values()]).not.toContain('umi-no-hi');
      expect(holidaysOf(1996).get('1996-07-20')).toBe('umi-no-hi');
      expect(holidaysOf(2002).get('2002-07-20')).toBe('umi-no-hi');
      expect(holidaysOf(2003).get('2003-07-21')).toBe('umi-no-hi');
      expect(holidaysOf(2003).has('2003-07-20')).toBe(false);
    });

    it('starts yama-no-hi in 2016', () => {
      expect([...holidaysOf(2015).values()]).not.toContain('yama-no-hi');
      expect(holidaysOf(2016).get('2016-08-11')).toBe('yama-no-hi');
    });

    it('starts keiro-no-hi on 9/15 in 1966 and moves it to the 3rd Monday of September in 2003', () => {
      expect([...holidaysOf(1965).values()]).not.toContain('keiro-no-hi');
      expect(holidaysOf(1966).get('1966-09-15')).toBe('keiro-no-hi');
      expect(holidaysOf(2002).get('2002-09-15')).toBe('keiro-no-hi');
      expect(holidaysOf(2004).get('2004-09-20')).toBe('keiro-no-hi');
      expect(holidaysOf(2004).has('2004-09-15')).toBe(false);
    });

    it('gives taiiku-no-hi on 10/10 (1966-1999) and the 2nd Monday of October (2000-2019), then sports-no-hi', () => {
      expect([...holidaysOf(1965).values()]).not.toContain('taiiku-no-hi');
      expect(holidaysOf(1966).get('1966-10-10')).toBe('taiiku-no-hi');
      expect(holidaysOf(1999).get('1999-10-10')).toBe('taiiku-no-hi');
      expect(holidaysOf(2000).get('2000-10-09')).toBe('taiiku-no-hi');
      expect(holidaysOf(2019).get('2019-10-14')).toBe('taiiku-no-hi');
      expect([...holidaysOf(2020).values()]).not.toContain('taiiku-no-hi');
      expect(holidaysOf(2022).get('2022-10-10')).toBe('sports-no-hi');
    });
  });

  describe('the equinox days come from the arguments (6.4)', () => {
    it('uses the given dates as shunbun-no-hi and shubun-no-hi', () => {
      const map = holidaysOfYear(2030, { spring: '2030-03-20', autumn: '2030-09-23' });
      expect(map.get('2030-03-20')).toBe('shunbun-no-hi');
      expect(map.get('2030-09-23')).toBe('shubun-no-hi');
      const moved = holidaysOfYear(2030, { spring: '2030-03-21', autumn: '2030-09-22' });
      expect(moved.get('2030-03-21')).toBe('shunbun-no-hi');
      expect(moved.has('2030-03-20')).toBe(false);
      expect(moved.get('2030-09-22')).toBe('shubun-no-hi');
      // 2030-09-22 は日曜なので、9/23 は秋分の日でなく振替休日になる
      expect(moved.get('2030-09-23')).toBe('furikae-kyujitsu');
    });
  });

  describe('substitute holidays (furikae-kyujitsu)', () => {
    it('starts on 1973-04-12', () => {
      // 1973-02-11（建国記念の日）は日曜だが改正の施行前。1973-04-29（天皇誕生日）の日曜から翌日が休日
      expect(weekdayOf('1973-02-11')).toBe(0);
      expect(holidaysOf(1973).has('1973-02-12')).toBe(false);
      expect(weekdayOf('1973-04-29')).toBe(0);
      expect(holidaysOf(1973).get('1973-04-30')).toBe('furikae-kyujitsu');
    });

    it('is the next day of a Sunday holiday until 2006', () => {
      expect(holidaysOf(2006).get('2006-01-02')).toBe('furikae-kyujitsu');
      expect(holidaysOf(1999).get('1999-10-11')).toBe('furikae-kyujitsu');
      expect(holidaysOf(1987).get('1987-05-04')).toBe('furikae-kyujitsu');
    });

    it('is the first non-holiday after a Sunday holiday from 2007', () => {
      // 2008-05-04（みどりの日）は日曜で、翌日の 5/5 は祝日なので 5/6 が振替休日
      expect(weekdayOf('2008-05-04')).toBe(0);
      expect(holidaysOf(2008).get('2008-05-05')).toBe('kodomo-no-hi');
      expect(holidaysOf(2008).get('2008-05-06')).toBe('furikae-kyujitsu');
      expect(holidaysOf(2007).get('2007-04-30')).toBe('furikae-kyujitsu');
      expect(holidaysOf(2007).get('2007-12-24')).toBe('furikae-kyujitsu');
    });
  });

  describe('national holidays (kokumin-no-kyujitsu)', () => {
    it('starts on 1985-12-27', () => {
      // 1985-05-04（土）は前後が祝日だが改正の施行前
      expect(holidaysOf(1985).has('1985-05-04')).toBe(false);
      expect(holidaysOf(1988).get('1988-05-04')).toBe('kokumin-no-kyujitsu');
    });

    it('excludes Sundays and (until 2006) substitute holidays', () => {
      expect(weekdayOf('1986-05-04')).toBe(0);
      expect(holidaysOf(1986).has('1986-05-04')).toBe(false);
      // 1987-05-04 は前後が祝日だが、5/3 の日曜の振替休日
      expect(holidaysOf(1987).get('1987-05-04')).toBe('furikae-kyujitsu');
    });

    it('excludes Sundays only until 2006 (from 2007 the law limits it only to days that are not national holidays)', () => {
      // 秋分の日を敬老の日（第 3 月曜）の前の土曜に置き、間の日曜を前後が祝日の日にする
      expect(weekdayOf('2006-09-17')).toBe(0);
      expect(holidaysOfYear(2006, { spring: '2006-03-21', autumn: '2006-09-16' }).has('2006-09-17')).toBe(false);
      expect(weekdayOf('2026-09-20')).toBe(0);
      expect(holidaysOfYear(2026, { spring: '2026-03-20', autumn: '2026-09-19' }).get('2026-09-20')).toBe('kokumin-no-kyujitsu');
    });

    it('happens between keiro-no-hi and shubun-no-hi from 2009, and around 2019-05-01', () => {
      expect(holidaysOf(2009).get('2009-09-22')).toBe('kokumin-no-kyujitsu');
      expect(holidaysOf(2026).get('2026-09-22')).toBe('kokumin-no-kyujitsu');
      expect(holidaysOf(2019).get('2019-04-30')).toBe('kokumin-no-kyujitsu');
      expect(holidaysOf(2019).get('2019-05-02')).toBe('kokumin-no-kyujitsu');
    });
  });

  describe('the Olympic years', () => {
    it('moves umi-no-hi, sports-no-hi and yama-no-hi in 2020', () => {
      const map = holidaysOf(2020);
      expect(map.get('2020-07-23')).toBe('umi-no-hi');
      expect(map.get('2020-07-24')).toBe('sports-no-hi');
      expect(map.get('2020-08-10')).toBe('yama-no-hi');
      // 本来の日（7 月の第 3 月曜、8/11、10 月の第 2 月曜）は祝日でない
      expect(map.has('2020-07-20')).toBe(false);
      expect(map.has('2020-08-11')).toBe(false);
      expect(map.has('2020-10-12')).toBe(false);
    });

    it('moves umi-no-hi, sports-no-hi and yama-no-hi in 2021, with a substitute holiday for 8/8', () => {
      const map = holidaysOf(2021);
      expect(map.get('2021-07-22')).toBe('umi-no-hi');
      expect(map.get('2021-07-23')).toBe('sports-no-hi');
      expect(map.get('2021-08-08')).toBe('yama-no-hi');
      expect(weekdayOf('2021-08-08')).toBe(0);
      expect(map.get('2021-08-09')).toBe('furikae-kyujitsu');
      expect(map.has('2021-07-19')).toBe(false);
      expect(map.has('2021-08-11')).toBe(false);
      expect(map.has('2021-10-11')).toBe(false);
    });

    it('keeps the usual days in 2022', () => {
      const map = holidaysOf(2022);
      expect(map.get('2022-07-18')).toBe('umi-no-hi');
      expect(map.get('2022-08-11')).toBe('yama-no-hi');
      expect(map.get('2022-10-10')).toBe('sports-no-hi');
    });
  });

  describe('one-time holidays', () => {
    it.each([
      ['1959-04-10', 'kekkon-no-gi-1959'],
      ['1989-02-24', 'taiso-no-rei'],
      ['1990-11-12', 'sokuirei-seiden-no-gi'],
      ['1993-06-09', 'kekkon-no-gi-1993'],
      ['2019-05-01', 'sokui-no-hi'],
      ['2019-10-22', 'sokuirei-seiden-no-gi'],
    ] as const)('gives %s as %s', (date, id) => {
      expect(holidaysOf(Number(date.slice(0, 4))).get(date)).toBe(id);
    });
  });

  it('returns the dates of the year in ascending order', () => {
    for (const year of [1948, 1973, 2007, 2019, 2021, 2100]) {
      const dates = [...holidaysOf(year).keys()];
      expect(dates).toEqual([...dates].sort());
      for (const date of dates) expect(date.startsWith(`${String(year)}-`)).toBe(true);
    }
  });
});
