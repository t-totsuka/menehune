// 国立天文台と内閣府の資料との照合（design.md「AlmanacVerification」、要件 11.1〜11.8）。
// fixtures/ だけを読み、ネットワークに出ない。比べるのは公開の入口（computeAlmanacYear、findAlmanacDays）の結果。
// - 11.1 二十四節気、11.2 暦要項にある雑節、11.3 朔と旧暦の各月の 1 日、11.4 祝日と休日（暦要項）：
//   照合した範囲（ALMANAC_VERIFIED_YEAR_RANGE）の年ごとに、日付と ID の一覧がそろうことを確かめる（取りこぼしも余分も失敗）
// - 11.4 内閣府の表：表のすべての年（1955〜2027 年）で、日付と名前（振替休日と国民の休日は「休日」）がそろう
// - 11.5 正午月齢：照合した範囲の各日で、暦要項の朔の時刻から求めた正午月齢との差が 0.1 日以内。
//   暦象年表から書き写した日（moon-age-samples.json）は値が一致する。暦要項の朔の時刻は分に丸めた値なので、朔が正午の
//   前後 30 秒にある日は、正午の前の朔と後の朔のどちらから数えた値も候補にする（許容は広げない）
// - 11.6 朔・二十四節気・時刻つきの雑節の瞬間が日本時間の 0 時の前後 10 分にある日を fixture から選び、1 件ずつ確かめる
// - 11.7 旧暦 2033 年問題の期間の月の並び（閏 11 月の案）が lunar-2033.json とそろう
// 社日と二百二十日は暦要項にないので、ここでは比べない（定義どおりであることは zassetsu.test.ts が確かめる）。
// 暦の計算、祝日の規則、一度きりの祝日を変えたら、このテストを含む `pnpm test` を通す（11.8、README の「照合」）。
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { YOKO_ZASSETSU_IDS, type CaoFixture, type YokoFixtureYear } from '../scripts/yoko-parse.ts';
import { addDays } from './calendar-date';
import { ALMANAC_VERIFIED_YEAR_RANGE, LUNAR_2033_PERIOD, computeAlmanacYear, findAlmanacDays, type AlmanacDay, type HolidayId, type SekkiId, type ZassetsuId } from './index';

const FIXTURES_DIR = new URL('../fixtures/', import.meta.url);
const YOKO_DIR = new URL('yoko/', FIXTURES_DIR);
const DAY_MS = 24 * 60 * 60 * 1000;
/** 11.6 の「0 時の前後 10 分」（分） */
const NEAR_MIDNIGHT_MIN = 10;
/** 11.5 の正午月齢の差の許容（日） */
const MOON_AGE_TOLERANCE = 0.1;
/** 暦要項の時刻の丸めの幅（分に丸めるので前後 30 秒） */
const MINUTE_ROUNDING_MS = 30 * 1000;

interface MoonAgeSamples {
  readonly samples: readonly { readonly date: string; readonly moonAge: number; readonly page: number }[];
}

interface Lunar2033Fixture {
  readonly months: readonly {
    readonly newMoon: string;
    readonly month: number;
    readonly leap: boolean;
    readonly chuki: readonly { readonly id: SekkiId; readonly date: string }[];
  }[];
}

function readJson<T>(url: URL): T {
  return JSON.parse(readFileSync(url, 'utf8')) as T;
}

const yokoFixtures: readonly YokoFixtureYear[] = readdirSync(YOKO_DIR)
  .filter((name) => /^\d{4}\.json$/.test(name))
  .sort()
  .map((name) => readJson<YokoFixtureYear>(new URL(name, YOKO_DIR)));
const cao = readJson<CaoFixture>(new URL('cao-holidays.json', FIXTURES_DIR));
const moonAgeSamples = readJson<MoonAgeSamples>(new URL('moon-age-samples.json', FIXTURES_DIR));
const lunar2033 = readJson<Lunar2033Fixture>(new URL('lunar-2033.json', FIXTURES_DIR));

const verifiedYears: readonly number[] = Array.from(
  { length: ALMANAC_VERIFIED_YEAR_RANGE.to - ALMANAC_VERIFIED_YEAR_RANGE.from + 1 },
  (_, i) => ALMANAC_VERIFIED_YEAR_RANGE.from + i,
);

/** 暦要項の名称と内閣府の表の名称に対応する ID（「休日」などは複数の ID のどれか） */
const HOLIDAY_NAME_IDS: Readonly<Record<string, readonly HolidayId[]>> = {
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
  // 内閣府の表の 2019 年 10 月の第 2 月曜（スポーツの日への改称の施行前）
  '体育の日（スポーツの日）': ['taiiku-no-hi'],
  // 内閣府の表の振替休日と国民の休日
  休日: ['furikae-kyujitsu', 'kokumin-no-kyujitsu'],
  // 内閣府の表の 2019 年の即位の日（5 月 1 日）と即位礼正殿の儀（10 月 22 日）
  '休日（祝日扱い）': ['sokui-no-hi', 'sokuirei-seiden-no-gi'],
  結婚の儀: ['kekkon-no-gi-1959', 'kekkon-no-gi-1993'],
  大喪の礼: ['taiso-no-rei'],
  即位礼正殿の儀: ['sokuirei-seiden-no-gi'],
};

/** 暦要項の注記の休日（日付だけ）に当たる ID。2019 年の即位の日と即位礼正殿の儀も暦要項では注記の休日 */
const NOTED_HOLIDAY_IDS: readonly HolidayId[] = ['furikae-kyujitsu', 'kokumin-no-kyujitsu', 'sokui-no-hi', 'sokuirei-seiden-no-gi'];

const yearCache = new Map<number, readonly AlmanacDay[]>();

/** 公開の入口で year の年の全日を求める（年ごとに一度だけ計算する） */
function daysOfYear(year: number): readonly AlmanacDay[] {
  const cached = yearCache.get(year);
  if (cached !== undefined) return cached;
  const result = computeAlmanacYear(year);
  if (!result.ok) throw new Error(`computeAlmanacYear(${String(year)}) failed: ${result.error.code} ${result.error.detail}`);
  yearCache.set(year, result.value);
  return result.value;
}

function daysBetweenInclusive(from: string, to: string): readonly AlmanacDay[] {
  const result = findAlmanacDays(from, to);
  if (!result.ok) throw new Error(`findAlmanacDays(${from}, ${to}) failed: ${result.error.code} ${result.error.detail}`);
  return result.value;
}

function yokoOf(year: number): YokoFixtureYear {
  const fixture = yokoFixtures.find((f) => f.year === year);
  if (fixture === undefined) throw new Error(`No fixture for ${String(year)}`);
  return fixture;
}

/** 日本時間の 'YYYY-MM-DDTHH:mm' を UTC のミリ秒にする */
function jstToMs(jst: string): number {
  return Date.parse(`${jst}:00+09:00`);
}

/** 日付と ID の組を、日付、ID の順に並べた文字列の一覧にする（差を読みやすくするため） */
function pairs(entries: readonly (readonly [string, string])[]): string[] {
  return entries.map(([date, id]) => `${date} ${id}`).sort();
}

describe('fixtures', () => {
  it('cover exactly the years of ALMANAC_VERIFIED_YEAR_RANGE', () => {
    expect(yokoFixtures.map((f) => f.year)).toEqual(verifiedYears);
  });

  it('have the sekki, the zassetsu, the new moons and the holidays of every year', () => {
    for (const fixture of yokoFixtures) {
      expect(fixture.sekki, `${String(fixture.year)} sekki`).toHaveLength(24);
      expect(fixture.zassetsu.map((z) => z.id).sort(), `${String(fixture.year)} zassetsu`).toEqual([...YOKO_ZASSETSU_IDS].sort());
      expect(fixture.newMoons.length, `${String(fixture.year)} new moons`).toBeGreaterThanOrEqual(12);
      expect(fixture.holidays.length, `${String(fixture.year)} holidays`).toBeGreaterThan(0);
    }
  });

  it('include the Cabinet Office table up to the last verified year, and moon age samples within the verified years', () => {
    expect(cao.from).toBe(1955);
    expect(cao.to).toBe(ALMANAC_VERIFIED_YEAR_RANGE.to);
    for (let year = cao.from; year <= cao.to; year += 1) {
      expect(
        cao.holidays.some((h) => h.date.startsWith(`${String(year)}-`)),
        `cao ${String(year)}`,
      ).toBe(true);
    }
    expect(moonAgeSamples.samples.length).toBeGreaterThan(0);
    for (const sample of moonAgeSamples.samples) expect(verifiedYears).toContain(Number(sample.date.slice(0, 4)));
  });
});

describe('sekki against the NAOJ almanac (11.1)', () => {
  it.each(verifiedYears)('matches every sekki day of %i', (year) => {
    const computed = daysOfYear(year).flatMap((day): [string, string][] => (day.sekki === null ? [] : [[day.date, day.sekki]]));
    const expected = yokoOf(year).sekki.map((s): [string, string] => [s.jst.slice(0, 10), s.id]);
    expect(pairs(computed)).toEqual(pairs(expected));
  });
});

describe('zassetsu in the NAOJ almanac (11.2)', () => {
  const listed: ReadonlySet<ZassetsuId> = new Set(YOKO_ZASSETSU_IDS);

  it.each(verifiedYears)('matches the days of setsubun, higan, hachijuhachiya, nyubai, hangesho, nihyakutoka and doyo of %i', (year) => {
    const computed = daysOfYear(year).flatMap((day) => day.zassetsu.filter((id) => listed.has(id)).map((id): [string, string] => [day.date, id]));
    const expected = yokoOf(year).zassetsu.map((z): [string, string] => [z.date, z.id]);
    expect(pairs(computed)).toEqual(pairs(expected));
  });
});

describe('new moons and the first days of the lunar months (11.3)', () => {
  it.each(verifiedYears)('puts the new moon and day 1 of each lunar month on the NAOJ new moon days of %i', (year) => {
    const expected = yokoOf(year).newMoons.map((moon) => moon.jst.slice(0, 10));
    const days = daysOfYear(year);
    expect(days.filter((day) => day.moonPhase === 'new-moon').map((day) => day.date)).toEqual(expected);
    expect(days.filter((day) => day.lunar.day === 1).map((day) => day.date)).toEqual(expected);
  });
});

describe('holidays against the NAOJ almanac (11.4)', () => {
  it.each(verifiedYears)('matches the dates and names of the holidays and the noted days off of %i', (year) => {
    const fixture = yokoOf(year);
    const computed = new Map(daysOfYear(year).flatMap((day): [string, HolidayId][] => (day.holiday === null ? [] : [[day.date, day.holiday]])));
    // 日付：表の祝日と注記の休日を合わせたものと、計算の祝日と休日が過不足なくそろう
    expect([...computed.keys()]).toEqual([...fixture.holidays.map((h) => h.date), ...fixture.notedHolidays].sort());
    // 名前：表の祝日の名称が計算の ID に当たる。注記の休日は種類が書かれないので、休日の ID のどれかであればよい
    for (const holiday of fixture.holidays) {
      expect(HOLIDAY_NAME_IDS[holiday.name], `${holiday.date} ${holiday.name}`).toEqual([computed.get(holiday.date)]);
    }
    for (const date of fixture.notedHolidays) expect(NOTED_HOLIDAY_IDS, date).toContain(computed.get(date));
  });
});

describe('holidays against the Cabinet Office table (11.4)', () => {
  const years = Array.from({ length: cao.to - cao.from + 1 }, (_, i) => cao.from + i);

  it.each(years)('matches the dates and names of %i', (year) => {
    const expected = cao.holidays.filter((h) => h.date.startsWith(`${String(year)}-`));
    const computed = new Map(daysOfYear(year).flatMap((day): [string, HolidayId][] => (day.holiday === null ? [] : [[day.date, day.holiday]])));
    expect([...computed.keys()]).toEqual(expected.map((h) => h.date));
    for (const holiday of expected) {
      expect(HOLIDAY_NAME_IDS[holiday.name], `${holiday.date} ${holiday.name}`).toContain(computed.get(holiday.date));
    }
  });
});

describe('noon moon age (11.5)', () => {
  // 照合した範囲のすべての朔（時刻の順）。年の初めの日は前の年の fixture の朔から数える
  const newMoonMs = yokoFixtures.flatMap((f) => f.newMoons.map((moon) => jstToMs(moon.jst))).sort((a, b) => a - b);

  /**
   * 暦要項の朔の時刻から求めた、date の正午（日本時間）の月齢の候補。暦要項の時刻は分に丸めた値なので、
   * 朔が正午の前後 30 秒（丸めの幅）にあると、正午より前の朔か後の朔かが fixture からは決まらない。
   * そのときは、その朔から数えた値（0）と 1 つ前の朔から数えた値の 2 つを候補にする（例：2016-06-05 の朔は暦要項で 12:00）。
   * 前の朔が fixture にない日（2004 年の最初の朔より前）は空
   */
  function yokoNoonMoonAges(date: string): number[] {
    const noon = Date.parse(`${date}T12:00:00+09:00`);
    const before = newMoonMs.filter((ms) => ms <= noon + MINUTE_ROUNDING_MS);
    const last = before.at(-1);
    if (last === undefined) return [];
    if (Math.abs(noon - last) >= MINUTE_ROUNDING_MS) return [(noon - last) / DAY_MS];
    const previous = before.at(-2);
    return [Math.max(0, (noon - last) / DAY_MS), ...(previous === undefined ? [] : [(noon - previous) / DAY_MS])];
  }

  it.each(verifiedYears)('is within 0.1 days of the age from the NAOJ new moons on every day of %i', (year) => {
    const tooFar: string[] = [];
    let compared = 0;
    for (const day of daysOfYear(year)) {
      const candidates = yokoNoonMoonAges(day.date);
      if (candidates.length === 0) continue;
      compared += 1;
      if (!candidates.some((expected) => Math.abs(day.moonAge - expected) <= MOON_AGE_TOLERANCE)) {
        tooFar.push(`${day.date} computed ${String(day.moonAge)} naoj ${candidates.map((c) => c.toFixed(3)).join(' or ')}`);
      }
    }
    expect(tooFar).toEqual([]);
    expect(compared).toBeGreaterThan(300);
  });

  it.each(moonAgeSamples.samples)('equals the transcribed noon moon age of $date ($moonAge, page $page)', ({ date, moonAge }) => {
    const day = daysOfYear(Number(date.slice(0, 4))).find((d) => d.date === date);
    expect(day?.moonAge).toBe(moonAge);
  });
});

interface NearMidnight {
  readonly label: string;
  readonly jst: string;
  /** 暦要項でその瞬間が割り当てられた日（日本時間） */
  readonly date: string;
  readonly kind: 'new-moon' | 'sekki' | 'zassetsu';
  readonly id: string;
}

/** 時刻が日本時間の 0 時の前後 NEAR_MIDNIGHT_MIN 分以内か */
function isNearMidnight(jst: string): boolean {
  const minutes = Number(jst.slice(11, 13)) * 60 + Number(jst.slice(14, 16));
  return minutes <= NEAR_MIDNIGHT_MIN || minutes >= 24 * 60 - NEAR_MIDNIGHT_MIN;
}

const nearMidnight: readonly NearMidnight[] = yokoFixtures
  .flatMap((f): NearMidnight[] => [
    ...f.newMoons.map((moon): NearMidnight => ({ label: 'new moon', jst: moon.jst, date: moon.jst.slice(0, 10), kind: 'new-moon', id: 'new-moon' })),
    ...f.sekki.map((s): NearMidnight => ({ label: `sekki ${s.id}`, jst: s.jst, date: s.jst.slice(0, 10), kind: 'sekki', id: s.id })),
    ...f.zassetsu.flatMap((z): NearMidnight[] =>
      z.jst === null ? [] : [{ label: `zassetsu ${z.id}`, jst: z.jst, date: z.date, kind: 'zassetsu', id: z.id }],
    ),
  ])
  .filter((e) => isNearMidnight(e.jst))
  .sort((a, b) => a.jst.localeCompare(b.jst));

/** その日に、照合の対象の瞬間（朔、節気、雑節）が付いているか */
function carries(day: AlmanacDay, event: NearMidnight): boolean {
  if (event.kind === 'new-moon') return day.moonPhase === 'new-moon' && day.lunar.day === 1;
  if (event.kind === 'sekki') return day.sekki === event.id;
  return (day.zassetsu as readonly string[]).includes(event.id);
}

describe('instants within 10 minutes of midnight in JST (11.6)', () => {
  it('are found in the fixtures', () => {
    expect(nearMidnight.length).toBeGreaterThan(0);
  });

  it.each(nearMidnight)('puts the $label at $jst on $date, not on the day before or after', (event) => {
    const days = daysBetweenInclusive(addDays(event.date, -1), addDays(event.date, 1));
    expect(days.map((day) => [day.date, carries(day, event)])).toEqual([
      [addDays(event.date, -1), false],
      [event.date, true],
      [addDays(event.date, 1), false],
    ]);
  });
});

describe('lunar 2033 problem (11.7)', () => {
  it('orders the lunar months from 2033-07 to 2034-03 as plan 1 with the leap 11th month', () => {
    const first = lunar2033.months[0]?.newMoon ?? '';
    const last = lunar2033.months.at(-1)?.newMoon ?? '';
    const days = daysBetweenInclusive(first, last);
    const months = days.filter((day) => day.lunar.day === 1).map((day) => ({ newMoon: day.date, month: day.lunar.month, leap: day.lunar.leap }));
    expect(months).toEqual(lunar2033.months.map(({ newMoon, month, leap }) => ({ newMoon, month, leap })));
  });

  it('puts the chuki of the table on their days and marks only the days of LUNAR_2033_PERIOD as ambiguous', () => {
    const chuki = lunar2033.months.flatMap((m) => m.chuki);
    const days = daysBetweenInclusive('2033-07-01', '2034-04-30');
    const byDate = new Map(days.map((day) => [day.date, day]));
    for (const { id, date } of chuki) expect(byDate.get(date)?.sekki, date).toBe(id);
    for (const day of days) {
      expect(day.lunar.ambiguous, day.date).toBe(day.date >= LUNAR_2033_PERIOD.from && day.date <= LUNAR_2033_PERIOD.to);
    }
  });
});
