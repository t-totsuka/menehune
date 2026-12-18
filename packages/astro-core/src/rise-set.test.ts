// 日月の出没（design.md「RiseSetCalc」）の単体テスト (4.1–4.5)。
// 東京の日の 4 つの時刻を国立天文台 暦計算室の値（fixtures/naoj/2027.json の tokyoRiseSet）と 2 分以内で比べ (10.2)、
// 北緯 70° の夏至（白夜）と冬至（極夜）、月の出・月の入りのない日が null になること、
// 日の始まりに地平線の上にあるか、範囲の外の入力が invalid-input になることを確かめる
import { Body, Equator, Horizon, Observer as EngineObserver } from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { TOKYO_OBSERVER, type Observer, type RiseSetDay } from './contract';
import type { AstroResult } from './result';
import { findRiseSet, sunHorizonAltitudeDeg } from './rise-set';
import { zonedDate } from './time';

const TOKYO = 'Asia/Tokyo';
const MINUTE_MS = 60_000;
/** 要件 10.2 の許容（分） */
const TOLERANCE_MINUTES = 2;

function valueOf<T>(result: AstroResult<T>): T {
  if (!result.ok) throw new Error(`unexpected error: ${result.error.detail}`);
  return result.value;
}

/** 国立天文台の日本時間の HH:mm（その日の値）を UTC の時刻の値にする */
function jstMillis(date: string, hhmm: string): number {
  return Date.parse(`${date}T${hhmm}:00+09:00`);
}

function expectNear(actual: string | null, date: string, expected: string): void {
  expect(actual).not.toBeNull();
  const diffMinutes = Math.abs(Date.parse(actual ?? '') - jstMillis(date, expected)) / MINUTE_MS;
  expect(diffMinutes).toBeLessThanOrEqual(TOLERANCE_MINUTES);
}

/** 国立天文台 暦計算室の東京の値（fixtures/naoj/2027.json から写した。null は「--:--」） */
const NAOJ_TOKYO: readonly { date: string; sunrise: string; sunset: string; moonrise: string | null; moonset: string | null }[] = [
  { date: '2027-01-01', sunrise: '06:50', sunset: '16:38', moonrise: '00:46', moonset: '11:44' },
  { date: '2027-01-10', sunrise: '06:51', sunset: '16:46', moonrise: '08:19', moonset: '18:55' },
  { date: '2027-01-16', sunrise: '06:50', sunset: '16:52', moonrise: '10:55', moonset: null },
  { date: '2027-01-17', sunrise: '06:50', sunset: '16:53', moonrise: '11:29', moonset: '01:00' },
  { date: '2027-01-29', sunrise: '06:44', sunset: '17:05', moonrise: null, moonset: '10:15' },
  { date: '2027-06-21', sunrise: '04:25', sunset: '19:00', moonrise: '20:50', moonset: '05:56' },
  { date: '2027-12-22', sunrise: '06:47', sunset: '16:32', moonrise: '01:06', moonset: '12:12' },
];

describe('findRiseSet', () => {
  it.each(NAOJ_TOKYO)('matches NAOJ Tokyo within 2 minutes on $date (4.1, 4.2, 4.3, 10.2)', (row) => {
    const day = valueOf(findRiseSet(row.date, TOKYO_OBSERVER, TOKYO));
    expect(day.date).toBe(row.date);
    expect(day.timeZone).toBe(TOKYO);
    expectNear(day.sun.rise, row.date, row.sunrise);
    expectNear(day.sun.set, row.date, row.sunset);
    if (row.moonrise === null) expect(day.moon.rise).toBeNull();
    else expectNear(day.moon.rise, row.date, row.moonrise);
    if (row.moonset === null) expect(day.moon.set).toBeNull();
    else expectNear(day.moon.set, row.date, row.moonset);
  });

  it('returns UTC ISO strings that fall on the requested local date (4.1)', () => {
    const day = valueOf(findRiseSet('2027-01-10', TOKYO_OBSERVER, TOKYO));
    for (const at of [day.sun.rise, day.sun.set, day.moon.rise, day.moon.set]) {
      expect(at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(zonedDate(new Date(at ?? ''), TOKYO)).toBe('2027-01-10');
    }
  });

  it('uses the day of the given time zone, not the observer longitude (4.1)', () => {
    const newYork: Observer = { latitude: 40.7128, longitude: -74.006, heightMeters: 0 };
    const zone = 'America/New_York';
    // 夏時間の始まりの日（23 時間の日）も、その日の中の時刻を返す
    for (const date of ['2027-01-10', '2027-03-14', '2027-11-07']) {
      const day = valueOf(findRiseSet(date, newYork, zone));
      expect(day.sun.rise).not.toBeNull();
      expect(day.sun.set).not.toBeNull();
      for (const at of [day.sun.rise, day.sun.set, day.moon.rise, day.moon.set]) {
        if (at !== null) expect(zonedDate(new Date(at), zone)).toBe(date);
      }
    }
  });

  it('reports whether each body is above the horizon at the start of the day', () => {
    // 2027-01-01：月の出 00:46 なので 0 時の月は地平線の下、太陽も下
    const jan1 = valueOf(findRiseSet('2027-01-01', TOKYO_OBSERVER, TOKYO));
    expect(jan1.sun.aboveHorizonAtStart).toBe(false);
    expect(jan1.moon.aboveHorizonAtStart).toBe(false);
    // 2027-01-17：前日の 10:55 に出た月が 01:00 に入るので、0 時の月は地平線の上
    const jan17 = valueOf(findRiseSet('2027-01-17', TOKYO_OBSERVER, TOKYO));
    expect(jan17.moon.aboveHorizonAtStart).toBe(true);
  });

  it('returns null sunrise and sunset under the midnight sun at 70°N (4.4)', () => {
    const north70: Observer = { latitude: 70, longitude: 25, heightMeters: 0 };
    const day = valueOf(findRiseSet('2027-06-21', north70, 'Europe/Oslo'));
    expect(day.sun).toEqual({ rise: null, set: null, aboveHorizonAtStart: true });
  });

  it('returns null sunrise and sunset in the polar night at 70°N (4.4)', () => {
    const north70: Observer = { latitude: 70, longitude: 25, heightMeters: 0 };
    const day = valueOf(findRiseSet('2027-12-22', north70, 'Europe/Oslo'));
    expect(day.sun).toEqual({ rise: null, set: null, aboveHorizonAtStart: false });
  });

  it('returns a later sunset for an elevated observer (dip of the horizon)', () => {
    const ground = valueOf(findRiseSet('2027-01-10', TOKYO_OBSERVER, TOKYO));
    const high = valueOf(findRiseSet('2027-01-10', { ...TOKYO_OBSERVER, heightMeters: 600 }, TOKYO));
    expect(Date.parse(high.sun.set ?? '')).toBeGreaterThan(Date.parse(ground.sun.set ?? ''));
    expect(Date.parse(high.sun.rise ?? '')).toBeLessThan(Date.parse(ground.sun.rise ?? ''));
  });

  it.each<[string, string, Observer, string]>([
    ['latitude above 90', '2027-01-10', { latitude: 90.5, longitude: 139.7, heightMeters: 0 }, TOKYO],
    ['latitude below -90', '2027-01-10', { latitude: -91, longitude: 139.7, heightMeters: 0 }, TOKYO],
    ['longitude above 180', '2027-01-10', { latitude: 35.6, longitude: 181, heightMeters: 0 }, TOKYO],
    ['longitude below -180', '2027-01-10', { latitude: 35.6, longitude: -180.1, heightMeters: 0 }, TOKYO],
    ['non-finite latitude', '2027-01-10', { latitude: Number.NaN, longitude: 139.7, heightMeters: 0 }, TOKYO],
    ['negative height', '2027-01-10', { latitude: 35.6, longitude: 139.7, heightMeters: -1 }, TOKYO],
    ['invalid time zone', '2027-01-10', TOKYO_OBSERVER, 'Mars/Olympus'],
    ['invalid date', '2027-02-30', TOKYO_OBSERVER, TOKYO],
  ])('returns invalid-input for %s (4.5)', (_label, date, observer, timeZone) => {
    const result: AstroResult<RiseSetDay> = findRiseSet(date, observer, timeZone);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('invalid-input');
  });

  it('accepts the boundary values of latitude and longitude (4.5)', () => {
    expect(findRiseSet('2027-06-21', { latitude: 90, longitude: 180, heightMeters: 0 }, 'UTC').ok).toBe(true);
    expect(findRiseSet('2027-06-21', { latitude: -90, longitude: -180, heightMeters: 0 }, 'UTC').ok).toBe(true);
  });
});

// 星図の昼間の判定（050 の design.md「AstroSky」）が日の出・日の入りと同じ定義を使うための書き出し
describe('sunHorizonAltitudeDeg', () => {
  /** 地表から見た太陽の中心の高度（度。大気差を含まない） */
  function sunCenterAltitude(at: Date, observer: Observer): number {
    const engine = new EngineObserver(observer.latitude, observer.longitude, observer.heightMeters);
    const ofDate = Equator(Body.Sun, at, engine, true, true);
    return Horizon(at, engine, ofDate.ra, ofDate.dec).altitude;
  }

  it.each(['2027-01-10', '2027-06-21'])('equals the sun center altitude at sunrise and sunset in Tokyo on %s within 0.01°', (date) => {
    const day = valueOf(findRiseSet(date, TOKYO_OBSERVER, TOKYO));
    for (const at of [day.sun.rise, day.sun.set]) {
      const time = new Date(at ?? '');
      expect(Math.abs(sunHorizonAltitudeDeg(time, TOKYO_OBSERVER) - sunCenterAltitude(time, TOKYO_OBSERVER))).toBeLessThanOrEqual(0.01);
    }
  });

  it('lies a little more than 35′ plus the solar semidiameter below the horizon at sea level', () => {
    const altitude = sunHorizonAltitudeDeg(new Date('2027-01-10T00:00:00Z'), TOKYO_OBSERVER);
    // 35′8″ + 視半径（およそ 16′）
    expect(altitude).toBeLessThan(-0.8);
    expect(altitude).toBeGreaterThan(-0.9);
  });
});
