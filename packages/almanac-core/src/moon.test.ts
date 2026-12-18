// 正午月齢と月の相の日（design.md「MoonCalc」）の単体テスト (3.1, 3.2)。
// - 丸めの境目：定義（日本時間の正午と直前の朔の差を日の単位で、小数第 1 位に四捨五入）から作った入力で確かめる
// - 朔の日と翌日の月齢：期待値は暦象年表から書き写した正午月齢（fixtures/moon-age-samples.json）から選び、
//   入力の朔は暦要項の朔の日時（fixtures/yoko/{year}.json）を使う（照合のテスト全体は naoj の照合で行う）
// - 相の瞬間が 0 時の前後にある日の割り当て：暦要項で朔が日本時間の 0 時の前後（数分以内）にある例
// - 1 日に相が 2 つ付かないこと：1900〜2100 年の 030 の月相のすべてで確かめる
import { readFileSync } from 'node:fs';
import { findEvents, type AstroEvent, type UtcWindow } from '@menehune/astro-core';
import { describe, expect, it } from 'vitest';
import { addDays, eventDateOf } from './calendar-date';
import { moonPhaseByDate, noonMoonAge } from './moon';

interface MoonAgeSample {
  readonly date: string;
  readonly moonAge: number;
}

/** 暦要項の朔（日本時間の YYYY-MM-DDTHH:mm）を UTC の ISO にする */
function yokoNewMoons(year: number): readonly string[] {
  const fixture = JSON.parse(readFileSync(new URL(`../fixtures/yoko/${String(year)}.json`, import.meta.url), 'utf8')) as {
    newMoons: { jst: string }[];
  };
  return fixture.newMoons.map((moon) => new Date(`${moon.jst}:00+09:00`).toISOString());
}

function moonAgeSample(date: string): number {
  const fixture = JSON.parse(readFileSync(new URL('../fixtures/moon-age-samples.json', import.meta.url), 'utf8')) as {
    samples: MoonAgeSample[];
  };
  const sample = fixture.samples.find((entry) => entry.date === date);
  if (sample === undefined) throw new Error(`no moon-age sample for ${date}`);
  return sample.moonAge;
}

function moonPhases(window: UtcWindow): readonly AstroEvent[] {
  const result = findEvents(window, new Set(['moon-phase']));
  if (!result.ok) throw new Error(`findEvents failed: ${result.error.detail}`);
  return result.value;
}

/** 日本時間の正午（UTC 03:00）からずらした瞬間 */
function noonOffset(date: string, offsetMs: number): string {
  return new Date(Date.parse(`${date}T03:00:00.000Z`) + offsetMs).toISOString();
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

describe('noonMoonAge rounding (3.1)', () => {
  const date = '2025-03-10';

  it('is 0.0 when the new moon is exactly at noon in JST', () => {
    expect(noonMoonAge(date, [noonOffset(date, 0)])).toBe(0);
  });

  it('rounds half up at 0.05 days (72 minutes) and down just below it', () => {
    expect(noonMoonAge(date, [noonOffset(date, -72 * MINUTE_MS)])).toBe(0.1);
    expect(noonMoonAge(date, [noonOffset(date, -72 * MINUTE_MS + 1)])).toBe(0);
  });

  it('rounds half up at 0.15 days and down just below it', () => {
    expect(noonMoonAge(date, [noonOffset(date, -0.15 * DAY_MS)])).toBe(0.2);
    expect(noonMoonAge(date, [noonOffset(date, -0.15 * DAY_MS + 1)])).toBe(0.1);
  });

  it('rounds half up at 29.45 days and down just below it', () => {
    expect(noonMoonAge(date, [noonOffset(date, -29.45 * DAY_MS)])).toBe(29.5);
    expect(noonMoonAge(date, [noonOffset(date, -29.45 * DAY_MS + 1)])).toBe(29.4);
  });

  it('uses the latest new moon at or before noon, ignoring later ones and the input order', () => {
    const newMoons = [noonOffset(date, 2 * HOUR_MS), noonOffset(date, -3 * DAY_MS), noonOffset(date, -32 * DAY_MS)];
    expect(noonMoonAge(date, newMoons)).toBe(3);
  });

  it('returns NaN instead of throwing when no new moon precedes noon', () => {
    expect(noonMoonAge(date, [])).toBeNaN();
    expect(noonMoonAge(date, [noonOffset(date, 1)])).toBeNaN();
  });
});

describe('noonMoonAge on the new moon day and the next day (3.1)', () => {
  // 暦要項の朔 2021-01-13 14:00（日本時間の正午より後）。朔の日は前の朔から数える
  // 暦要項の朔 2021-07-10 10:17（日本時間の正午より前）。朔の日から 0 に近い値になる
  const newMoons = [...yokoNewMoons(2020), ...yokoNewMoons(2021)];

  it.each(['2021-01-01', '2021-01-13', '2021-01-14', '2021-01-15', '2021-07-09', '2021-07-10', '2021-07-15'])(
    'matches the transcribed noon moon age on %s',
    (date) => {
      expect(noonMoonAge(date, newMoons)).toBe(moonAgeSample(date));
    },
  );
});

describe('moonPhaseByDate (3.2)', () => {
  function event(type: AstroEvent['type'], at: string, kind: AstroEvent['kind'] = 'moon-phase'): AstroEvent {
    return { kind, type, at, bodies: ['moon'] };
  }

  it('assigns the instant rounded to the minute (as 030 does) to the JST date that contains it, around midnight', () => {
    const map = moonPhaseByDate([
      event('full-moon', '2025-03-13T14:59:29.999Z'), // 23:59:29.999 は 23:59 に丸めて 13 日
      event('last-quarter', '2025-03-21T14:59:30.000Z'), // 23:59:30 は翌日の 0:00 に丸めて 22 日（030 の現象の日と同じ）
    ]);
    expect(map.get('2025-03-13')).toBe('full-moon');
    expect(map.get('2025-03-14')).toBeUndefined();
    expect(map.get('2025-03-21')).toBeUndefined();
    expect(map.get('2025-03-22')).toBe('last-quarter');
  });

  it('ignores events other than the moon phases', () => {
    const map = moonPhaseByDate([event('perigee', '2025-03-01T00:00:00.000Z', 'moon-apsis'), event('new-moon', '2025-03-29T10:58:00.000Z')]);
    expect([...map]).toEqual([['2025-03-29', 'new-moon']]);
  });

  // 暦要項で朔が日本時間の 0 時の前後（数分以内）にある例。030 の月相の瞬間から日本時間の日付を決める
  it.each([
    ['2005-12-02T00:01', 2005],
    ['2012-06-20T00:02', 2012],
    ['2017-02-26T23:58', 2017],
    ['2015-08-14T23:53', 2015],
  ] as const)('puts the new moon of %s (JST) on the same date as the yoko table', (jst, year) => {
    const date = jst.slice(0, 10);
    const window: UtcWindow = { start: new Date(`${addDays(date, -2)}T00:00:00+09:00`), end: new Date(`${addDays(date, 3)}T00:00:00+09:00`) };
    const map = moonPhaseByDate(moonPhases(window));
    expect(map.get(date)).toBe('new-moon');
    expect(map.get(addDays(date, -1))).toBeUndefined();
    expect(map.get(addDays(date, 1))).toBeUndefined();
    expect(yokoNewMoons(year).some((at) => eventDateOf(at) === date)).toBe(true);
  });

  it('never puts two phases on one day from 1900 to 2100', () => {
    const window: UtcWindow = { start: new Date('1900-01-01T00:00:00+09:00'), end: new Date('2101-01-01T00:00:00+09:00') };
    const phases = moonPhases(window).filter((phase) => phase.kind === 'moon-phase');
    const map = moonPhaseByDate(phases);
    // 約 29.5 日に 4 つなので 201 年で 9900 前後
    expect(phases.length).toBeGreaterThan(9900);
    expect(map.size).toBe(phases.length);
  }, 30_000);
});
