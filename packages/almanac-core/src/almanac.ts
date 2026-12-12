// 1 年と期間の暦の組み立て（design.md「AlmanacAssembler」と「1 年の暦を組み立てる」のフロー）(2.3, 6.4, 9.1, 9.5)。
// - 1 年の計算の窓は、前の年の 11 月 1 日から次の年の 5 月 1 日まで（日本時間の 0 時の区切り）。年の初めの旧暦の月と候、
//   正午月齢には前の年の冬至の月と朔が、年末の旧暦の月の番号には次の年の春分の月の終わり（次の朔）が要る
// - 窓の中で、七十二候と雑節の黄経の瞬間（中気と二分二至を含む）、朔、月の相を 030 で一度ずつ求め、各計算のファイルに渡す
// - 春分の日と秋分の日は、二十四節気と同じ 0° と 180° の瞬間の日を祝日の計算に渡す (6.4)
// - 2033 年問題の期間の旧暦は lunar.ts の表で決まり、六曜はその旧暦から求める (2.3)
// - どの関数も例外を投げない。入力の誤りは invalid-input、窓の中で値がそろわないときは not-computable を返す
// - 結果は保存しない。同じ入力には同じ結果を返す (9.5)
import { findEvents, findNewMoons, isCalendarDate, type AstroResult, type UtcWindow } from '@menehune/astro-core';
import { datesOfYear, eventDateOf, weekdayOf } from './calendar-date';
import { ALMANAC_RANGE, type AlmanacDay } from './contract';
import { holidaysOfYear } from './holidays';
import { buildLunarMonths, chukiDatesOf, lunarDateOf } from './lunar';
import { moonPhaseByDate, noonMoonAge } from './moon';
import { rokuyoOf } from './rokuyo';
import { findTermTimes, KOU_LONGITUDES, sekkiAndKouByDate, type TermTimes } from './solar-terms';
import { zassetsuOfYear, ZASSETSU_LONGITUDES } from './zassetsu';

/** 対象期間の年（両端を含む） */
const FIRST_YEAR = Number(ALMANAC_RANGE.from.slice(0, 4));
const LAST_YEAR = Number(ALMANAC_RANGE.to.slice(0, 4));

/** 窓で求める黄経。七十二候の 72 の角度（二十四節気と中気を含む）と雑節の角度（入梅 80°・半夏生 100° は候と重なる） */
const TERM_LONGITUDES: readonly number[] = Object.freeze([...new Set([...KOU_LONGITUDES, ...ZASSETSU_LONGITUDES])]);

const SHUNBUN = 0;
const SHUBUN = 180;

function invalidInput(detail: string): AstroResult<never> {
  return { ok: false, error: { code: 'invalid-input', detail } };
}

function notComputable(detail: string): AstroResult<never> {
  return { ok: false, error: { code: 'not-computable', detail } };
}

function pad4(year: number): string {
  return String(year).padStart(4, '0');
}

/** date が実在する YYYY-MM-DD で、対象期間（ALMANAC_RANGE）の中にあるか (9.2) */
export function isInAlmanacRange(date: string): boolean {
  return isCalendarDate(date) && date >= ALMANAC_RANGE.from && date <= ALMANAC_RANGE.to;
}

/** 1 年の計算の窓：前の年の 11 月 1 日から次の年の 5 月 1 日まで（日本時間の 0 時。end は含まない） */
function windowOf(year: number): UtcWindow {
  return { start: new Date(`${pad4(year - 1)}-11-01T00:00:00+09:00`), end: new Date(`${pad4(year + 1)}-05-01T00:00:00+09:00`) };
}

/** terms[longitude] の瞬間のうち、日本時間の日付が year の年にある日がちょうど 1 つならその日 */
function onlyDateInYear(terms: TermTimes, longitude: number, year: number): string | undefined {
  const dates = (terms[longitude] ?? []).map(eventDateOf).filter((date) => date.startsWith(`${pad4(year)}-`));
  return dates.length === 1 ? dates[0] : undefined;
}

/**
 * year の年（1 月 1 日〜12 月 31 日）の全日の暦を、日付の昇順で求める (9.1)。year は 1900〜2100 の整数で、
 * それ以外は invalid-input。030 の計算の失敗はそのまま返し、窓の中で値がそろわない日があれば not-computable を返す
 */
export function computeAlmanacYear(year: number): AstroResult<readonly AlmanacDay[]> {
  if (!Number.isInteger(year) || year < FIRST_YEAR || year > LAST_YEAR) {
    return invalidInput(`Year out of range: ${String(year)}`);
  }
  const window = windowOf(year);

  const terms = findTermTimes(window, TERM_LONGITUDES);
  if (!terms.ok) return terms;
  const newMoons = findNewMoons(window);
  if (!newMoons.ok) return newMoons;
  const phases = findEvents(window, new Set(['moon-phase']));
  if (!phases.ok) return phases;

  const newMoonDates = newMoons.value.map(eventDateOf);
  const months = buildLunarMonths(newMoonDates, chukiDatesOf(terms.value));
  if (!months.ok) return months;

  const spring = onlyDateInYear(terms.value, SHUNBUN, year);
  const autumn = onlyDateInYear(terms.value, SHUBUN, year);
  if (spring === undefined || autumn === undefined) return notComputable(`Equinoxes of ${pad4(year)} are not unique`);

  const dates = datesOfYear(year);
  // lunarDateOf は最後の月の終わりを知らないので、窓の最後の朔より前の日だけを渡す
  const lastNewMoon = newMoonDates.reduce((latest, date) => (date > latest ? date : latest), '');
  const lastDate = dates.at(-1) ?? '';
  if (!(lastDate < lastNewMoon)) return notComputable(`Window of ${pad4(year)} ends before the lunar month of ${lastDate} ends`);

  const sekkiAndKou = sekkiAndKouByDate(dates, terms.value);
  const zassetsu = zassetsuOfYear(year, terms.value);
  const holidays = holidaysOfYear(year, { spring, autumn });
  const moonPhases = moonPhaseByDate(phases.value);

  const days: AlmanacDay[] = [];
  for (const date of dates) {
    const term = sekkiAndKou.get(date);
    if (term === undefined) return notComputable(`Kou of ${date} is not found in the window`);
    const moonAge = noonMoonAge(date, newMoons.value);
    if (Number.isNaN(moonAge)) return notComputable(`No new moon before noon of ${date} in the window`);
    const lunar = lunarDateOf(date, months.value);
    if (Number.isNaN(lunar.month) || Number.isNaN(lunar.day)) return notComputable(`Lunar date of ${date} is not found in the window`);
    days.push({
      date,
      weekday: weekdayOf(date),
      lunar,
      rokuyo: rokuyoOf(lunar),
      moonAge,
      moonPhase: moonPhases.get(date) ?? null,
      sekki: term.sekki,
      kou: term.kou,
      zassetsu: zassetsu.get(date) ?? [],
      holiday: holidays.get(date) ?? null,
    });
  }
  return { ok: true, value: days };
}

/**
 * from〜to（両端を含む。日本時間の YYYY-MM-DD）の全日の暦を、日付の昇順で求める (9.1, 9.5)。
 * かかる年ごとに 1 年の暦を計算して切り出す。期間の長さ（1 年以内）は呼ぶ側（API）が確かめる。
 * from か to が誤った日付か対象期間の外のとき、from が to より後のときは invalid-input
 */
export function findAlmanacDays(from: string, to: string): AstroResult<readonly AlmanacDay[]> {
  if (!isInAlmanacRange(from) || !isInAlmanacRange(to)) return invalidInput(`Date out of range or invalid: ${from}..${to}`);
  if (from > to) return invalidInput(`Range starts after it ends: ${from}..${to}`);

  const days: AlmanacDay[] = [];
  for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year += 1) {
    const result = computeAlmanacYear(year);
    if (!result.ok) return result;
    days.push(...result.value.filter((day) => day.date >= from && day.date <= to));
  }
  return { ok: true, value: days };
}
