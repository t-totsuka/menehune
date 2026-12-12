// 国立天文台のページの解析（design.md「NaojVerification」、要件 10.1〜10.5）の単体テスト。
// 保存したページの断片（fixtures/naoj/snippets/、元の文字コードのまま）だけを読み、ネットワークに出ない。
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VERIFIED_YEAR_RANGE } from '../src/contract.ts';
import {
  classifyStations,
  decodeNaojPage,
  mergeTokyoRiseSet,
  parseDniMonth,
  parsePhenomenaRows,
  parseYokoMoonPhases,
  parseYokoSolsticesEquinoxes,
  toFixturePhenomena,
  validateFixtureYear,
  type NaojPhenomenonRow,
} from './naoj-parse.ts';

const SNIPPETS = new URL('../fixtures/naoj/snippets/', import.meta.url);
const FIXTURES = new URL('../fixtures/naoj/', import.meta.url);

function snippet(name: string, encoding: 'shift_jis' | 'euc-jp'): string {
  return decodeNaojPage(readFileSync(new URL(name, SNIPPETS)), encoding);
}

describe('decodeNaojPage', () => {
  it('decodes Shift_JIS and EUC-JP pages by their declared charset', () => {
    expect(snippet('yoko-phases-2027.html', 'shift_jis')).toContain('朔弦望');
    expect(snippet('phenomena-2027.html', 'euc-jp')).toContain('2027年の天象');
    // 宣言された charset が優先される（呼ぶ側の既定が違っても正しく読む）
    expect(decodeNaojPage(readFileSync(new URL('dni-moon-2027-01.html', SNIPPETS)), 'shift_jis')).toContain('月の出入り');
  });
});

describe('parseYokoMoonPhases (10.1)', () => {
  it('reads every phase row as JST minutes and skips separator rows', () => {
    expect(parseYokoMoonPhases(snippet('yoko-phases-2027.html', 'shift_jis'), 2027)).toEqual([
      { type: 'new-moon', jst: '2027-01-08T05:24' },
      { type: 'first-quarter', jst: '2027-01-16T05:35' },
      { type: 'full-moon', jst: '2027-01-22T21:17' },
      { type: 'last-quarter', jst: '2027-01-29T19:55' },
      { type: 'new-moon', jst: '2027-02-07T00:56' },
      { type: 'first-quarter', jst: '2027-02-14T16:58' },
    ]);
  });

  it('rejects a page of another year', () => {
    expect(() => parseYokoMoonPhases(snippet('yoko-phases-2027.html', 'shift_jis'), 2026)).toThrow(/2026/);
  });
});

describe('parseYokoSolsticesEquinoxes (10.3)', () => {
  it('keeps only 春分・夏至・秋分・冬至 as longitudes 0/90/180/270', () => {
    expect(parseYokoSolsticesEquinoxes(snippet('yoko-sekki-2027.html', 'shift_jis'), 2027)).toEqual([
      { longitude: 0, jst: '2027-03-21T05:25' },
      { longitude: 90, jst: '2027-06-21T23:11' },
      { longitude: 180, jst: '2027-09-23T15:02' },
      { longitude: 270, jst: '2027-12-22T11:42' },
    ]);
  });
});

describe('parsePhenomenaRows (10.4, 10.5)', () => {
  const rows = parsePhenomenaRows(snippet('phenomena-2027.html', 'euc-jp'), 2027);

  it('maps modeled phenomena, with hour precision for hour-only times', () => {
    expect(rows).toContainEqual({ type: 'superior-conjunction', bodies: ['mercury'], jst: '2027-01-02T02:08', precision: 'minute' });
    expect(rows).toContainEqual({ type: 'greatest-elongation-west', bodies: ['venus'], jst: '2027-01-04T03:00', precision: 'hour' });
    expect(rows).toContainEqual({ type: 'greatest-elongation-east', bodies: ['mercury'], jst: '2027-02-03T15:00', precision: 'hour' });
    expect(rows).toContainEqual({ type: 'max-south', bodies: ['moon'], jst: '2027-01-06T05:39', precision: 'minute' });
    expect(rows).toContainEqual({ type: 'max-north', bodies: ['moon'], jst: '2027-01-20T08:10', precision: 'minute' });
    expect(rows).toContainEqual({ type: 'apogee', bodies: ['moon'], jst: '2027-01-07T17:08', precision: 'minute' });
    expect(rows).toContainEqual({ type: 'perigee', bodies: ['moon'], jst: '2027-01-22T06:48', precision: 'minute' });
    expect(rows).toContainEqual({ type: 'opposition', bodies: ['jupiter'], jst: '2027-02-11T09:29', precision: 'minute' });
    expect(rows).toContainEqual({ type: 'inferior-conjunction', bodies: ['mercury'], jst: '2027-02-19T01:39', precision: 'minute' });
    expect(rows).toContainEqual({ type: 'conjunction', bodies: ['sun', 'neptune'], jst: '2027-03-25T08:13', precision: 'minute' });
    expect(rows).toContainEqual({ type: 'station', bodies: ['mars'], jst: '2027-01-12T01:10', precision: 'minute' });
  });

  it('ignores phenomena that are not modeled (月との合, 近日点, 赤道通過, 朔)', () => {
    expect(rows).toHaveLength(20);
    expect(rows.some((row) => row.jst.startsWith('2027-01-03') || row.jst.startsWith('2027-01-13') || row.jst.startsWith('2027-01-08'))).toBe(false);
  });

  it('returns rows sorted by time', () => {
    const times = rows.map((row) => row.jst);
    expect(times).toEqual([...times].sort());
  });

  it('reads 24h (hour precision, rounded) as 00:00 of the next day', () => {
    // 2022 年の天象の実際の行
    const html =
      '<h3>2022年の天象</h3> <div>標準時:UT+9<sup>h</sup></div> <table border="1" id="phenom" summary="データ">' +
      '<tr><td>2022/06/16</td> <td>24<sup>h</sup></td> <td>水星</td> <td>西方最大離角</td> <td>太陽</td> <td>離角 -23°12′</td></tr></table>';
    expect(parsePhenomenaRows(html, 2022)).toEqual([{ type: 'greatest-elongation-west', bodies: ['mercury'], jst: '2022-06-17T00:00', precision: 'hour' }]);
  });

  it('returns no rows for a year NAOJ has not published (該当なし)', () => {
    expect(parsePhenomenaRows(snippet('phenomena-2028-empty.html', 'euc-jp'), 2028)).toEqual([]);
  });

  it('rejects a page of another year', () => {
    expect(() => parsePhenomenaRows(snippet('phenomena-2027.html', 'euc-jp'), 2026)).toThrow(/2026/);
  });
});

describe('classifyStations (10.5)', () => {
  const station = (bodies: NaojPhenomenonRow['bodies'], jst: string): NaojPhenomenonRow => ({ type: 'station', bodies, jst, precision: 'minute' });
  const pivot = (type: 'opposition' | 'inferior-conjunction', bodies: NaojPhenomenonRow['bodies'], jst: string): NaojPhenomenonRow => ({ type, bodies, jst, precision: 'minute' });

  it('a station before the opposition or inferior conjunction starts retrograde motion, after it ends it', () => {
    const rows = parsePhenomenaRows(snippet('phenomena-2027.html', 'euc-jp'), 2027);
    const stations = toFixturePhenomena(rows, []).filter((row) => row.type.startsWith('station'));
    expect(stations).toEqual([
      { type: 'station-retrograde', bodies: ['mars'], jst: '2027-01-12T01:10', precision: 'minute' },
      { type: 'station-retrograde', bodies: ['mercury'], jst: '2027-02-09T12:07', precision: 'minute' },
      { type: 'station-prograde', bodies: ['mercury'], jst: '2027-03-03T04:56', precision: 'minute' },
      { type: 'station-prograde', bodies: ['mars'], jst: '2027-04-03T02:33', precision: 'minute' },
    ]);
  });

  it('uses the pivot of an adjacent year given as context', () => {
    const result = classifyStations([station(['uranus'], '2027-02-08T23:03')], [pivot('opposition', ['uranus'], '2026-11-25T18:00')]);
    expect(result.map((row) => row.type)).toEqual(['station-prograde']);
  });

  it('falls back to alternation with the nearest classified station of the same planet', () => {
    // 12 月の留の衝は翌年（未公開）にあり、近くに衝がない。7 月の留（衝のあと = 順行に戻る）の次なので逆行の始まり
    const result = classifyStations(
      [station(['jupiter'], '2027-12-01T00:00')],
      [pivot('opposition', ['jupiter'], '2027-05-01T00:00'), station(['jupiter'], '2027-07-01T00:00')],
    );
    expect(result.map((row) => row.type)).toEqual(['station-retrograde']);
  });

  it('throws when a station can be classified neither way', () => {
    expect(() => classifyStations([station(['jupiter'], '2027-12-01T00:00')], [])).toThrow(/jupiter/);
  });
});

describe('parseDniMonth and mergeTokyoRiseSet (10.2)', () => {
  it('reads rise and set as HH:mm, with null for --:--', () => {
    const sun = parseDniMonth(snippet('dni-sun-2027-01.html', 'euc-jp'), 2027, 1);
    const moon = parseDniMonth(snippet('dni-moon-2027-01.html', 'euc-jp'), 2027, 1);
    expect(sun).toEqual([
      { date: '2027-01-01', rise: '06:50', set: '16:38' },
      { date: '2027-01-02', rise: '06:51', set: '16:39' },
      { date: '2027-01-31', rise: '06:42', set: '17:07' },
    ]);
    expect(moon).toContainEqual({ date: '2027-01-16', rise: '10:55', set: null });
    expect(moon).toContainEqual({ date: '2027-01-29', rise: null, set: '10:15' });
    expect(mergeTokyoRiseSet(sun, moon)).toEqual([
      { date: '2027-01-01', sunrise: '06:50', sunset: '16:38', moonrise: '00:46', moonset: '11:44' },
      { date: '2027-01-02', sunrise: '06:51', sunset: '16:39', moonrise: '01:48', moonset: '12:14' },
    ]);
  });

  it('rejects a page of another month', () => {
    expect(() => parseDniMonth(snippet('dni-sun-2027-01.html', 'euc-jp'), 2027, 2)).toThrow(/2027-02/);
  });
});

describe('saved fixtures (fixtures/naoj/{year}.json)', () => {
  const files = readdirSync(FIXTURES).filter((name) => /^\d{4}\.json$/.test(name));

  it('exist for every year of VERIFIED_YEAR_RANGE', () => {
    const years: string[] = [];
    for (let year = VERIFIED_YEAR_RANGE.from; year <= VERIFIED_YEAR_RANGE.to; year += 1) years.push(`${year}.json`);
    expect(files).toEqual(expect.arrayContaining(years));
  });

  it.each(files)('%s has sources, moon phases, solstices and equinoxes, and phenomena', (name) => {
    const value: unknown = JSON.parse(readFileSync(new URL(name, FIXTURES), 'utf8'));
    expect(validateFixtureYear(value, Number(name.slice(0, 4)))).toEqual([]);
  });

  it('validateFixtureYear reports missing sections', () => {
    expect(validateFixtureYear({ year: 2027, sources: [], moonPhases: [], solsticesEquinoxes: [], phenomena: [] }, 2027)).toEqual(
      expect.arrayContaining([expect.stringMatching(/sources/), expect.stringMatching(/moonPhases/), expect.stringMatching(/solsticesEquinoxes/), expect.stringMatching(/phenomena/)]),
    );
  });
});
