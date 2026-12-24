// 天気の提供元（design.md「WeatherProvider」）(4.4, 7.1, 7.4, 11.3, 11.5)。
// 1 時刻の天気を外部から取る。Open-Meteo の提供元と、開発と E2E のための固定の値の提供元を持つ。
// 規則：
//   - 送るのは渡された点（ジョブが公開位置から作った 0.05° の格子の点。4.4）だけ。小数 2 桁で送り、ほかに利用者を
//     特定できるものは付けない。このファイルはログを出さない（座標をログに出さないため）
//   - 要求は 1 時刻だけ、timezone=GMT（start_hour は timezone の時刻として読まれる）、風速は m/s。
//     国内は models=jma_seamless。要求の時刻が now から 90 日を超えて古ければ過去の接続先。API キーがあれば apikey
//     （research.md「Open-Meteo（実際の要求で確かめた）」）
//   - 時間切れは 10 秒。429 は rate-limited、5xx・通信・時間切れは unavailable、ほかの 4xx・本文の形の違い・値の欠け・
//     表にない符号は invalid-response。どの失敗も投げずに結果で返す（11.5）
import type { LatLon, WeatherCondition } from '@menehune/shared';
import { conditionOfWmoCode } from './weather-codes';

export interface WeatherReading {
  readonly condition: WeatherCondition;
  readonly temperatureC: number;
  readonly humidityPercent: number;
  readonly windSpeedMs: number;
}

export type FetchResult =
  | { readonly ok: true; readonly reading: WeatherReading }
  | { readonly ok: false; readonly reason: 'unavailable' | 'rate-limited' | 'invalid-response' };

export interface WeatherProvider {
  /** point は 0.05° の格子の点、hour は UTC の時刻（正時に切り下げて求める） */
  fetchHour(input: { point: LatLon; hour: Date; domestic: boolean }, now: Date): Promise<FetchResult>;
}

export interface OpenMeteoConfig {
  readonly forecastUrl: string;
  readonly historyUrl: string;
  /** 空の文字列は「なし」と同じに扱う */
  readonly apiKey: string | null;
  /** テストで差し替える。既定は globalThis.fetch */
  readonly fetch?: typeof fetch;
  /** テストで短くする。既定は 10 秒 */
  readonly timeoutMs?: number;
}

const HOURLY_VARIABLES = 'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code';
/** 予報の接続先で求められる過去の日数（past_days は 92 日まで。余裕を見て 90 日） */
const FORECAST_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 10_000;
const HOUR_MS = 60 * 60 * 1000;
/** 格子は 0.05° なので小数 2 桁で足りる（それより細かい桁を送らない） */
const COORDINATE_DECIMALS = 2;

/** 小数 2 桁の文字列（-0.00 を送らない） */
function formatCoordinate(value: number): string {
  const text = value.toFixed(COORDINATE_DECIMALS);
  return Number(text) === 0 ? (0).toFixed(COORDINATE_DECIMALS) : text;
}

/** UTC の正時を Open-Meteo の YYYY-MM-DDTHH:mm にする（timezone=GMT と組で使う） */
function formatHour(hour: Date): string {
  const floored = new Date(Math.floor(hour.getTime() / HOUR_MS) * HOUR_MS);
  return floored.toISOString().slice(0, 16);
}

function buildUrl(config: OpenMeteoConfig, input: { point: LatLon; hour: Date; domestic: boolean }, now: Date): URL {
  const base = now.getTime() - input.hour.getTime() > FORECAST_MAX_AGE_MS ? config.historyUrl : config.forecastUrl;
  const url = new URL(base);
  const hour = formatHour(input.hour);
  url.searchParams.set('latitude', formatCoordinate(input.point.latitude));
  url.searchParams.set('longitude', formatCoordinate(input.point.longitude));
  url.searchParams.set('hourly', HOURLY_VARIABLES);
  url.searchParams.set('wind_speed_unit', 'ms');
  url.searchParams.set('timezone', 'GMT');
  url.searchParams.set('start_hour', hour);
  url.searchParams.set('end_hour', hour);
  if (input.domestic) url.searchParams.set('models', 'jma_seamless');
  if (config.apiKey) url.searchParams.set('apikey', config.apiKey);
  return url;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 長さ 1 の配列のただ 1 つの有限の数。それ以外は null */
function singleFinite(value: unknown): number | null {
  if (!Array.isArray(value) || value.length !== 1) return null;
  const [only] = value as unknown[];
  return typeof only === 'number' && Number.isFinite(only) ? only : null;
}

/** 本文から 1 時刻の値を読む。形が違うか値が欠ければ null */
function parseReading(body: unknown, expectedHour: string): WeatherReading | null {
  if (!isRecord(body) || !isRecord(body.hourly)) return null;
  const { time, temperature_2m, relative_humidity_2m, wind_speed_10m, weather_code } = body.hourly;
  if (!Array.isArray(time) || time.length !== 1 || time[0] !== expectedHour) return null;
  const temperatureC = singleFinite(temperature_2m);
  const humidityPercent = singleFinite(relative_humidity_2m);
  const windSpeedMs = singleFinite(wind_speed_10m);
  const code = singleFinite(weather_code);
  if (temperatureC === null || humidityPercent === null || windSpeedMs === null || code === null) return null;
  const condition = conditionOfWmoCode(code);
  if (condition === null) return null;
  return { condition, temperatureC, humidityPercent, windSpeedMs };
}

export function createOpenMeteoProvider(config: OpenMeteoConfig): WeatherProvider {
  const fetchImpl = config.fetch ?? globalThis.fetch;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    async fetchHour(input, now) {
      let response: Response;
      try {
        // URL の組み立て（不正な時刻や接続先で投げうる）も try の中に置き、投げずに失敗として返す
        const url = buildUrl(config, input, now);
        response = await fetchImpl(url, { method: 'GET', signal: AbortSignal.timeout(timeoutMs) });
      } catch {
        // URL の組み立ての失敗、通信の失敗、時間切れ（TimeoutError、AbortError）
        return { ok: false, reason: 'unavailable' };
      }
      if (response.status === 429) return { ok: false, reason: 'rate-limited' };
      if (response.status >= 500) return { ok: false, reason: 'unavailable' };
      if (!response.ok) return { ok: false, reason: 'invalid-response' };
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        // JSON でない本文。本文の読み込み中の時間切れもここに来るが、どちらも失敗としてやり直される
        return { ok: false, reason: 'invalid-response' };
      }
      const reading = parseReading(body, formatHour(input.hour));
      return reading === null ? { ok: false, reason: 'invalid-response' } : { ok: true, reading };
    },
  };
}

const FIXED_READING: WeatherReading = { condition: 'clear', temperatureC: 12.3, humidityPercent: 55, windSpeedMs: 2.4 };

/** 開発と E2E のための固定の値（晴れ、12.3°C、55%、2.4 m/s）。外部に出ない */
export function createFixedWeatherProvider(): WeatherProvider {
  return {
    async fetchHour() {
      return { ok: true, reading: FIXED_READING };
    },
  };
}
