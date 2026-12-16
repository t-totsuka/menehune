// 時刻と地点の空（design.md「AstroSky」）の単体テスト (7.4, 8.1, 8.4, 11.1)。
// 9 天体が固定の順で方位が [0, 360) にあること、行列が astronomy-engine の回転（RotateVector）と一致すること、
// 地点が範囲の外で invalid-input、ライブラリが計算できない時刻で not-computable になること、
// 昼間の判定が日の出・日の入り（findRiseSet）と同じ定義であることを確かめる
import { MakeTime, Observer as EngineObserver, RotateVector, Rotation_EQJ_HOR, Vector } from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { PLANETS, TOKYO_OBSERVER, type Observer, type SkySnapshot } from './contract';
import type { AstroResult } from './result';
import { findRiseSet } from './rise-set';
import { computeSky } from './sky';

const MINUTE_MS = 60_000;

function valueOf<T>(result: AstroResult<T>): T {
  if (!result.ok) throw new Error(`unexpected error: ${result.error.detail}`);
  return result.value;
}

function skyAt(iso: string, observer: Observer = TOKYO_OBSERVER): SkySnapshot {
  return valueOf(computeSky(new Date(iso), observer));
}

/** 行優先の行列を掛ける */
function multiply(m: SkySnapshot['eqjToHor'], [x, y, z]: readonly [number, number, number]): [number, number, number] {
  return [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
}

const SYDNEY: Observer = { latitude: -33.8688, longitude: 151.2093, heightMeters: 0 };
const REYKJAVIK: Observer = { latitude: 64.1466, longitude: -21.9426, heightMeters: 0 };

describe('computeSky', () => {
  it('returns the sun, the moon and Mercury to Neptune in a fixed order (7.4)', () => {
    const sky = skyAt('2027-01-10T12:00:00Z');
    expect(sky.bodies.map((b) => b.id)).toEqual(['sun', 'moon', ...PLANETS]);
  });

  it.each([
    ['2027-01-10T12:00:00Z', TOKYO_OBSERVER],
    ['2026-06-21T03:30:00Z', SYDNEY],
    ['2031-12-01T18:45:00Z', REYKJAVIK],
    ['2027-03-20T00:00:00Z', { latitude: 90, longitude: 0, heightMeters: 0 }],
    ['2027-09-23T00:00:00Z', { latitude: -90, longitude: 180, heightMeters: 0 }],
  ] as const)('keeps the azimuth in [0, 360) and the altitude in [-90, 90] at %s', (iso, observer) => {
    for (const body of skyAt(iso, observer).bodies) {
      expect(body.azimuthDeg, body.id).toBeGreaterThanOrEqual(0);
      expect(body.azimuthDeg, body.id).toBeLessThan(360);
      expect(Math.abs(body.altitudeDeg), body.id).toBeLessThanOrEqual(90);
    }
  });

  it('writes the time in UTC ISO 8601 to the second', () => {
    expect(skyAt('2027-01-10T12:34:56.789Z').at).toBe('2027-01-10T12:34:56Z');
  });

  it('returns the matrix that rotates like astronomy-engine Rotation_EQJ_HOR, row-major (11.1)', () => {
    const at = new Date('2027-01-10T12:00:00Z');
    const sky = skyAt(at.toISOString(), SYDNEY);
    const rotation = Rotation_EQJ_HOR(at, new EngineObserver(SYDNEY.latitude, SYDNEY.longitude, 0));
    for (const v of [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [0.3, -0.5, 0.812404],
    ] as const) {
      const expected = RotateVector(rotation, new Vector(v[0], v[1], v[2], MakeTime(at)));
      const actual = multiply(sky.eqjToHor, v);
      expect(actual[0]).toBeCloseTo(expected.x, 12);
      expect(actual[1]).toBeCloseTo(expected.y, 12);
      expect(actual[2]).toBeCloseTo(expected.z, 12);
    }
  });

  it('turns the celestial north pole to the altitude of the latitude, toward the north (11.1)', () => {
    const [x, y, z] = multiply(skyAt('2027-01-10T12:00:00Z').eqjToHor, [0, 0, 1]);
    // 地平座標は x が北、y が西、z が天頂。歳差（2000 年から 27 年で約 0.38°）の分だけ天の北極からずれる
    expect((Math.asin(z) * 180) / Math.PI).toBeCloseTo(TOKYO_OBSERVER.latitude, 0);
    expect(x).toBeGreaterThan(0);
    expect(Math.abs(y)).toBeLessThan(0.01);
  });

  it.each([
    ['latitude above 90', { latitude: 90.01, longitude: 0, heightMeters: 0 }],
    ['latitude below -90', { latitude: -91, longitude: 0, heightMeters: 0 }],
    ['longitude above 180', { latitude: 0, longitude: 180.5, heightMeters: 0 }],
    ['longitude below -180', { latitude: 0, longitude: -181, heightMeters: 0 }],
    ['latitude that is not a number', { latitude: Number.NaN, longitude: 0, heightMeters: 0 }],
    ['negative height', { latitude: 0, longitude: 0, heightMeters: -1 }],
  ])('returns invalid-input for a %s', (_, observer) => {
    const result = computeSky(new Date('2027-01-10T12:00:00Z'), observer);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('invalid-input');
  });

  it('returns not-computable when the library cannot compute the time', () => {
    const result = computeSky(new Date(Number.NaN), TOKYO_OBSERVER);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('not-computable');
  });

  it.each([
    ['Tokyo', '2027-01-10', 'Asia/Tokyo', TOKYO_OBSERVER],
    ['Sydney', '2026-06-21', 'Australia/Sydney', SYDNEY],
  ] as const)('is not daytime 1 minute before sunrise and is daytime 1 minute after, in %s (8.1)', (_, date, timeZone, observer) => {
    const { sun } = valueOf(findRiseSet(date, observer, timeZone));
    const rise = Date.parse(sun.rise ?? '');
    const set = Date.parse(sun.set ?? '');
    expect(valueOf(computeSky(new Date(rise - MINUTE_MS), observer)).daytime).toBe(false);
    expect(valueOf(computeSky(new Date(rise + MINUTE_MS), observer)).daytime).toBe(true);
    expect(valueOf(computeSky(new Date(set - MINUTE_MS), observer)).daytime).toBe(true);
    expect(valueOf(computeSky(new Date(set + MINUTE_MS), observer)).daytime).toBe(false);
  });

  it('uses the sunrise altitude, not the geometric horizon: daytime while the sun center is just below 0° (8.1)', () => {
    const { sun } = valueOf(findRiseSet('2027-01-10', TOKYO_OBSERVER, 'Asia/Tokyo'));
    // 日の出の 30 秒後：太陽の中心は地平線（0°）の下だが、出没の高度（約 −0.85°）より上
    const sky = valueOf(computeSky(new Date(Date.parse(sun.rise ?? '') + 30_000), TOKYO_OBSERVER));
    const sunBody = sky.bodies[0];
    expect(sunBody?.altitudeDeg).toBeLessThan(0);
    expect(sky.daytime).toBe(true);
  });
});
