// 雑節（design.md「ZassetsuCalc」）の単体テスト (5.1–5.6)。
// - 暦要項にある雑節（節分、彼岸の入り、八十八夜、入梅、半夏生、二百十日、土用の入り）：期待値は暦要項の日付
//   （fixtures/yoko/{year}.json）から選んだ年で確かめる（すべての年の照合は naoj の照合のテストで行う）
// - 社日と二百二十日は暦要項にないので、定義どおりであることを、黄経の時刻を手で与えた入力と実際の年で確かめる。
//   社日の同点（春分・秋分の日が癸の日で、前後の戊の日がどちらも 5 日離れる）は、午前と午後の両方の例を置く。
//   実際の年の同点の例は、春分・秋分の瞬間を暦要項の日時でも確かめる
import { readFileSync } from 'node:fs';
import type { UtcWindow } from '@menehune/astro-core';
import { describe, expect, it } from 'vitest';
import { addDays, sexagenaryDayIndex } from './calendar-date';
import { ZASSETSU_IDS, type ZassetsuId } from './contract';
import { findTermTimes, KOU_LONGITUDES, type TermTimes } from './solar-terms';
import { ZASSETSU_LONGITUDES, zassetsuOfYear } from './zassetsu';

interface YokoFixture {
  readonly sekki: readonly { readonly longitude: number; readonly jst: string }[];
  readonly zassetsu: readonly { readonly id: ZassetsuId; readonly date: string }[];
}

function yoko(year: number): YokoFixture {
  return JSON.parse(readFileSync(new URL(`../fixtures/yoko/${String(year)}.json`, import.meta.url), 'utf8')) as YokoFixture;
}

/** 1 年の計算の窓（前の年の 11 月 1 日から次の年の 2 月 1 日まで。2.7 の組み立てと同じ広げ方） */
function widenedYearWindow(year: number): UtcWindow {
  return {
    start: new Date(`${String(year - 1)}-11-01T00:00:00+09:00`),
    end: new Date(`${String(year + 1)}-02-01T00:00:00+09:00`),
  };
}

function termsOf(year: number): TermTimes {
  const result = findTermTimes(widenedYearWindow(year), [...KOU_LONGITUDES, ...ZASSETSU_LONGITUDES]);
  if (!result.ok) throw new Error(`findTermTimes failed: ${result.error.detail}`);
  return result.value;
}

/** 日付ごとの雑節の Map を、雑節ごとの日付の一覧にする */
function datesById(map: ReadonlyMap<string, readonly ZassetsuId[]>): ReadonlyMap<ZassetsuId, readonly string[]> {
  const result = new Map<ZassetsuId, string[]>();
  for (const [date, ids] of map) {
    for (const id of ids) result.set(id, [...(result.get(id) ?? []), date]);
  }
  return result;
}

/** 日本時間の日時（YYYY-MM-DDTHH:mm:ss）を UTC の ISO にする */
function utc(jst: string): string {
  return new Date(`${jst}+09:00`).toISOString();
}

/** 手で与える黄経の時刻（日本時間）。立春・春分・秋分のほかの角度は与えない */
function handTerms(times: { risshun?: string; shunbun?: string; shubun?: string }): TermTimes {
  const terms: Record<number, readonly string[]> = {};
  if (times.risshun !== undefined) terms[315] = [utc(times.risshun)];
  if (times.shunbun !== undefined) terms[0] = [utc(times.shunbun)];
  if (times.shubun !== undefined) terms[180] = [utc(times.shubun)];
  return terms;
}

/** 戊（十干の 5 番目。甲が 0）の日か */
function isTsuchinoe(date: string): boolean {
  return sexagenaryDayIndex(date) % 10 === 4;
}

describe('ZASSETSU_LONGITUDES', () => {
  it('入梅・半夏生・土用の入りの黄経を持つ (5.5, 5.6)', () => {
    expect([...ZASSETSU_LONGITUDES].sort((a, b) => a - b)).toEqual([27, 80, 100, 117, 207, 297]);
  });
});

describe('zassetsuOfYear: 暦要項にある雑節', () => {
  it.each([2017, 2019, 2024, 2026])('%i 年の暦要項の雑節の日付と一致する (5.1, 5.2, 5.4, 5.5, 5.6)', (year) => {
    const byId = datesById(zassetsuOfYear(year, termsOf(year)));
    const fixture = yoko(year).zassetsu;
    // 暦要項の 11 種（社日と二百二十日はない）
    expect(fixture).toHaveLength(11);
    for (const { id, date } of fixture) {
      expect(byId.get(id), id).toEqual([date]);
    }
  });
});

describe('zassetsuOfYear: 各雑節の定義', () => {
  it.each([2004, 2017, 2019, 2024, 2026, 2027])('%i 年：14 種がそれぞれ 1 日ずつ、その年の中にあり、定義どおりの日になる (5.1–5.6)', (year) => {
    const terms = termsOf(year);
    const map = zassetsuOfYear(year, terms);
    const byId = datesById(map);
    for (const id of ZASSETSU_IDS) expect(byId.get(id), id).toHaveLength(1);
    for (const date of map.keys()) expect(date.startsWith(`${String(year)}-`), date).toBe(true);

    const sekki = new Map(yoko(year).sekki.map((s) => [s.longitude, s.jst.slice(0, 10)]));
    const risshun = sekki.get(315) ?? '';
    const shunbun = sekki.get(0) ?? '';
    const shubun = sekki.get(180) ?? '';
    // 5.1 節分は立春の前日
    expect(byId.get('setsubun')).toEqual([addDays(risshun, -1)]);
    // 5.2 彼岸の入りは春分・秋分の日の 3 日前
    expect(byId.get('higan-spring')).toEqual([addDays(shunbun, -3)]);
    expect(byId.get('higan-autumn')).toEqual([addDays(shubun, -3)]);
    // 5.4 立春を 1 日目として 88・210・220 日目
    expect(byId.get('hachijuhachiya')).toEqual([addDays(risshun, 87)]);
    expect(byId.get('nihyakutoka')).toEqual([addDays(risshun, 209)]);
    expect(byId.get('nihyakuhatsuka')).toEqual([addDays(risshun, 219)]);
    // 5.3 社日は戊の日で、春分・秋分の日から 5 日以内
    for (const [id, equinox] of [
      ['shanichi-spring', shunbun],
      ['shanichi-autumn', shubun],
    ] as const) {
      const date = byId.get(id)?.[0] ?? '';
      expect(isTsuchinoe(date), `${id} ${date}`).toBe(true);
      expect(Math.abs(Number(new Date(date)) - Number(new Date(equinox))) / 86_400_000).toBeLessThanOrEqual(5);
    }
  });

  it('1 日に複数の雑節があるときは ZASSETSU_IDS の順に並ぶ', () => {
    for (const year of [2017, 2019, 2024, 2026]) {
      for (const [date, ids] of zassetsuOfYear(year, termsOf(year))) {
        const order = ids.map((id) => ZASSETSU_IDS.indexOf(id));
        expect(order, date).toEqual([...order].sort((a, b) => a - b));
      }
    }
  });
});

describe('zassetsuOfYear: 二百二十日', () => {
  it('2026 年は立春（2/4）を 1 日目として 220 日目の 9 月 11 日。二百十日（9/1）の 10 日後 (5.4)', () => {
    const byId = datesById(zassetsuOfYear(2026, termsOf(2026)));
    expect(byId.get('nihyakutoka')).toEqual(['2026-09-01']);
    expect(byId.get('nihyakuhatsuka')).toEqual(['2026-09-11']);
  });

  it('うるう年でも立春からの日数で数える（2024 年は立春 2/4、220 日目は 9 月 10 日）(5.4)', () => {
    const byId = datesById(zassetsuOfYear(2024, termsOf(2024)));
    expect(byId.get('nihyakutoka')).toEqual(['2024-08-31']);
    expect(byId.get('nihyakuhatsuka')).toEqual(['2024-09-10']);
  });

  it('手で与えた立春から、88・210・220 日目を求める (5.4)', () => {
    const map = zassetsuOfYear(2026, handTerms({ risshun: '2026-02-04T05:02:00' }));
    expect(map.get('2026-02-03')).toEqual(['setsubun']);
    expect(map.get('2026-05-02')).toEqual(['hachijuhachiya']);
    expect(map.get('2026-09-01')).toEqual(['nihyakutoka']);
    expect(map.get('2026-09-11')).toEqual(['nihyakuhatsuka']);
    expect(map.size).toBe(4);
  });
});

describe('zassetsuOfYear: 社日', () => {
  // 2026-03-20 は癸の日（前の戊は 3/15、後の戊は 3/25 で、どちらも 5 日離れる）
  it('前提：2026-03-20 は癸の日で、3/15 と 3/25 が戊の日', () => {
    expect(sexagenaryDayIndex('2026-03-20') % 10).toBe(9);
    expect(isTsuchinoe('2026-03-15')).toBe(true);
    expect(isTsuchinoe('2026-03-25')).toBe(true);
  });

  it('春分の日が戊の日なら、その日 (5.3)', () => {
    const map = zassetsuOfYear(2026, handTerms({ shunbun: '2026-03-15T10:00:00' }));
    expect(map.get('2026-03-15')).toEqual(['shanichi-spring']);
  });

  it('前の戊の日が近ければ前、後の戊の日が近ければ後 (5.3)', () => {
    // 3/17 は前の戊（3/15）まで 2 日、後の戊（3/25）まで 8 日
    expect(datesById(zassetsuOfYear(2026, handTerms({ shunbun: '2026-03-17T20:00:00' }))).get('shanichi-spring')).toEqual(['2026-03-15']);
    // 3/22 は前の戊まで 7 日、後の戊まで 3 日
    expect(datesById(zassetsuOfYear(2026, handTerms({ shunbun: '2026-03-22T03:00:00' }))).get('shanichi-spring')).toEqual(['2026-03-25']);
  });

  it('同点で春分の瞬間が日本時間の午前（分に丸めて 11:59）なら前の戊の日 (5.3)', () => {
    const map = zassetsuOfYear(2026, handTerms({ shunbun: '2026-03-20T11:59:29' }));
    expect(datesById(map).get('shanichi-spring')).toEqual(['2026-03-15']);
  });

  it('同点で春分の瞬間が 11:59:30 なら、030 と同じく分に丸めた 12:00 で午後とし、後の戊の日 (5.3)', () => {
    const map = zassetsuOfYear(2026, handTerms({ shunbun: '2026-03-20T11:59:30' }));
    expect(datesById(map).get('shanichi-spring')).toEqual(['2026-03-25']);
  });

  it('同点で春分の瞬間が日本時間の午後（12:00:00）なら後の戊の日 (5.3)', () => {
    const map = zassetsuOfYear(2026, handTerms({ shunbun: '2026-03-20T12:00:00' }));
    expect(datesById(map).get('shanichi-spring')).toEqual(['2026-03-25']);
  });

  it('同点の規則は秋分にも同じに当てはまる (5.3)', () => {
    // 2019-09-23 は癸の日（前の戊は 9/18、後の戊は 9/28）
    expect(sexagenaryDayIndex('2019-09-23') % 10).toBe(9);
    expect(datesById(zassetsuOfYear(2019, handTerms({ shubun: '2019-09-23T00:00:00' }))).get('shanichi-autumn')).toEqual(['2019-09-18']);
    expect(datesById(zassetsuOfYear(2019, handTerms({ shubun: '2019-09-23T23:59:29' }))).get('shanichi-autumn')).toEqual(['2019-09-28']);
  });

  // 実際の年の同点の例。春分・秋分の日時は暦要項（fixture）で確かめる
  it.each([
    ['2017 年の秋（秋分 9/23 05:02、午前）は前の戊の日', 2017, 180, '2017-09-23T05:02', 'shanichi-autumn', '2017-09-18'],
    ['2019 年の秋（秋分 9/23 16:50、午後）は後の戊の日', 2019, 180, '2019-09-23T16:50', 'shanichi-autumn', '2019-09-28'],
    ['2024 年の春（春分 3/20 12:06、午後）は後の戊の日', 2024, 0, '2024-03-20T12:06', 'shanichi-spring', '2024-03-25'],
    ['2026 年の春（春分 3/20 23:46、午後）は後の戊の日', 2026, 0, '2026-03-20T23:46', 'shanichi-spring', '2026-03-25'],
  ] as const)('%s (5.3)', (_, year, longitude, equinoxJst, id, expected) => {
    expect(yoko(year).sekki.find((s) => s.longitude === longitude)?.jst).toBe(equinoxJst);
    const equinoxDate = equinoxJst.slice(0, 10);
    // 同点であること：春分・秋分の日が癸の日で、前後 5 日がどちらも戊の日
    expect(sexagenaryDayIndex(equinoxDate) % 10).toBe(9);
    expect(isTsuchinoe(addDays(equinoxDate, -5))).toBe(true);
    expect(isTsuchinoe(addDays(equinoxDate, 5))).toBe(true);
    expect(datesById(zassetsuOfYear(year, termsOf(year))).get(id)).toEqual([expected]);
  });
});

describe('zassetsuOfYear: 入梅・半夏生・土用の入り', () => {
  it('各角度の瞬間を分に丸めた時刻を含む日本時間の日にする。0 時の手前はその日本時間の日 (5.5, 5.6)', () => {
    const terms: TermTimes = {
      80: [utc('2026-06-11T00:00:00')],
      100: [utc('2026-07-01T23:59:29')],
      297: [utc('2026-01-17T12:03:00')],
      27: [utc('2026-04-17T09:01:00')],
      117: [utc('2026-07-20T00:48:00')],
      207: [utc('2026-10-20T18:13:00')],
    };
    const map = zassetsuOfYear(2026, terms);
    expect(map.get('2026-06-11')).toEqual(['nyubai']);
    expect(map.get('2026-07-01')).toEqual(['hangesho']);
    expect(map.get('2026-01-17')).toEqual(['doyo-winter']);
    expect(map.get('2026-04-17')).toEqual(['doyo-spring']);
    expect(map.get('2026-07-20')).toEqual(['doyo-summer']);
    expect(map.get('2026-10-20')).toEqual(['doyo-autumn']);
    expect(map.size).toBe(6);
  });

  it('対象の年の外の瞬間（広げた窓の前後の年）は入れない', () => {
    const terms: TermTimes = { 297: [utc('2025-01-17T06:00:00'), utc('2026-01-17T12:03:00'), utc('2027-01-17T18:00:00')] };
    expect([...zassetsuOfYear(2026, terms)]).toEqual([['2026-01-17', ['doyo-winter']]]);
  });
});

describe('zassetsuOfYear: 入力の欠け', () => {
  it('黄経の時刻がない雑節は入れず、例外を投げない', () => {
    expect(zassetsuOfYear(2026, {}).size).toBe(0);
  });

  it('同じ日の雑節は ZASSETSU_IDS の順に並ぶ（春分 3/18 なら彼岸の入りと社日が 3/15）', () => {
    const map = zassetsuOfYear(2026, handTerms({ shunbun: '2026-03-18T09:00:00' }));
    expect(map.get('2026-03-15')).toEqual(['higan-spring', 'shanichi-spring']);
  });
});
