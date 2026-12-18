// 国立天文台の暦要項と内閣府の「国民の祝日」の解析（design.md「AlmanacVerification」、要件 11.1〜11.5、11.7）の
// 単体テストと、取り込んだ fixture がそろっていることのテスト。
// 保存したページの断片（fixtures/yoko/snippets/、元の文字コード Shift_JIS のまま）と fixture だけを読み、
// ネットワークに出ない。
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALMANAC_VERIFIED_YEAR_RANGE, LUNAR_2033_PERIOD, SEKKI_IDS } from '../src/contract.ts';
import {
  decodeShiftJis,
  parseCaoHolidaysCsv,
  parseYokoHolidays,
  parseYokoNewMoons,
  parseYokoSekkiZassetsu,
  validateCaoFixture,
  validateYokoFixtureYear,
  YOKO_ZASSETSU_IDS,
  type CaoFixture,
  type YokoFixtureYear,
} from './yoko-parse.ts';

const FIXTURES = new URL('../fixtures/', import.meta.url);
const SNIPPETS = new URL('yoko/snippets/', FIXTURES);

function snippet(name: string): string {
  return decodeShiftJis(readFileSync(new URL(name, SNIPPETS)));
}

function readJson<T>(url: URL): T {
  return JSON.parse(readFileSync(url, 'utf8')) as T;
}

const VERIFIED_YEARS = Array.from(
  { length: ALMANAC_VERIFIED_YEAR_RANGE.to - ALMANAC_VERIFIED_YEAR_RANGE.from + 1 },
  (_, i) => ALMANAC_VERIFIED_YEAR_RANGE.from + i,
);

describe('decodeShiftJis', () => {
  it('reads Shift_JIS pages and the CSV without a charset declaration', () => {
    expect(snippet('holidays-2004.html')).toContain('国民の祝日');
    expect(snippet('cao-syukujitsu.csv')).toContain('国民の祝日・休日月日');
  });

  it('fails on bytes that are not Shift_JIS instead of guessing', () => {
    expect(() => decodeShiftJis(new Uint8Array([0x82, 0xff]))).toThrow();
  });
});

describe('parseYokoHolidays (11.4)', () => {
  it('reads the named holidays of the table and the dates of the note', () => {
    const parsed = parseYokoHolidays(snippet('holidays-2004.html'), 2004);
    expect(parsed.holidays).toHaveLength(14);
    expect(parsed.holidays[0]).toEqual({ date: '2004-01-01', name: '元日', id: 'ganjitsu' });
    expect(parsed.holidays).toContainEqual({ date: '2004-10-11', name: '体育の日', id: 'taiiku-no-hi' });
    expect(parsed.holidays).toContainEqual({ date: '2004-12-23', name: '天皇誕生日', id: 'tenno-tanjobi' });
    expect(parsed.notedHolidays).toEqual(['2004-05-04']);
    expect(parsed.notes).toEqual(['5月4日は休日になる。']);
  });

  it('reads the dates of the 2019 law note (即位の日, 即位礼正殿の儀 and the days between)', () => {
    const parsed = parseYokoHolidays(snippet('holidays-2019.html'), 2019);
    // 2019 年の表には天皇誕生日がない。空の行は読み飛ばす
    expect(parsed.holidays).toHaveLength(15);
    expect(parsed.holidays.map((holiday) => holiday.id)).not.toContain('tenno-tanjobi');
    // 法律の日付（平成30年12月14日）は休日として読まない
    expect(parsed.notedHolidays).toEqual(['2019-04-30', '2019-05-01', '2019-05-02', '2019-05-06', '2019-08-12', '2019-10-22', '2019-11-04']);
    expect(parsed.notes).toHaveLength(3);
  });

  it('reads 「翌9日」 of the 2021 note and the moved holidays of the table', () => {
    const parsed = parseYokoHolidays(snippet('holidays-2021.html'), 2021);
    expect(parsed.holidays).toContainEqual({ date: '2021-07-22', name: '海の日', id: 'umi-no-hi' });
    expect(parsed.holidays).toContainEqual({ date: '2021-07-23', name: 'スポーツの日', id: 'sports-no-hi' });
    expect(parsed.holidays).toContainEqual({ date: '2021-08-08', name: '山の日', id: 'yama-no-hi' });
    // 8 月 8 日は表の祝日なので、注記の休日は翌 9 日だけ
    expect(parsed.notedHolidays).toEqual(['2021-08-09']);
  });

  it('reads the newer markup (attributes in another order) of 2027', () => {
    const parsed = parseYokoHolidays(snippet('holidays-2027.html'), 2027);
    expect(parsed.holidays).toHaveLength(16);
    expect(parsed.holidays).toContainEqual({ date: '2027-10-11', name: 'スポーツの日', id: 'sports-no-hi' });
    expect(parsed.notedHolidays).toEqual(['2027-03-22']);
  });

  it('rejects a page of another year or another section', () => {
    expect(() => parseYokoHolidays(snippet('holidays-2004.html'), 2005)).toThrow(/2005/);
    expect(() => parseYokoHolidays(snippet('sekki-2004.html'), 2004)).toThrow(/国民の祝日/);
  });
});

describe('parseYokoSekkiZassetsu (11.1, 11.2)', () => {
  const parsed = parseYokoSekkiZassetsu(snippet('sekki-2004.html'), 2004);

  it('reads all 24 solar terms in JST minutes with their longitudes', () => {
    expect(parsed.sekki).toHaveLength(24);
    expect(new Set(parsed.sekki.map((term) => term.id))).toEqual(new Set(SEKKI_IDS));
    expect(parsed.sekki[0]).toEqual({ id: 'shokan', longitude: 285, jst: '2004-01-06T09:19' });
    expect(parsed.sekki).toContainEqual({ id: 'shunbun', longitude: 0, jst: '2004-03-20T15:49' });
    expect(parsed.sekki).toContainEqual({ id: 'shubun', longitude: 180, jst: '2004-09-23T01:30' });
    expect(parsed.sekki.at(-1)).toEqual({ id: 'toji', longitude: 270, jst: '2004-12-21T21:42' });
  });

  it('reads the zassetsu of the page, with times only for the longitude ones', () => {
    expect(parsed.zassetsu).toEqual([
      { id: 'doyo-winter', date: '2004-01-18', jst: '2004-01-18T04:01' },
      { id: 'setsubun', date: '2004-02-03', jst: null },
      { id: 'higan-spring', date: '2004-03-17', jst: null },
      { id: 'doyo-spring', date: '2004-04-17', jst: '2004-04-17T01:11' },
      { id: 'hachijuhachiya', date: '2004-05-01', jst: null },
      { id: 'nyubai', date: '2004-06-10', jst: '2004-06-10T22:42' },
      { id: 'hangesho', date: '2004-07-01', jst: '2004-07-01T21:37' },
      { id: 'doyo-summer', date: '2004-07-19', jst: '2004-07-19T17:26' },
      { id: 'nihyakutoka', date: '2004-08-31', jst: null },
      { id: 'higan-autumn', date: '2004-09-20', jst: null },
      { id: 'doyo-autumn', date: '2004-10-20', jst: '2004-10-20T10:27' },
    ]);
  });

  it('rejects a page of another section', () => {
    expect(() => parseYokoSekkiZassetsu(snippet('phases-2004.html'), 2004)).toThrow(/二十四節気/);
  });
});

describe('parseYokoNewMoons (11.3)', () => {
  it('keeps only 朔 from 朔弦望, in JST minutes', () => {
    const newMoons = parseYokoNewMoons(snippet('phases-2004.html'), 2004);
    expect(newMoons).toHaveLength(12);
    expect(newMoons[0]).toEqual({ jst: '2004-01-22T06:05' });
    expect(newMoons[2]).toEqual({ jst: '2004-03-21T07:41' });
    expect(newMoons.at(-1)).toEqual({ jst: '2004-12-12T10:29' });
  });

  it('rejects a page of another year', () => {
    expect(() => parseYokoNewMoons(snippet('phases-2004.html'), 2027)).toThrow(/2027/);
  });
});

describe('parseCaoHolidaysCsv (11.4)', () => {
  it('reads 月日,名称 rows as YYYY-MM-DD and keeps the names as written', () => {
    const rows = parseCaoHolidaysCsv(snippet('cao-syukujitsu.csv'));
    expect(rows).toHaveLength(11);
    expect(rows[0]).toEqual({ date: '1955-01-01', name: '元日' });
    expect(rows).toContainEqual({ date: '1959-04-10', name: '結婚の儀' });
    expect(rows).toContainEqual({ date: '2019-04-30', name: '休日' });
    expect(rows).toContainEqual({ date: '2019-05-01', name: '休日（祝日扱い）' });
    expect(rows).toContainEqual({ date: '2019-10-14', name: '体育の日（スポーツの日）' });
    expect(rows.at(-1)).toEqual({ date: '2027-11-23', name: '勤労感謝の日' });
  });

  it('rejects an unexpected header or row', () => {
    expect(() => parseCaoHolidaysCsv('月日,名称\r\n1955/1/1,元日\r\n')).toThrow(/header/);
    expect(() => parseCaoHolidaysCsv('国民の祝日・休日月日,国民の祝日・休日名称\r\n1955-01-01,元日\r\n')).toThrow(/1955-01-01/);
  });
});

describe('validateYokoFixtureYear', () => {
  const sekki = parseYokoSekkiZassetsu(snippet('sekki-2004.html'), 2004);
  const holidays = parseYokoHolidays(snippet('holidays-2004.html'), 2004);
  const valid: YokoFixtureYear = {
    year: 2004,
    sources: [],
    sekki: sekki.sekki,
    zassetsu: sekki.zassetsu,
    newMoons: parseYokoNewMoons(snippet('phases-2004.html'), 2004),
    holidays: holidays.holidays,
    notedHolidays: holidays.notedHolidays,
    holidayNotes: holidays.notes,
  };

  it('accepts a year built from the pages', () => {
    expect(validateYokoFixtureYear(valid, 2004)).toEqual([]);
  });

  it('reports missing solar terms, zassetsu, new moons and holidays', () => {
    const broken: YokoFixtureYear = { ...valid, sekki: valid.sekki.slice(1), zassetsu: valid.zassetsu.slice(1), newMoons: valid.newMoons.slice(0, 5), holidays: [] };
    const problems = validateYokoFixtureYear(broken, 2004);
    expect(problems.join('\n')).toMatch(/sekki/);
    expect(problems.join('\n')).toMatch(/zassetsu/);
    expect(problems.join('\n')).toMatch(/new moons/);
    expect(problems.join('\n')).toMatch(/holidays/);
    expect(validateYokoFixtureYear(valid, 2005)).not.toEqual([]);
  });
});

// --- 取り込んだ fixture（要件 11.1〜11.5、11.7 の照合の資料）がそろっていること ---

describe('fixtures/yoko/{year}.json', () => {
  const files = readdirSync(new URL('yoko/', FIXTURES)).filter((name) => name.endsWith('.json'));

  it('has exactly the years of ALMANAC_VERIFIED_YEAR_RANGE (2004–2027)', () => {
    expect(files.sort()).toEqual(VERIFIED_YEARS.map((year) => `${year}.json`));
  });

  it.each(VERIFIED_YEARS)('%i has all solar terms, zassetsu, new moons and holidays', (year) => {
    const fixture = readJson<YokoFixtureYear>(new URL(`yoko/${year}.json`, FIXTURES));
    expect(validateYokoFixtureYear(fixture, year)).toEqual([]);
    expect(fixture.sekki).toHaveLength(24);
    expect(fixture.zassetsu.map((item) => item.id).sort()).toEqual([...YOKO_ZASSETSU_IDS].sort());
    expect(fixture.newMoons.length).toBeGreaterThanOrEqual(12);
    expect(fixture.holidays.length).toBeGreaterThanOrEqual(14);
    expect(fixture.sources.map((source) => source.section).sort()).toEqual(['yoko-holidays', 'yoko-phases', 'yoko-sekki']);
  });
});

describe('fixtures/cao-holidays.json', () => {
  const fixture = readJson<CaoFixture>(new URL('cao-holidays.json', FIXTURES));

  it('covers every year from 1955 to 2027 in order', () => {
    expect(validateCaoFixture(fixture)).toEqual([]);
    expect([fixture.from, fixture.to]).toEqual([1955, 2027]);
    const years = new Set(fixture.holidays.map((holiday) => Number(holiday.date.slice(0, 4))));
    expect(years.size).toBe(2027 - 1955 + 1);
  });
});

describe('fixtures/moon-age-samples.json (11.5)', () => {
  const fixture = readJson<{ samples: { date: string; moonAge: number; source: string; page: number }[] }>(new URL('moon-age-samples.json', FIXTURES));

  it('has noon moon ages of 2021 and 2024–2027 with one decimal', () => {
    expect([...new Set(fixture.samples.map((sample) => Number(sample.date.slice(0, 4))))]).toEqual([2021, 2024, 2025, 2026, 2027]);
    for (const sample of fixture.samples) {
      expect(sample.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(sample.moonAge).toBeGreaterThanOrEqual(0);
      expect(sample.moonAge).toBeLessThan(30);
      expect(Math.round(sample.moonAge * 10)).toBeCloseTo(sample.moonAge * 10, 9);
      expect(sample.source).toBe(`https://eco.mtk.nao.ac.jp/koyomi/cande/pdf/cande${sample.date.slice(0, 4)}.pdf`);
    }
  });
});

describe('fixtures/lunar-2033.json (11.7)', () => {
  const fixture = readJson<{ months: { newMoon: string; month: number; leap: boolean }[] }>(new URL('lunar-2033.json', FIXTURES));

  it('lists the months of plan 1 around LUNAR_2033_PERIOD, with leap 11', () => {
    const { months } = fixture;
    expect(months.map((month) => month.newMoon)).toEqual([...months.map((month) => month.newMoon)].sort());
    expect(months.some((month) => month.newMoon === LUNAR_2033_PERIOD.from)).toBe(true);
    expect((months.at(-1)?.newMoon ?? '') > LUNAR_2033_PERIOD.to).toBe(true);
    expect(months.filter((month) => month.leap)).toEqual([expect.objectContaining({ newMoon: '2033-12-22', month: 11, leap: true })]);
  });
});
