// 位置と天気の共有の規則（design.md「LocationRules」）(1.13, 2.5, 3.7, 3.8, 7.4, 11.2, 13.2)。
// Web と API が同じ型、定数、精度の読み替えを使う。このファイルは純粋な関数と定数だけにし、ほかの依存を読まない。
// 精度の段階は 060 の LOCATION_PRECISIONS（member.ts）をそのまま使う
import type { LocationPrecision } from './member';

export interface LatLon {
  readonly latitude: number;
  readonly longitude: number;
}

/** 位置の入力（作成と編集。緯度は -90〜90、経度は -180〜180、小数 6 桁まで） */
export interface LocationInput extends LatLon {
  readonly precision: LocationPrecision;
}

/** 地名の材料。どの欄があるかは実際の精度で決まる（3.8） */
export interface PlaceName {
  readonly country: { readonly code: string; readonly ja: string; readonly en: string };
  /** 国内で、実際の精度が「国」でないとき */
  readonly prefecture: { readonly code: string; readonly ja: string } | null;
  /** 国内で、実際の精度が「正確な地点」「約 1 km」「市区町村」のとき（日本語の表記のまま。13.2） */
  readonly municipality: string | null;
}

/** ほかの人に見せる位置（4.2）。effective は国外の読み替えを済ませた精度（3.7） */
export type PublicLocation =
  | {
      readonly effective: 'exact';
      readonly point: LatLon;
      readonly place: PlaceName;
      readonly domestic: boolean;
      readonly timeZone: string;
    }
  | {
      readonly effective: 'fuzzed-1km';
      readonly center: LatLon;
      readonly radiusMeters: number;
      readonly place: PlaceName;
      readonly domestic: boolean;
      readonly timeZone: string;
    }
  | {
      readonly effective: 'municipality' | 'prefecture';
      readonly areaCode: string;
      readonly point: LatLon;
      readonly place: PlaceName;
      readonly domestic: true;
      readonly timeZone: 'Asia/Tokyo';
    }
  | {
      readonly effective: 'country';
      readonly countryCode: string;
      readonly place: PlaceName;
      readonly domestic: boolean;
    };

/** 天候の 8 区分（7.4）。ラベルは辞書のキーで引く */
export const WEATHER_CONDITIONS = [
  'clear',
  'partly-cloudy',
  'cloudy',
  'rain',
  'drizzle',
  'snow',
  'fog',
  'thunderstorm',
] as const;

export type WeatherCondition = (typeof WEATHER_CONDITIONS)[number];

/** 天気の表示（取得中、取得できない、取得済み）(7.4, 7.7, 7.8) */
export type WeatherView =
  | { readonly status: 'pending' | 'unavailable' }
  | {
      readonly status: 'available';
      readonly condition: WeatherCondition;
      /** 小数 1 桁に丸めて返す */
      readonly temperatureC: number;
      /** 整数 */
      readonly humidityPercent: number;
      /** 小数 1 桁 */
      readonly windSpeedMs: number;
      /** UTC の ISO 8601（正時） */
      readonly observedAt: string;
    };

/** 「約 1 km」の円の半径 */
export const FUZZ_RADIUS_METERS = 1000;
/** 陸からの許容。12 海里（1.14、3.9、3.10） */
export const LAND_TOLERANCE_METERS = 22_224;
/** 天気の取得をやり直す期間（7.7, 7.8） */
export const WEATHER_RETRY_WINDOW_HOURS = 24;
/** 天気の提供元に送る格子の大きさ（度） */
export const WEATHER_GRID_DEGREES = 0.05;

/** 緯度が -90〜90、経度が -180〜180 の有限の数か（境界ちょうどを含む）(1.13) */
export function isValidLatLon(value: LatLon): boolean {
  const { latitude, longitude } = value;
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

/** 国外で「市区町村」「都道府県」なら「国」（2.5, 3.7）。それ以外は選んだ精度のまま */
export function effectivePrecision(chosen: LocationPrecision, domestic: boolean): LocationPrecision {
  if (!domestic && (chosen === 'municipality' || chosen === 'prefecture')) return 'country';
  return chosen;
}

/**
 * 都道府県のコード（01〜47）→ 英語の名前（13.2）。
 * 国土地理院の英語表記の規程に沿った「Hokkaido」型（接尾の -to、-fu、-ken を付けず、長音の記号を省く）
 */
export const PREFECTURE_NAMES_EN: Readonly<Record<string, string>> = Object.freeze({
  '01': 'Hokkaido',
  '02': 'Aomori',
  '03': 'Iwate',
  '04': 'Miyagi',
  '05': 'Akita',
  '06': 'Yamagata',
  '07': 'Fukushima',
  '08': 'Ibaraki',
  '09': 'Tochigi',
  '10': 'Gunma',
  '11': 'Saitama',
  '12': 'Chiba',
  '13': 'Tokyo',
  '14': 'Kanagawa',
  '15': 'Niigata',
  '16': 'Toyama',
  '17': 'Ishikawa',
  '18': 'Fukui',
  '19': 'Yamanashi',
  '20': 'Nagano',
  '21': 'Gifu',
  '22': 'Shizuoka',
  '23': 'Aichi',
  '24': 'Mie',
  '25': 'Shiga',
  '26': 'Kyoto',
  '27': 'Osaka',
  '28': 'Hyogo',
  '29': 'Nara',
  '30': 'Wakayama',
  '31': 'Tottori',
  '32': 'Shimane',
  '33': 'Okayama',
  '34': 'Hiroshima',
  '35': 'Yamaguchi',
  '36': 'Tokushima',
  '37': 'Kagawa',
  '38': 'Ehime',
  '39': 'Kochi',
  '40': 'Fukuoka',
  '41': 'Saga',
  '42': 'Nagasaki',
  '43': 'Kumamoto',
  '44': 'Oita',
  '45': 'Miyazaki',
  '46': 'Kagoshima',
  '47': 'Okinawa',
});

/**
 * 取り込む区域のデータの版（design.md「GeoDatasets」、11.2）。出典表示が読み、
 * 取り込み（db:geo:build）は staging の版がこれと違えば止まる。URL と SHA-256 は db の datasets.ts が持つ
 */
export const GEO_DATASET_VERSIONS = {
  n03: { version: 'N03-2026', baseDate: '2026-01-01' },
  naturalEarth: { version: '5.1.2', edition: 'admin-0-countries-jpn-10m' },
} as const;
