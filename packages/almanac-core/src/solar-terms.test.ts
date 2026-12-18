// 二十四節気と七十二候（design.md「SolarTerms」）の単体テスト (4.1, 4.2, 4.3)。
// - 節気の瞬間が日本時間の 0 時の前後にある日の日付：期待値は暦要項の二十四節気の日時（fixtures/yoko/{year}.json）
//   から選ぶ（照合のテスト全体は naoj の照合で行う）
// - 候の始まりと日数（年をまたぐ候を含む）：黄経の時刻を手で与えた入力と、実際の計算の両方で確かめる
// - 節気の日が、その節気に重なる候（3 つに 1 つ）の始まりの日と一致すること
import { readFileSync } from 'node:fs';
import type { UtcWindow } from '@menehune/astro-core';
import { describe, expect, it } from 'vitest';
import { addDays, datesOfYear, daysBetween, eventDateOf } from './calendar-date';
import { KOU_IDS, SEKKI_IDS, type SekkiId } from './contract';
import { findTermTimes, KOU_LONGITUDES, sekkiAndKouByDate, type TermTimes } from './solar-terms';

interface YokoSekki {
  readonly id: SekkiId;
  readonly longitude: number;
  /** 日本時間の YYYY-MM-DDTHH:mm */
  readonly jst: string;
}

function yokoSekki(year: number): readonly YokoSekki[] {
  const fixture = JSON.parse(readFileSync(new URL(`../fixtures/yoko/${String(year)}.json`, import.meta.url), 'utf8')) as { sekki: YokoSekki[] };
  return fixture.sekki;
}

/** 1 年の計算の窓（前の年の 11 月 1 日から次の年の 2 月 1 日まで、日本時間の 0 時の区切り） */
function widenedYearWindow(year: number): UtcWindow {
  return {
    start: new Date(`${String(year - 1)}-11-01T00:00:00+09:00`),
    end: new Date(`${String(year + 1)}-02-01T00:00:00+09:00`),
  };
}

function termsOf(year: number): TermTimes {
  const result = findTermTimes(widenedYearWindow(year), KOU_LONGITUDES);
  if (!result.ok) throw new Error(`findTermTimes failed: ${result.error.detail}`);
  return result.value;
}

function yearOf(year: number): ReturnType<typeof sekkiAndKouByDate> {
  return sekkiAndKouByDate(datesOfYear(year), termsOf(year));
}

describe('KOU_LONGITUDES', () => {
  it('lists 72 angles from 315 degrees every 5 degrees, wrapping at 360 (4.2)', () => {
    expect(KOU_LONGITUDES).toHaveLength(72);
    expect(KOU_LONGITUDES[0]).toBe(315);
    expect(KOU_LONGITUDES[8]).toBe(355);
    expect(KOU_LONGITUDES[9]).toBe(0);
    expect(KOU_LONGITUDES[71]).toBe(310);
    expect(new Set(KOU_LONGITUDES).size).toBe(72);
  });
});

describe('findTermTimes', () => {
  it('returns ascending UTC times inside the window for each angle (4.1)', () => {
    const window = widenedYearWindow(2024);
    const terms = termsOf(2024);
    for (const longitude of KOU_LONGITUDES) {
      const times = terms[longitude] ?? [];
      // 15 か月の窓なので、どの角度も 1 回か 2 回
      expect(times.length).toBeGreaterThanOrEqual(1);
      expect(times.length).toBeLessThanOrEqual(2);
      const ms = times.map((at) => Date.parse(at));
      expect(ms).toEqual([...ms].sort((a, b) => a - b));
      for (const value of ms) {
        expect(value).toBeGreaterThanOrEqual(window.start.getTime());
        expect(value).toBeLessThan(window.end.getTime());
      }
    }
  });

  it('returns invalid-input for an angle out of range', () => {
    const result = findTermTimes(widenedYearWindow(2024), [360]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('invalid-input');
  });
});

describe('sekkiAndKouByDate with real terms', () => {
  // 暦要項で節気の時刻が日本時間の 0 時の前後（数分以内）にある例
  it.each([
    [2021, 'risshun', '2021-02-03T23:59'],
    [2023, 'geshi', '2023-06-21T23:58'],
    [2013, 'seimei', '2013-04-05T00:02'],
    [2025, 'toji', '2025-12-22T00:03'],
    [2023, 'shokan', '2023-01-06T00:05'],
  ] as const)('puts %s %s near midnight on the day of the instant in JST (4.1)', (year, id, jst) => {
    const yoko = yokoSekki(year).find((entry) => entry.id === id);
    expect(yoko?.jst).toBe(jst);
    const expectedDate = jst.slice(0, 10);
    const days = yearOf(year);
    expect(days.get(expectedDate)?.sekki).toBe(id);
    // 前後の日には節気がない（0 時の反対側の日に落ちていない）
    expect(days.get(addDays(expectedDate, -1))?.sekki).toBeNull();
    expect(days.get(addDays(expectedDate, 1))?.sekki).toBeNull();
  });

  it('puts each sekki of 2024 on the start day of its kou (4.1, 4.2)', () => {
    const days = yearOf(2024);
    const sekkiDays = [...days].filter(([, value]) => value.sekki !== null);
    expect(sekkiDays).toHaveLength(24);
    for (const [, value] of sekkiDays) {
      const sekkiIndex = SEKKI_IDS.indexOf(value.sekki ?? 'risshun');
      expect(value.kou).toEqual({ id: KOU_IDS[sekkiIndex * 3], day: 1, start: true });
    }
    // 逆に、節気に重なる候の始まりの日には必ずその節気がある
    for (const [, value] of days) {
      const kouIndex = KOU_IDS.indexOf(value.kou.id);
      if (value.kou.start && kouIndex % 3 === 0) expect(value.sekki).toBe(SEKKI_IDS[kouIndex / 3]);
      if (!value.kou.start || kouIndex % 3 !== 0) expect(value.sekki).toBeNull();
    }
  });

  it('counts kou days from 1 at each start and within 1 to 6, for every day of 2024 (4.2, 4.3)', () => {
    const dates = datesOfYear(2024);
    const days = yearOf(2024);
    expect([...days.keys()]).toEqual(dates);
    let starts = 0;
    for (const [index, date] of dates.entries()) {
      const kou = days.get(date)?.kou;
      expect(kou).toBeDefined();
      if (kou === undefined) continue;
      expect(kou.day).toBeGreaterThanOrEqual(1);
      expect(kou.day).toBeLessThanOrEqual(6);
      expect(kou.start).toBe(kou.day === 1);
      if (kou.start) starts += 1;
      const previous = index > 0 ? days.get(dates[index - 1] ?? '')?.kou : undefined;
      if (previous === undefined) continue;
      if (kou.start) {
        // 次の候に進む（k72 の次は k01）
        expect(KOU_IDS.indexOf(kou.id)).toBe((KOU_IDS.indexOf(previous.id) + 1) % 72);
      } else {
        expect(kou.id).toBe(previous.id);
        expect(kou.day).toBe(previous.day + 1);
      }
    }
    // 候は約 5.07 日ごとに始まるので、うるう年（366 日）の 2024 年は 72 か 73 回始まる（平年なら 71 か 72 回）
    expect(starts).toBeGreaterThanOrEqual(72);
    expect(starts).toBeLessThanOrEqual(73);
  });

  it('continues the kou across the year boundary between two separately computed years (4.2, 4.3)', () => {
    const days2024 = yearOf(2024);
    const days2025 = yearOf(2025);
    // 小寒（285°、k67）は暦要項で 2025-01-05。その前の 4 日は前の候 k66 のまま、日数が続く
    expect(yokoSekki(2025).find((entry) => entry.id === 'shokan')?.jst.slice(0, 10)).toBe('2025-01-05');
    expect(days2025.get('2025-01-05')).toEqual({ sekki: 'shokan', kou: { id: 'k67', day: 1, start: true } });
    const dec31 = days2024.get('2024-12-31')?.kou;
    const jan1 = days2025.get('2025-01-01')?.kou;
    expect(dec31).toBeDefined();
    expect(jan1).toEqual({ id: dec31?.id, day: (dec31?.day ?? 0) + 1, start: false });
    expect(jan1?.id).toBe('k66');
    for (const [offset, date] of ['2025-01-02', '2025-01-03', '2025-01-04'].entries()) {
      expect(days2025.get(date)?.kou).toEqual({ id: 'k66', day: (jan1?.day ?? 0) + offset + 1, start: false });
    }
    // k66 の始まり（280° の瞬間を含む日本時間の日）は前の年にある
    const k66Start = (termsOf(2025)[280] ?? []).map(eventDateOf).find((date) => date.startsWith('2024-12'));
    expect(k66Start).toBeDefined();
    expect(jan1?.day).toBe(daysBetween(k66Start ?? '', '2025-01-01') + 1);
  });
});

describe('sekkiAndKouByDate with given terms', () => {
  // 手で与えた黄経の時刻（UTC）。2023-12-27 日本時間に始まる候 k66（280°）が年をまたいで続き、
  // 2024-01-02 日本時間に k67（285°、小寒）が始まる。k65（275°）は 2023-12-22 日本時間
  const terms: TermTimes = {
    275: ['2023-12-22T05:00:00.000Z'],
    // 2023-12-27T23:30 日本時間（UTC ではまだ 12-27 の 14:30）
    280: ['2023-12-27T14:30:00.000Z'],
    // 2024-01-02T00:10 日本時間（UTC では 01-01 の 15:10）
    285: ['2024-01-01T15:10:00.000Z'],
  };

  it('counts days across the year boundary from the start in the previous year (4.2, 4.3)', () => {
    const days = sekkiAndKouByDate(['2024-01-01', '2024-01-02', '2024-01-03'], terms);
    expect(days.get('2024-01-01')).toEqual({ sekki: null, kou: { id: 'k66', day: 6, start: false } });
    expect(days.get('2024-01-02')).toEqual({ sekki: 'shokan', kou: { id: 'k67', day: 1, start: true } });
    expect(days.get('2024-01-03')).toEqual({ sekki: null, kou: { id: 'k67', day: 2, start: false } });
  });

  it('uses the JST date of the instant for the start day (4.2)', () => {
    const days = sekkiAndKouByDate(['2023-12-27', '2023-12-28'], terms);
    // 280° の瞬間は日本時間の 12-27 なので、12-27 が k66 の 1 日目
    expect(days.get('2023-12-27')?.kou).toEqual({ id: 'k66', day: 1, start: true });
    expect(days.get('2023-12-28')?.kou).toEqual({ id: 'k66', day: 2, start: false });
  });

  it('leaves out a date with no kou start on or before it, without throwing', () => {
    const days = sekkiAndKouByDate(['2023-12-01', '2023-12-22'], terms);
    // 呼び出し側（2.7）は欠けた日を見て not-computable にする
    expect(days.has('2023-12-01')).toBe(false);
    expect(days.get('2023-12-22')?.kou).toEqual({ id: 'k65', day: 1, start: true });
  });

  it('leaves out a date whose kou would last more than 6 days because an angle is missing from the terms', () => {
    // 280° を抜くと、275°（12-22）の候が 01-02 の前日まで 11 日続くことになる
    const missing: TermTimes = { 275: terms[275] ?? [], 285: terms[285] ?? [] };
    const days = sekkiAndKouByDate(['2023-12-27', '2023-12-28', '2024-01-01', '2024-01-02'], missing);
    expect(days.get('2023-12-27')?.kou).toEqual({ id: 'k65', day: 6, start: false });
    expect(days.has('2023-12-28')).toBe(false);
    expect(days.has('2024-01-01')).toBe(false);
    expect(days.get('2024-01-02')?.kou).toEqual({ id: 'k67', day: 1, start: true });
  });
});
