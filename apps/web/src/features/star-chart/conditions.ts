// 星図の条件（design.md「Conditions」）(1.1, 2.1, 2.3, 2.4, 3.1, 3.3, 3.7, 4.1–4.5)。
// 条件の型、既定値、URL の検索の引数との変換、入力欄の検証。純粋で、Server のページと Client の部品の両方が使う。
// URL の形（at、lat、lon、mag、preset、name）は 080（投稿から星図へのリンク）との約束。
// 日時は地点によらず日本時間の `YYYY-MM-DDTHH:mm` で持つ（2.3）
import { DEFAULT_MAGNITUDE_LIMIT, MAGNITUDE_LIMITS, type MagnitudeLimit } from '@menehune/star-catalog';
import type { MessageKey } from '@menehune/i18n';
import { PREFECTURE_CAPITALS, TOKYO_PRESET_CODE, type PrefectureCode } from './presets';

export type ChartPlace =
  | { readonly kind: 'preset'; readonly code: PrefectureCode } // 3.2
  | { readonly kind: 'named'; readonly name: string } // 4.5（URL の name、1〜40 文字）
  | { readonly kind: 'coordinates' }; // 緯度経度だけ（手入力、現在地）

export interface ChartConditions {
  /** 日本時間 YYYY-MM-DDTHH:mm */
  readonly at: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly place: ChartPlace;
  readonly limit: MagnitudeLimit;
}

export type ConditionField = 'at' | 'lat' | 'lon' | 'mag' | 'place';

export interface ParsedConditions {
  readonly conditions: ChartConditions;
  /** URL にあったが正しくなく、既定値に置き換えた項目（4.4）。at、lat、lon、mag、place の順 */
  readonly invalid: readonly ConditionField[];
}

/** 入力の区画の値（日時と緯度経度は入力欄の文字列のまま） */
export interface ConditionsFormInput {
  readonly at: string;
  readonly latitude: string;
  readonly longitude: string;
  readonly place: ChartPlace;
  readonly limit: MagnitudeLimit;
}

export type FormErrors = Partial<Record<'at' | 'lat' | 'lon', MessageKey>>;

/** 既定の地点：東京都庁（プリセット 13）(1.1) */
const DEFAULT_PRESET: PrefectureCode = TOKYO_PRESET_CODE;
/** URL の地点の名前の最大の文字数（4.5） */
const MAX_NAME_LENGTH = 40;
const JST_OFFSET_MS = 9 * 3_600_000;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;
/** 10 進の度（API と同じ形。指数は受け付けない） */
const DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;
const FIELD_ORDER: readonly ConditionField[] = ['at', 'lat', 'lon', 'mag', 'place'];

const PRESETS: ReadonlyMap<string, { readonly latitude: number; readonly longitude: number }> = new Map(
  PREFECTURE_CAPITALS.map(({ code, latitude, longitude }) => [code, { latitude, longitude }]),
);

/** 実在する日付で、年が 0001〜9999 の日本時間の YYYY-MM-DDTHH:mm か */
function isDateTime(value: string): boolean {
  const match = DATE_TIME.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  // 0〜99 年を 1900 年代に読み替えないよう setUTCFullYear で置き、月末を確かめる
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** 10 進の度を読む。範囲の外や数でなければ null */
function parseDegrees(value: string, limit: number): number | null {
  const text = value.trim().replace(/^−/, '-');
  if (!DECIMAL.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n + 0 : null;
}

function parseLimit(value: string): MagnitudeLimit | null {
  return MAGNITUDE_LIMITS.find((limit) => String(limit) === value) ?? null;
}

/** 小数 n 桁に、10 進で四捨五入する（1.005 → 1.01）。−0 は 0 にする */
function roundTo(value: number, digits: number): number {
  const rounded = Number(`${Math.round(Number(`${value.toPrecision(15)}e${digits}`))}e-${digits}`);
  return rounded + 0;
}

/** 小数第 2 位に丸める（3.3。現在地の緯度経度） */
export function roundCoordinate(value: number): number {
  return roundTo(value, 2);
}

/** 文字の数（サロゲートペアを 1 文字に数える） */
const characterCount = (text: string): number => Array.from(text).length;

/** now の日本時間の分、東京（都庁のプリセット 13）、限界等級 5 (1.1, 6.2) */
export function defaultConditions(now: Date): ChartConditions {
  const preset = PRESETS.get(DEFAULT_PRESET);
  return {
    at: new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 16),
    latitude: preset?.latitude ?? Number.NaN,
    longitude: preset?.longitude ?? Number.NaN,
    place: { kind: 'preset', code: DEFAULT_PRESET },
    limit: DEFAULT_MAGNITUDE_LIMIT,
  };
}

type PlacePart = Pick<ChartConditions, 'latitude' | 'longitude' | 'place'>;

/** URL の地点を読む。preset があれば lat、lon、name を読まない。lat と lon は組で扱う */
function parsePlace(params: URLSearchParams, fallback: PlacePart, invalid: Set<ConditionField>): PlacePart {
  const presetCode = params.get('preset');
  if (presetCode !== null) {
    const preset = PRESETS.get(presetCode);
    if (preset !== undefined) return { ...preset, place: { kind: 'preset', code: presetCode as PrefectureCode } };
    invalid.add('place');
  }
  const latText = params.get('lat');
  const lonText = params.get('lon');
  const name = params.get('name');
  if (latText === null && lonText === null) {
    if (name !== null) invalid.add('place');
    return fallback;
  }
  const latitude = latText === null ? null : parseDegrees(latText, 90);
  const longitude = lonText === null ? null : parseDegrees(lonText, 180);
  if (latitude === null) invalid.add('lat');
  if (longitude === null) invalid.add('lon');
  if (latitude === null || longitude === null) {
    if (name !== null) invalid.add('place');
    return fallback;
  }
  const coordinates = { latitude: roundTo(latitude, 4), longitude: roundTo(longitude, 4) };
  if (name === null) return { ...coordinates, place: { kind: 'coordinates' } };
  const length = characterCount(name);
  if (length >= 1 && length <= MAX_NAME_LENGTH) return { ...coordinates, place: { kind: 'named', name } };
  invalid.add('place');
  return { ...coordinates, place: { kind: 'coordinates' } };
}

/** URL の検索の引数を読む。値ごとに検証し、正しくない値は既定値に置き換えて invalid に挙げる (4.1, 4.2, 4.4, 4.5) */
export function parseConditions(params: URLSearchParams, now: Date): ParsedConditions {
  const defaults = defaultConditions(now);
  const invalid = new Set<ConditionField>();

  const atText = params.get('at');
  let at = defaults.at;
  if (atText !== null) {
    if (isDateTime(atText)) at = atText;
    else invalid.add('at');
  }

  const magText = params.get('mag');
  let limit = defaults.limit;
  if (magText !== null) {
    const parsed = parseLimit(magText);
    if (parsed === null) invalid.add('mag');
    else limit = parsed;
  }

  const place = parsePlace(params, defaults, invalid);
  return {
    conditions: { at, latitude: place.latitude, longitude: place.longitude, place: place.place, limit },
    invalid: FIELD_ORDER.filter((field) => invalid.has(field)),
  };
}

/** URL に書く度（小数 4 桁まで。指数にしない） */
const formatDegrees = (value: number): string => String(roundTo(value, 4));

/** 条件を URL の検索の引数にする（4.3）。緯度経度はいつも書き、place が preset なら preset、named なら name を付ける */
export function toSearchParams(conditions: ChartConditions): URLSearchParams {
  const params = new URLSearchParams({
    at: conditions.at,
    lat: formatDegrees(conditions.latitude),
    lon: formatDegrees(conditions.longitude),
    mag: String(conditions.limit),
  });
  if (conditions.place.kind === 'preset') params.set('preset', conditions.place.code);
  if (conditions.place.kind === 'named') params.set('name', conditions.place.name);
  return params;
}

/**
 * 入力欄の文字列を検証する（2.4, 3.7）。誤りは項目ごとの文言のキー。
 * 日時はブラウザが秒を付けることがあるので、秒を捨てて分までにする
 */
export function validateForm(input: ConditionsFormInput): { ok: true; conditions: ChartConditions } | { ok: false; errors: FormErrors } {
  const at = input.at.trim().replace(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}):\d{2}(\.\d+)?$/, '$1');
  const latitude = parseDegrees(input.latitude, 90);
  const longitude = parseDegrees(input.longitude, 180);
  const errors: FormErrors = {};
  if (!isDateTime(at)) errors.at = 'screen.star-chart.invalid-datetime';
  if (latitude === null) errors.lat = 'screen.star-chart.invalid-latitude';
  if (longitude === null) errors.lon = 'screen.star-chart.invalid-longitude';
  if (latitude === null || longitude === null || Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, conditions: { at, latitude, longitude, place: input.place, limit: input.limit } };
}

/** 080（投稿の「この場所の星図を見る」）が星図を開く条件。日時は日本時間 YYYY-MM-DDTHH:mm、name は地名 */
export interface StarChartQuery {
  readonly at: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly name: string;
}

/**
 * 080 の星図への導線の URL（080 の 8.2）。toSearchParams と同じ形（at、lat、lon、mag、name）で、限界等級は既定値にする。
 * 名前は 40 文字（サロゲートペアは 1 文字）までに切り、空なら name を付けず緯度経度だけの地点にする（4.5 の読み取りで誤りにしない）
 */
export function starChartHref({ at, latitude, longitude, name }: StarChartQuery): string {
  const trimmed = Array.from(name).slice(0, MAX_NAME_LENGTH).join('');
  const place: ChartPlace = trimmed === '' ? { kind: 'coordinates' } : { kind: 'named', name: trimmed };
  return `/star-chart?${toSearchParams({ at, latitude, longitude, place, limit: DEFAULT_MAGNITUDE_LIMIT }).toString()}`;
}
