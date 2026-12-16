// JPL Horizons の観測者の表を読む関数（050 の design.md「AstroSky」の Validation）の単体テスト (11.2)。ネットワークに出ない
import { describe, expect, it } from 'vitest';
import { parseHorizonsResult, toJulianDay } from './horizons-parse';

/** 2026-12-16 に Horizons API から取った応答の `result` の一部（東京の火星） */
const RESULT = `Atmos refraction: NO (AIRLESS)
************************************************************************************************
 Date__(UT)__HR:MN:SC.fff, , , R.A.___(ICRF), DEC____(ICRF), Azimuth_(a-app), Elevation_(a-app),
************************************************************************************************
$$SOE
 2019-Mar-20 12:00:00.000, ,m,  49.965536204,  19.224898243,   284.391703969,      13.269962075,
 2023-Feb-24 18:00:00.000, , ,  75.763460768,  25.258106659,   313.293321620,     -11.712478212,
$$EOE
************************************************************************************************`;

describe('parseHorizonsResult', () => {
  it('reads the time, the J2000 position and the airless azimuth and elevation of each row', () => {
    expect(parseHorizonsResult(RESULT)).toEqual([
      { at: '2019-03-20T12:00:00Z', raJ2000Deg: 49.965536204, decJ2000Deg: 19.224898243, azimuthDeg: 284.391703969, altitudeDeg: 13.269962075 },
      { at: '2023-02-24T18:00:00Z', raJ2000Deg: 75.763460768, decJ2000Deg: 25.258106659, azimuthDeg: 313.29332162, altitudeDeg: -11.712478212 },
    ]);
  });

  it('stops when the result has no table, quoting the Horizons message', () => {
    expect(() => parseHorizonsResult('No ephemeris for target "Mars" after A.D. 2500')).toThrow(/no ephemeris table.*No ephemeris for target/);
  });

  it('stops when a value is missing', () => {
    expect(() => parseHorizonsResult(RESULT.replace('284.391703969', ''))).toThrow(/Azimuth is not a number/);
    expect(() => parseHorizonsResult(RESULT.replace('2019-Mar-20', '2019-Xyz-20'))).toThrow(/unexpected time/);
  });
});

describe('toJulianDay', () => {
  it('writes the UT Julian day without rounding noise', () => {
    expect(toJulianDay(new Date('2019-03-20T12:00:00Z'))).toBe('2458563.0');
    expect(toJulianDay(new Date('2026-11-07T09:45:00Z'))).toBe('2461351.90625');
    expect(toJulianDay(new Date('2000-01-01T12:00:00Z'))).toBe('2451545.0');
  });
});
