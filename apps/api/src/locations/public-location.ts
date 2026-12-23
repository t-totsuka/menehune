// 公開位置を作る純粋な計算（design.md「PublicLocationRules」）(3.2, 3.3, 3.4, 3.7, 3.8, 4.2, 4.4)。
// DB と I/O を持たない。地点、選んだ精度、区域の判定、会員の鍵、時刻帯から、ほかの人に見せる位置を作る。
// 規則：
//   - 「約 1 km」の中心は、会員ごとの鍵（HMAC-SHA256(LOCATION_FUZZ_SECRET, memberId)）で原点をずらした約 1 km の格子と、
//     セルごとに鍵で決まる 250 m 以内の揺らしで決める（research.md「Decision: 公開位置の作り方」）。
//     中心は（会員、地点のセル）だけで決まり、地点から計算しない（3.3）。同じ地点なら何度計算しても同じ（3.4）。
//     地点からの押し出し（100 m 未満なら離す）は置かない。押し出した中心と、同じセルのほかの投稿で見える元の中心を
//     並べると、地点がわかってしまうため（design.md「PublicLocationRules」）
//   - 国外で「市区町村」「都道府県」を選んだら「国」にする（effectivePrecision、3.7）
//   - 距離と方位の計算は、すべて半径 EARTH_RADIUS_METERS の球の上で行う
// 不変条件：「約 1 km」の中心と地点の距離は 1000 m 未満（小数 5 桁に丸めたあとでも）。中心が偶然地点の近くに来ることはある
// 鍵（サーバの鍵、会員の鍵）はログに出さない。このファイルは鍵を外に書き出さない
import { createHmac } from 'node:crypto';
import {
  effectivePrecision,
  FUZZ_RADIUS_METERS,
  WEATHER_GRID_DEGREES,
  type LatLon,
  type LocationPrecision,
  type PlaceName,
  type PublicLocation,
} from '@menehune/shared';
import type { Resolution } from './resolution';

/** 会員ごとのずらしの鍵。HMAC-SHA256(LOCATION_FUZZ_SECRET, memberId)。表には保存しない */
export type MemberFuzzKey = Uint8Array & { readonly __brand: 'MemberFuzzKey' };

/** 距離と方位の計算に使う球の半径（地球の平均半径） */
export const EARTH_RADIUS_METERS = 6_371_008.8;

/** 格子の南北の幅（度）。約 1 km */
const CELL_DEGREES = 1000 / 111_320;
/** 東西の幅を広げる上限の緯度。これより極に近い行は cos 85° で割る */
const MAX_WIDENING_COS = Math.cos((85 * Math.PI) / 180);
/** セルの中の揺らしの最大の距離 */
const JITTER_METERS = 250;
/** 公開位置の小数の桁数 */
const PUBLIC_DECIMALS = 5;

const RAD = Math.PI / 180;

export function memberFuzzKey(secret: string, memberId: string): MemberFuzzKey {
  return new Uint8Array(createHmac('sha256', secret).update(memberId).digest()) as MemberFuzzKey;
}

/** 経度を [-180, 180) に戻す。範囲の中の値は（丸めた値の桁を崩さないよう）そのまま返す */
function normalizeLongitude(longitude: number): number {
  if (longitude >= -180 && longitude < 180) return longitude === 0 ? 0 : longitude; // -0 を返さない
  const wrapped = ((((longitude + 180) % 360) + 360) % 360) - 180;
  return wrapped === 0 ? 0 : wrapped;
}

/** 小数 digits 桁に丸める（-0 を返さない） */
function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

/** バイト列の offset から 4 バイトを [0, 1) の値にする */
function unitFrom(bytes: Uint8Array, offset: number): number {
  const value = ((bytes[offset]! << 24) | (bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!) >>> 0;
  return value / 2 ** 32;
}

/** 2 点の大円の距離（m、haversine） */
export function distanceMeters(a: LatLon, b: LatLon): number {
  const dLat = (b.latitude - a.latitude) * RAD;
  const dLon = (b.longitude - a.longitude) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * RAD) * Math.cos(b.latitude * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * from から方位 bearing（ラジアン、北から時計回り）に meters だけ大円に沿って進んだ点。経度は [-180, 180) に戻す。
 * from の緯度が 90 をわずかに超えても（極の行のセルの中心）、球の上の同じ点として正しく計算できる
 */
export function offsetPoint(from: LatLon, bearing: number, meters: number): LatLon {
  const δ = meters / EARTH_RADIUS_METERS;
  const φ1 = from.latitude * RAD;
  const λ1 = from.longitude * RAD;
  const sinφ2 = Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(bearing);
  const φ2 = Math.asin(Math.max(-1, Math.min(1, sinφ2)));
  const λ2 = λ1 + Math.atan2(Math.sin(bearing) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * sinφ2);
  return { latitude: φ2 / RAD, longitude: normalizeLongitude(λ2 / RAD) };
}

/** 小数 5 桁に丸め、経度を [-180, 180) に戻す */
function toPublicPrecision(point: LatLon): LatLon {
  return {
    latitude: roundTo(point.latitude, PUBLIC_DECIMALS),
    longitude: normalizeLongitude(roundTo(point.longitude, PUBLIC_DECIMALS)),
  };
}

/** 「約 1 km」の円の中心。地点のセルと会員の鍵だけで決まる（3.3、3.4）。結果は小数 5 桁に丸める */
export function fuzzedCenter(exact: LatLon, key: MemberFuzzKey): LatLon {
  // 経度 180 と -180 は同じ地点なので、同じセルに入れる
  const point: LatLon = { latitude: exact.latitude, longitude: normalizeLongitude(exact.longitude) };

  // 1. 格子：鍵の先頭 2 × 4 バイトで原点をずらす
  const a = unitFrom(key, 0);
  const b = unitFrom(key, 4);
  const row = Math.floor((point.latitude - a * CELL_DEGREES) / CELL_DEGREES);
  const rowLatitude = (a + row + 0.5) * CELL_DEGREES;
  const width = CELL_DEGREES / Math.max(Math.cos(rowLatitude * RAD), MAX_WIDENING_COS);
  const column = Math.floor((point.longitude - b * width) / width);
  const cellCenter: LatLon = { latitude: rowLatitude, longitude: (b + column + 0.5) * width };

  // 2. セルの中の揺らし：HMAC(key, "i:j") から一様な方位と 250 m × √u の距離
  const jitter = createHmac('sha256', key).update(`${row}:${column}`).digest();
  const bearing = 2 * Math.PI * unitFrom(jitter, 0);
  const jitterMeters = JITTER_METERS * Math.sqrt(unitFrom(jitter, 4));
  const center = offsetPoint(cellCenter, bearing, jitterMeters);

  // 3. 経度を [-180, 180) に戻し、小数 5 桁に丸める
  return toPublicPrecision(center);
}

/** 区域の判定から地名の材料を作る（3.8） */
function placeNameOf(
  effective: LocationPrecision,
  resolution: Exclude<Resolution, { kind: 'far' }>,
): PlaceName {
  if (resolution.kind === 'abroad' || effective === 'country') {
    const { code, ja, en } = resolution.country;
    return { country: { code, ja, en }, prefecture: null, municipality: null };
  }
  const { country, prefecture, municipality } = resolution;
  return {
    country: { code: country.code, ja: country.ja, en: country.en },
    prefecture: { code: prefecture.code, ja: prefecture.name },
    municipality: effective === 'prefecture' ? null : municipality.name,
  };
}

/** 公開位置（時刻帯は呼び出し側が決めて渡す）(3.2–3.8, 4.2) */
export function toPublicLocation(input: {
  exact: LatLon;
  chosen: LocationPrecision;
  resolution: Exclude<Resolution, { kind: 'far' }>;
  key: MemberFuzzKey;
  timeZone: string;
}): PublicLocation {
  const { exact, chosen, resolution, key, timeZone } = input;
  const domestic = resolution.kind === 'domestic';
  const effective = effectivePrecision(chosen, domestic);
  const place = placeNameOf(effective, resolution);

  switch (effective) {
    case 'exact':
      return { effective, point: { latitude: exact.latitude, longitude: exact.longitude }, place, domestic, timeZone };
    case 'fuzzed-1km':
      return {
        effective,
        center: fuzzedCenter(exact, key),
        radiusMeters: FUZZ_RADIUS_METERS,
        place,
        domestic,
        timeZone,
      };
    case 'municipality':
    case 'prefecture': {
      // effectivePrecision により、ここに来るのは国内だけ
      if (resolution.kind !== 'domestic') throw new Error('area precision requires a domestic resolution');
      const area = effective === 'municipality' ? resolution.municipality : resolution.prefecture;
      return {
        effective,
        areaCode: area.code,
        point: { latitude: area.point.latitude, longitude: area.point.longitude },
        place,
        domestic: true,
        timeZone: 'Asia/Tokyo',
      };
    }
    case 'country':
      return { effective, countryCode: resolution.country.code, place, domestic };
  }
}

/** 公開位置の点（「国」は null）。日月の出没、天気、星図に使う（6.1、8.2） */
export function publicPointOf(location: PublicLocation): LatLon | null {
  switch (location.effective) {
    case 'exact':
    case 'municipality':
    case 'prefecture':
      return location.point;
    case 'fuzzed-1km':
      return location.center;
    case 'country':
      return null;
  }
}

/** 天気の提供元に送る格子の点（0.05° に丸める。経度は [-180, 180) に戻す）（4.4） */
export function weatherGridOf(point: LatLon): LatLon {
  const steps = 1 / WEATHER_GRID_DEGREES; // 20
  const snap = (value: number): number => {
    const snapped = Math.round(value * steps) / steps;
    return snapped === 0 ? 0 : snapped;
  };
  return { latitude: snap(point.latitude), longitude: normalizeLongitude(snap(point.longitude)) };
}
