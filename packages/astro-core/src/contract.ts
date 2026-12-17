// 天文の契約（design.md「AstroContract」）。型と定数だけを置く正本で、Web からも
// `@menehune/astro-core/contract` として読む。
// このファイルは何も import しない（astronomy-engine も src/ のほかのファイルも）。Web の束に計算の
// ライブラリが入らないようにするためで、contract.test.ts の「has no imports」で守る。

/** 惑星現象と接近の対象の 7 惑星 (2.5, 3.3) */
export type PlanetId = 'mercury' | 'venus' | 'mars' | 'jupiter' | 'saturn' | 'uranus' | 'neptune';
export type BodyId = 'sun' | 'moon' | PlanetId;

/** 水星から海王星の順 (2.5, 3.3) */
export const PLANETS: readonly PlanetId[] = Object.freeze(['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'] as const);
/** 外合・内合・最大離角を求める内惑星 (2.2, 2.3) */
export const INNER_PLANETS: readonly ['mercury', 'venus'] = Object.freeze(['mercury', 'venus'] as const);
/** 合・衝・留を求める外惑星 (2.1, 2.4) */
export const OUTER_PLANETS: readonly ['mars', 'jupiter', 'saturn', 'uranus', 'neptune'] = Object.freeze([
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
] as const);

export type AstroEventKind =
  | 'moon-phase'
  | 'moon-apsis'
  | 'moon-declination'
  | 'planet-conjunction'
  | 'planet-opposition'
  | 'planet-elongation'
  | 'planet-station'
  | 'close-approach';

/** 現象の種類（8 種類）。この順が絞り込みの並びと文言の並びの正本 */
export const ASTRO_EVENT_KINDS: readonly AstroEventKind[] = Object.freeze([
  'moon-phase',
  'moon-apsis',
  'moon-declination',
  'planet-conjunction',
  'planet-opposition',
  'planet-elongation',
  'planet-station',
  'close-approach',
] as const);

export type AstroEventType =
  | 'new-moon' // moon-phase
  | 'first-quarter'
  | 'full-moon'
  | 'last-quarter'
  | 'perigee' // moon-apsis
  | 'apogee'
  | 'max-north' // moon-declination
  | 'max-south'
  | 'conjunction' // planet-conjunction
  | 'superior-conjunction'
  | 'inferior-conjunction'
  | 'opposition' // planet-opposition
  | 'greatest-elongation-east' // planet-elongation
  | 'greatest-elongation-west'
  | 'station-retrograde' // planet-station
  | 'station-prograde'
  | 'close-approach'; // close-approach

/**
 * astro-core が返す現象。at は UTC の ISO 8601（秒以下を含む）。分への丸めは API が行う。
 * bodies は type ごとに決まった数（月相・近地点・最北は ['moon']、衝・最大離角・留は惑星 1 つ、
 * 合と接近は 2 つ）で、名前の文言の引数の順に並ぶ。例 ['moon', 'jupiter']、外惑星の合は ['sun', 'jupiter']
 */
export interface AstroEvent {
  readonly kind: AstroEventKind;
  readonly type: AstroEventType;
  /** 例 '2027-01-15T03:24:31.512Z' */
  readonly at: string;
  readonly bodies: readonly BodyId[];
  /** close-approach だけ。極小のときの角距離（度） */
  readonly separationDeg?: number;
}

/** 観測の地点 */
export interface Observer {
  /** -90..90 */
  readonly latitude: number;
  /** -180..180 */
  readonly longitude: number;
  /** >= 0 */
  readonly heightMeters: number;
}

/** 国立天文台 暦計算室の東京の地点 (7.4) */
export const TOKYO_OBSERVER: Observer = Object.freeze({ latitude: 35.6581, longitude: 139.7414, heightMeters: 0 });

/** 計算の窓。start を含み end を含まない UTC の時刻の組（040 も太陽黄経の探索などに渡す） */
export interface UtcWindow {
  readonly start: Date;
  readonly end: Date;
}

export interface BodyRiseSet {
  /** UTC の ISO 8601。その日に起こらないときは null (4.3, 4.4) */
  readonly rise: string | null;
  readonly set: string | null;
  /** 日の始まりに地平線の上にあるか（0〜24 時の図のため） */
  readonly aboveHorizonAtStart: boolean;
}

export interface RiseSetDay {
  /** YYYY-MM-DD（timeZone での日付） */
  readonly date: string;
  /** IANA のタイムゾーン名 */
  readonly timeZone: string;
  readonly sun: BodyRiseSet;
  readonly moon: BodyRiseSet;
}

/**
 * 国立天文台の資料との照合で精度を確かめた年（両端を含む）(9.2)。
 * 初めは暦要項の HTML がある 2019〜2027 年。照合の fixture を足したら広げる
 */
export const VERIFIED_YEAR_RANGE: { readonly from: number; readonly to: number } = Object.freeze({ from: 2019, to: 2027 });

/** ある時刻と地点の天体の地平座標（050 の星図）。大気差を含まない */
export interface SkyBody {
  readonly id: BodyId;
  /** 度。地平線が 0、天頂が 90 */
  readonly altitudeDeg: number;
  /** 度。北が 0、東が 90（時計回り）、0 以上 360 未満 */
  readonly azimuthDeg: number;
}

/**
 * J2000 の赤道座標から地平座標への回転の行列（行優先の 3×3。歳差と章動を含む）。
 * hor[i] = Σ_j m[i*3+j]·eqj[j]。hor は x が北、y が西、z が天頂
 */
export type EqjToHorMatrix = readonly [number, number, number, number, number, number, number, number, number];

/** ある時刻と地点の空（050 の星図）。時刻と地点に依存するものはこれだけで、恒星は行列で変換する */
export interface SkySnapshot {
  /** UTC の ISO 8601（秒まで） */
  readonly at: string;
  /** 太陽、月、水星〜海王星の順で 9 つ（地平線の下のものも含む） */
  readonly bodies: readonly SkyBody[];
  readonly eqjToHor: EqjToHorMatrix;
  /** 太陽の中心の高度が、日の出・日の入りの出没の高度より高い (8.1) */
  readonly daytime: boolean;
}
