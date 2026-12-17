// 時刻と地点の空（computeSky）を、独立した資料 JPL Horizons の値（fixtures/horizons/sky.json）と照合する
// （050 の design.md「AstroSky」の Validation、要件 11.2）。fixture だけを読み、ネットワークに出ない。
// (a) 太陽、月、惑星の高度と方位が、Horizons の大気差なしの値と 0.5 度以内
// (b) 惑星の J2000 の位置に回転の行列を掛けた方向が、Horizons の高度と方位と 0.5 度以内（恒星の変換の照合）
// (c) 北極星の高度が緯度と 1 度以内
// 方位は高度 85 度以上で不安定なので比べない。fixture の取り直しは scripts/fetch-horizons-fixtures.ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { HorizonsFixture } from '../scripts/horizons-parse';
import { PLANETS, VERIFIED_YEAR_RANGE, type BodyId, type Observer, type SkySnapshot } from './contract';
import { computeSky } from './sky';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/horizons/sky.json', import.meta.url), 'utf8')) as HorizonsFixture;

/** 要件 11.2 の許容（度） */
const TOLERANCE_DEG = 0.5;
/** これより高い天体は方位を比べない（度） */
const AZIMUTH_MAX_ALTITUDE_DEG = 85;
const DEG = Math.PI / 180;
/** 北極星（HR 424）の J2000 の赤経と赤緯（BSC5） */
const POLARIS = { raDeg: (2 + 31 / 60 + 48.7 / 3600) * 15, decDeg: 89 + 15 / 60 + 51 / 3600 };

function observerOf(siteId: string): Observer {
  const site = fixture.sites.find((s) => s.id === siteId);
  if (site === undefined) throw new Error(`unknown site ${siteId}`);
  return { latitude: site.latitude, longitude: site.longitude, heightMeters: site.heightMeters };
}

const skies = new Map<string, SkySnapshot>();
function skyOf(siteId: string, at: string): SkySnapshot {
  const key = `${siteId} ${at}`;
  const cached = skies.get(key);
  if (cached !== undefined) return cached;
  const result = computeSky(new Date(at), observerOf(siteId));
  if (!result.ok) throw new Error(`computeSky failed: ${result.error.detail}`);
  skies.set(key, result.value);
  return result.value;
}

/** 方位の差（度。0〜180） */
function azimuthDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** J2000 の赤経と赤緯（度）を、行列で高度と方位（度）にする。地平座標は x が北、y が西、z が天頂 */
function toHorizontal(m: SkySnapshot['eqjToHor'], raDeg: number, decDeg: number): { altitudeDeg: number; azimuthDeg: number } {
  const v = [Math.cos(decDeg * DEG) * Math.cos(raDeg * DEG), Math.cos(decDeg * DEG) * Math.sin(raDeg * DEG), Math.sin(decDeg * DEG)] as const;
  const x = m[0] * v[0] + m[1] * v[1] + m[2] * v[2];
  const y = m[3] * v[0] + m[4] * v[1] + m[5] * v[2];
  const z = m[6] * v[0] + m[7] * v[1] + m[8] * v[2];
  const azimuth = Math.atan2(-y, x) / DEG;
  return { altitudeDeg: Math.asin(Math.max(-1, Math.min(1, z))) / DEG, azimuthDeg: azimuth < 0 ? azimuth + 360 : azimuth };
}

const cases = fixture.series.flatMap(({ site, body, rows }) => rows.map((row) => ({ site, body: body as BodyId, row })));

describe('JPL Horizons fixture', () => {
  it('covers Tokyo and a southern site, 4 times in the verified years, and the 9 bodies (11.2)', () => {
    expect(fixture.settings.APPARENT).toBe("'AIRLESS'");
    expect(fixture.sites.map((s) => s.id)).toContain('tokyo');
    expect(fixture.sites.some((s) => s.latitude < 0)).toBe(true);
    expect(fixture.times).toHaveLength(4);
    for (const at of fixture.times) {
      const year = new Date(at).getUTCFullYear();
      expect(year >= VERIFIED_YEAR_RANGE.from && year <= VERIFIED_YEAR_RANGE.to, at).toBe(true);
    }
    for (const site of fixture.sites) {
      const bodies = fixture.series.filter((s) => s.site === site.id).map((s) => s.body);
      expect(bodies.sort()).toEqual(['sun', 'moon', ...PLANETS].sort());
    }
    expect(cases).toHaveLength(fixture.sites.length * 9 * 4);
  });
});

describe('computeSky against JPL Horizons (11.2)', () => {
  it.each(cases)('$body at $site, $row.at: altitude and azimuth within 0.5°', ({ site, body, row }) => {
    const computed = skyOf(site, row.at).bodies.find((b) => b.id === body);
    expect(computed).toBeDefined();
    expect(Math.abs((computed?.altitudeDeg ?? NaN) - row.altitudeDeg)).toBeLessThanOrEqual(TOLERANCE_DEG);
    if (row.altitudeDeg < AZIMUTH_MAX_ALTITUDE_DEG) {
      expect(azimuthDiff(computed?.azimuthDeg ?? NaN, row.azimuthDeg)).toBeLessThanOrEqual(TOLERANCE_DEG);
    }
  });

  it.each(cases.filter((c) => (PLANETS as readonly string[]).includes(c.body)))(
    '$body at $site, $row.at: the J2000 position turned by the matrix is within 0.5° (11.1, 11.2)',
    ({ site, row }) => {
      const turned = toHorizontal(skyOf(site, row.at).eqjToHor, row.raJ2000Deg, row.decJ2000Deg);
      expect(Math.abs(turned.altitudeDeg - row.altitudeDeg)).toBeLessThanOrEqual(TOLERANCE_DEG);
      if (row.altitudeDeg < AZIMUTH_MAX_ALTITUDE_DEG) {
        expect(azimuthDiff(turned.azimuthDeg, row.azimuthDeg)).toBeLessThanOrEqual(TOLERANCE_DEG);
      }
    },
  );

  it.each(fixture.sites.flatMap((site) => fixture.times.map((at) => ({ site: site.id, latitude: site.latitude, at }))))(
    'puts Polaris at the altitude of the latitude within 1° at $site, $at',
    ({ site, latitude, at }) => {
      const { altitudeDeg } = toHorizontal(skyOf(site, at).eqjToHor, POLARIS.raDeg, POLARIS.decDeg);
      expect(Math.abs(altitudeDeg - latitude)).toBeLessThanOrEqual(1);
    },
  );
});
