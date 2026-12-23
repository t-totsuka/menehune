// 公開位置を作る計算（design.md「PublicLocationRules」）を確かめる。純粋な関数なので DB は使わない
// (3.2, 3.3, 3.4, 3.7, 3.8, 4.2, 4.4)
import { FUZZ_RADIUS_METERS, type LatLon, type LocationPrecision } from '@menehune/shared';
import { describe, expect, it } from 'vitest';
import {
  EARTH_RADIUS_METERS,
  distanceMeters,
  fuzzedCenter,
  memberFuzzKey,
  offsetPoint,
  publicPointOf,
  toPublicLocation,
  weatherGridOf,
} from './public-location';
import type { Resolution } from './resolution';

const SECRET = 'test-location-fuzz-secret-0123456789abcdef';
const MEMBER_IDS = Array.from({ length: 12 }, (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
const KEYS = MEMBER_IDS.map((id) => memberFuzzKey(SECRET, id));
const KEY = KEYS[0]!;

/** テストの側の haversine（実装とは別に書く） */
function haversine(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 決まった種から作る擬似乱数（テストの再現のため） */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** 確かめる地点：赤道、北緯 60 度、北緯 85 度以上と極、南の高緯度、経度 ±180 の近く、日本 */
function samplePoints(): LatLon[] {
  const random = seeded(42);
  const bases: LatLon[] = [
    { latitude: 0, longitude: 0 },
    { latitude: 0, longitude: 179.9999 },
    { latitude: 0, longitude: -180 },
    { latitude: 0, longitude: 180 },
    { latitude: 60, longitude: 10 },
    { latitude: 60, longitude: -179.995 },
    { latitude: 85, longitude: 30 },
    { latitude: 86.5, longitude: 179.99 },
    { latitude: 89.999, longitude: -45 },
    { latitude: 90, longitude: 0 },
    { latitude: -90, longitude: 0 },
    { latitude: -85.2, longitude: -179.98 },
    { latitude: 35.681236, longitude: 139.767125 },
    { latitude: -33.8688, longitude: 151.2093 },
  ];
  const points: LatLon[] = [];
  for (const base of bases) {
    points.push(base);
    for (let n = 0; n < 15; n += 1) {
      const latitude = Math.max(-90, Math.min(90, base.latitude + (random() - 0.5) * 0.05));
      let longitude = base.longitude + (random() - 0.5) * 0.05;
      if (longitude >= 180) longitude -= 360;
      if (longitude < -180) longitude += 360;
      points.push({ latitude, longitude });
    }
  }
  return points;
}

const DOMESTIC: Extract<Resolution, { kind: 'domestic' }> = {
  kind: 'domestic',
  municipality: { code: '13101', name: '千代田区', point: { latitude: 35.69385, longitude: 139.75355 } },
  prefecture: { code: '13', name: '東京都', point: { latitude: 35.68944, longitude: 139.69167 } },
  country: { code: 'JP', ja: '日本', en: 'Japan' },
};
const ABROAD: Extract<Resolution, { kind: 'abroad' }> = {
  kind: 'abroad',
  country: { code: 'KR', ja: '大韓民国', en: 'Republic of Korea' },
};
const TOKYO_STATION: LatLon = { latitude: 35.681236, longitude: 139.767125 };
const SEOUL: LatLon = { latitude: 37.5665, longitude: 126.978 };

describe('memberFuzzKey', () => {
  it('同じ鍵と会員なら同じ、会員か鍵が違えば違う 32 バイトの値', () => {
    const a = memberFuzzKey(SECRET, MEMBER_IDS[0]!);
    expect(a).toHaveLength(32);
    expect(Buffer.from(memberFuzzKey(SECRET, MEMBER_IDS[0]!)).equals(Buffer.from(a))).toBe(true);
    expect(Buffer.from(memberFuzzKey(SECRET, MEMBER_IDS[1]!)).equals(Buffer.from(a))).toBe(false);
    expect(Buffer.from(memberFuzzKey(`${SECRET}x`, MEMBER_IDS[0]!)).equals(Buffer.from(a))).toBe(false);
  });
});

describe('offsetPoint と distanceMeters（同じ球の上で計算する）', () => {
  it('方位に沿って進んだ距離が、そのまま距離として測れる', () => {
    for (const from of [
      { latitude: 0, longitude: 0 },
      { latitude: 60, longitude: 10 },
      { latitude: 88, longitude: 179.99 },
      { latitude: -45, longitude: -179.999 },
    ]) {
      for (const bearing of [0, Math.PI / 3, Math.PI, (3 * Math.PI) / 2]) {
        for (const meters of [100, 250, 999]) {
          const to = offsetPoint(from, bearing, meters);
          expect(distanceMeters(from, to)).toBeCloseTo(meters, 6);
          expect(haversine(from, to)).toBeCloseTo(meters, 6);
          expect(to.longitude).toBeGreaterThanOrEqual(-180);
          expect(to.longitude).toBeLessThan(180);
        }
      }
    }
  });
});

describe('fuzzedCenter', () => {
  it('多数の地点と鍵で、中心と地点の距離が 1000 m 未満（3.3）', () => {
    const points = samplePoints();
    let checked = 0;
    for (const key of KEYS) {
      for (const point of points) {
        const center = fuzzedCenter(point, key);
        const d = haversine(point, center);
        expect(d, JSON.stringify({ point, center })).toBeGreaterThanOrEqual(0);
        expect(d, JSON.stringify({ point, center })).toBeLessThan(FUZZ_RADIUS_METERS);
        expect(center.latitude).toBeGreaterThanOrEqual(-90);
        expect(center.latitude).toBeLessThanOrEqual(90);
        expect(center.longitude).toBeGreaterThanOrEqual(-180);
        expect(center.longitude).toBeLessThan(180);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(2000);
  });

  it('中心は小数 5 桁に丸め、-0 を返さない', () => {
    for (const point of samplePoints().slice(0, 50)) {
      const center = fuzzedCenter(point, KEY);
      expect(Number(center.latitude.toFixed(5))).toBe(center.latitude);
      expect(Number(center.longitude.toFixed(5))).toBe(center.longitude);
      expect(Object.is(center.latitude, -0)).toBe(false);
      expect(Object.is(center.longitude, -0)).toBe(false);
    }
  });

  it('同じ地点で何度呼んでも同じ（3.4）', () => {
    const first = fuzzedCenter(TOKYO_STATION, KEY);
    for (let n = 0; n < 5; n += 1) expect(fuzzedCenter(TOKYO_STATION, KEY)).toEqual(first);
    // 鍵を作り直しても同じ
    expect(fuzzedCenter(TOKYO_STATION, memberFuzzKey(SECRET, MEMBER_IDS[0]!))).toEqual(first);
  });

  it('同じ会員の近い地点（同じセル）は同じ中心になる（平均で地点に近づかない）', () => {
    const random = seeded(7);
    let sameCount = 0;
    for (let n = 0; n < 200; n += 1) {
      const a: LatLon = { latitude: 35.68 + random() * 0.02, longitude: 139.76 + random() * 0.02 };
      // 数 m だけずれた点（GPS のぶれ）
      const b: LatLon = { latitude: a.latitude + 0.00002, longitude: a.longitude - 0.00002 };
      const ca = fuzzedCenter(a, KEY);
      const cb = fuzzedCenter(b, KEY);
      if (ca.latitude === cb.latitude && ca.longitude === cb.longitude) sameCount += 1;
      else {
        // 違う中心になるのは、セルの境をまたいだときだけ（約 1 km の格子なので、2 点の差は 1 km 程度まで）
        expect(haversine(ca, cb)).toBeLessThan(2000);
      }
    }
    // 境をまたぐのは稀（数 m のずれ / 約 1 km のセル）
    expect(sameCount).toBeGreaterThan(190);
  });

  it('中心は地点から計算しない：中心のすぐそば（同じセル）の点も、すべて同じ中心になる（押し出さない。3.3）', () => {
    // 中心はセルの中心から 250 m 以内にあり、セルは約 1 km 四方なので、中心から 200 m 以内の点は同じセルにある
    const bases: LatLon[] = [
      TOKYO_STATION,
      { latitude: 0, longitude: 0 },
      { latitude: 60, longitude: 10 },
      { latitude: -33.8688, longitude: 151.2093 },
    ];
    let checked = 0;
    for (const key of KEYS) {
      for (const base of bases) {
        const center = fuzzedCenter(base, key);
        for (const meters of [0, 1, 5, 20, 50, 99, 150, 200]) {
          for (const bearing of [0, Math.PI / 4, Math.PI, (5 * Math.PI) / 3]) {
            const point = offsetPoint(center, bearing, meters);
            expect(fuzzedCenter(point, key), JSON.stringify({ point, meters })).toEqual(center);
            checked += 1;
          }
        }
      }
    }
    expect(checked).toBe(KEYS.length * bases.length * 8 * 4);
  });

  it('数百 m 離れた点も、同じセルにあれば同じ中心になる', () => {
    const center = fuzzedCenter(TOKYO_STATION, KEY);
    const nearby: LatLon[] = [];
    for (const bearing of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
      nearby.push(offsetPoint(TOKYO_STATION, bearing, 300));
    }
    const shared = nearby.filter((p) => {
      const c = fuzzedCenter(p, KEY);
      return c.latitude === center.latitude && c.longitude === center.longitude;
    });
    expect(shared.length).toBeGreaterThan(0);
  });

  it('別の会員では別の中心になる', () => {
    const centers = KEYS.map((key) => fuzzedCenter(TOKYO_STATION, key));
    const unique = new Set(centers.map((c) => `${c.latitude},${c.longitude}`));
    expect(unique.size).toBe(KEYS.length);
  });

  it('経度 180 と -180 は同じ地点として扱う', () => {
    expect(fuzzedCenter({ latitude: 10, longitude: 180 }, KEY)).toEqual(
      fuzzedCenter({ latitude: 10, longitude: -180 }, KEY),
    );
  });
});

describe('toPublicLocation', () => {
  const base = { exact: TOKYO_STATION, key: KEY, timeZone: 'Asia/Tokyo' } as const;
  const domesticPlace = {
    country: { code: 'JP', ja: '日本', en: 'Japan' },
    prefecture: { code: '13', ja: '東京都' },
    municipality: '千代田区',
  };

  it('正確な地点：地点をそのまま公開位置にする（3.2）', () => {
    expect(toPublicLocation({ ...base, chosen: 'exact', resolution: DOMESTIC })).toEqual({
      effective: 'exact',
      point: TOKYO_STATION,
      place: domesticPlace,
      domestic: true,
      timeZone: 'Asia/Tokyo',
    });
  });

  it('約 1 km：ずらした中心と半径 1000 m（3.3）', () => {
    expect(toPublicLocation({ ...base, chosen: 'fuzzed-1km', resolution: DOMESTIC })).toEqual({
      effective: 'fuzzed-1km',
      center: fuzzedCenter(TOKYO_STATION, KEY),
      radiusMeters: 1000,
      place: domesticPlace,
      domestic: true,
      timeZone: 'Asia/Tokyo',
    });
  });

  it('国内の市区町村：区域のコードと代表点、時刻帯は Asia/Tokyo（3.5）', () => {
    expect(
      toPublicLocation({ ...base, timeZone: 'Asia/Seoul', chosen: 'municipality', resolution: DOMESTIC }),
    ).toEqual({
      effective: 'municipality',
      areaCode: '13101',
      point: DOMESTIC.municipality.point,
      place: domesticPlace,
      domestic: true,
      timeZone: 'Asia/Tokyo',
    });
  });

  it('国内の都道府県：区域のコードと代表点、地名に市区町村を含めない（3.6、3.8）', () => {
    expect(toPublicLocation({ ...base, chosen: 'prefecture', resolution: DOMESTIC })).toEqual({
      effective: 'prefecture',
      areaCode: '13',
      point: DOMESTIC.prefecture.point,
      place: { ...domesticPlace, municipality: null },
      domestic: true,
      timeZone: 'Asia/Tokyo',
    });
  });

  it('国内の国：国のコードと国名だけ（3.7、3.8）', () => {
    expect(toPublicLocation({ ...base, chosen: 'country', resolution: DOMESTIC })).toEqual({
      effective: 'country',
      countryCode: 'JP',
      place: { country: domesticPlace.country, prefecture: null, municipality: null },
      domestic: true,
    });
  });

  it.each<LocationPrecision>(['municipality', 'prefecture', 'country'])(
    '国外で %s を選ぶと国になる（3.7、3.8）',
    (chosen) => {
      expect(toPublicLocation({ exact: SEOUL, key: KEY, timeZone: 'Asia/Seoul', chosen, resolution: ABROAD })).toEqual({
        effective: 'country',
        countryCode: 'KR',
        place: { country: ABROAD.country, prefecture: null, municipality: null },
        domestic: false,
      });
    },
  );

  it('国外の正確な地点と約 1 km：地名は国名だけ、時刻帯は渡された値（3.8）', () => {
    const exact = toPublicLocation({ exact: SEOUL, key: KEY, timeZone: 'Asia/Seoul', chosen: 'exact', resolution: ABROAD });
    expect(exact).toEqual({
      effective: 'exact',
      point: SEOUL,
      place: { country: ABROAD.country, prefecture: null, municipality: null },
      domestic: false,
      timeZone: 'Asia/Seoul',
    });
    const fuzzed = toPublicLocation({
      exact: SEOUL,
      key: KEY,
      timeZone: 'Asia/Seoul',
      chosen: 'fuzzed-1km',
      resolution: ABROAD,
    });
    expect(fuzzed).toEqual({
      effective: 'fuzzed-1km',
      center: fuzzedCenter(SEOUL, KEY),
      radiusMeters: 1000,
      place: { country: ABROAD.country, prefecture: null, municipality: null },
      domestic: false,
      timeZone: 'Asia/Seoul',
    });
  });

  it('精度だけを変えても、約 1 km の中心は同じ（2.6、3.4）', () => {
    const first = toPublicLocation({ ...base, chosen: 'fuzzed-1km', resolution: DOMESTIC });
    toPublicLocation({ ...base, chosen: 'exact', resolution: DOMESTIC });
    const again = toPublicLocation({ ...base, chosen: 'fuzzed-1km', resolution: DOMESTIC });
    expect(again).toEqual(first);
  });
});

describe('publicPointOf', () => {
  it('公開位置の点を返し、国では null（4.2）', () => {
    const exact = toPublicLocation({ exact: TOKYO_STATION, key: KEY, timeZone: 'Asia/Tokyo', chosen: 'exact', resolution: DOMESTIC });
    expect(publicPointOf(exact)).toEqual(TOKYO_STATION);
    const fuzzed = toPublicLocation({ exact: TOKYO_STATION, key: KEY, timeZone: 'Asia/Tokyo', chosen: 'fuzzed-1km', resolution: DOMESTIC });
    expect(publicPointOf(fuzzed)).toEqual(fuzzedCenter(TOKYO_STATION, KEY));
    const municipality = toPublicLocation({ exact: TOKYO_STATION, key: KEY, timeZone: 'Asia/Tokyo', chosen: 'municipality', resolution: DOMESTIC });
    expect(publicPointOf(municipality)).toEqual(DOMESTIC.municipality.point);
    const prefecture = toPublicLocation({ exact: TOKYO_STATION, key: KEY, timeZone: 'Asia/Tokyo', chosen: 'prefecture', resolution: DOMESTIC });
    expect(publicPointOf(prefecture)).toEqual(DOMESTIC.prefecture.point);
    const country = toPublicLocation({ exact: TOKYO_STATION, key: KEY, timeZone: 'Asia/Tokyo', chosen: 'country', resolution: DOMESTIC });
    expect(publicPointOf(country)).toBeNull();
  });
});

describe('weatherGridOf', () => {
  it('0.05° の格子に丸める（4.4）', () => {
    expect(weatherGridOf({ latitude: 35.681236, longitude: 139.767125 })).toEqual({ latitude: 35.7, longitude: 139.75 });
    expect(weatherGridOf({ latitude: 35.674, longitude: 139.776 })).toEqual({ latitude: 35.65, longitude: 139.8 });
    expect(weatherGridOf({ latitude: 0.01, longitude: 0.02 })).toEqual({ latitude: 0, longitude: 0 });
  });

  it('負の座標も丸め、-0 を返さない', () => {
    expect(weatherGridOf({ latitude: -33.8688, longitude: -151.2093 })).toEqual({ latitude: -33.85, longitude: -151.2 });
    expect(weatherGridOf({ latitude: -0.01, longitude: -0.02 })).toEqual({ latitude: 0, longitude: 0 });
    const zero = weatherGridOf({ latitude: -0.01, longitude: -0.02 });
    expect(Object.is(zero.latitude, -0)).toBe(false);
    expect(Object.is(zero.longitude, -0)).toBe(false);
  });

  it('値は 0.05 の倍数（100 倍すると 5 の倍数の整数）', () => {
    const random = seeded(3);
    for (let n = 0; n < 500; n += 1) {
      const grid = weatherGridOf({ latitude: random() * 180 - 90, longitude: random() * 360 - 180 });
      for (const value of [grid.latitude, grid.longitude]) {
        const e2 = value * 100;
        expect(Math.abs(e2 - Math.round(e2))).toBeLessThan(1e-9);
        expect(Math.abs(Math.round(e2) % 5)).toBe(0);
      }
      expect(grid.longitude).toBeGreaterThanOrEqual(-180);
      expect(grid.longitude).toBeLessThan(180);
    }
  });

  it('経度 180 に丸まる点は -180 にする', () => {
    expect(weatherGridOf({ latitude: 10, longitude: 179.99 })).toEqual({ latitude: 10, longitude: -180 });
  });
});
