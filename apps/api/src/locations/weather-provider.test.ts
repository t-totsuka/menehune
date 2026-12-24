// 天気の提供元（design.md「WeatherProvider」）を確かめる。fetch を差し替え、ネットワークには出ない
// (4.4, 7.1, 7.4, 11.3, 11.5)
import type { LatLon } from '@menehune/shared';
import { describe, expect, it, vi } from 'vitest';
import { createFixedWeatherProvider, createOpenMeteoProvider, type FetchResult } from './weather-provider';

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const HISTORY_URL = 'https://historical-forecast-api.open-meteo.com/v1/forecast';
const DAY_MS = 24 * 60 * 60 * 1000;

/** 0.05° の格子の点（ジョブが作って渡す） */
const POINT: LatLon = { latitude: 35.7, longitude: 139.75 };
const HOUR = new Date('2026-12-20T03:00:00.000Z');
const NOW = new Date('2026-12-24T00:00:00.000Z');

type FetchFn = typeof fetch;

function okBody(overrides: Record<string, unknown> = {}): unknown {
  return {
    latitude: 35.7,
    longitude: 139.75,
    hourly: {
      time: ['2026-12-20T03:00'],
      temperature_2m: [8.4],
      relative_humidity_2m: [61],
      wind_speed_10m: [3.2],
      weather_code: [2],
      ...overrides,
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function providerWith(
  fetchImpl: FetchFn,
  options: { apiKey?: string | null; timeoutMs?: number } = {},
): ReturnType<typeof createOpenMeteoProvider> {
  return createOpenMeteoProvider({
    forecastUrl: FORECAST_URL,
    historyUrl: HISTORY_URL,
    apiKey: options.apiKey ?? null,
    fetch: fetchImpl,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  });
}

/** 1 回の要求を流して、送った URL と init と結果を返す */
async function capture(
  input: { point?: LatLon; hour?: Date; domestic?: boolean; now?: Date; apiKey?: string | null } = {},
  response: () => Promise<Response> = async () => jsonResponse(okBody()),
): Promise<{ url: URL; init: RequestInit | undefined; result: FetchResult }> {
  const fetchMock = vi.fn<FetchFn>(async () => response());
  const provider = providerWith(fetchMock, { apiKey: input.apiKey ?? null });
  const result = await provider.fetchHour(
    { point: input.point ?? POINT, hour: input.hour ?? HOUR, domestic: input.domestic ?? true },
    input.now ?? NOW,
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [requested, init] = fetchMock.mock.calls[0]!;
  return { url: new URL(String(requested)), init, result };
}

describe('createOpenMeteoProvider：要求の組み立て', () => {
  it('1 時刻だけ、GMT、m/s、4 つの値を求め、ほかの引数を付けない（国外）', async () => {
    const { url } = await capture({ domestic: false });
    expect(`${url.origin}${url.pathname}`).toBe(FORECAST_URL);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      latitude: '35.70',
      longitude: '139.75',
      hourly: 'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code',
      wind_speed_unit: 'ms',
      timezone: 'GMT',
      start_hour: '2026-12-20T03:00',
      end_hour: '2026-12-20T03:00',
    });
    expect([...url.searchParams.keys()].filter((key) => key === 'latitude')).toHaveLength(1);
  });

  it('国内は models=jma_seamless を付ける', async () => {
    const { url } = await capture({ domestic: true });
    expect(url.searchParams.get('models')).toBe('jma_seamless');
  });

  it('国外は models を付けない', async () => {
    const { url } = await capture({ domestic: false });
    expect(url.searchParams.has('models')).toBe(false);
  });

  it('渡された座標だけを、小数 2 桁で送る（負の座標と経度 180 付近も）', async () => {
    const { url } = await capture({ point: { latitude: -33.85, longitude: -179.95 } });
    expect(url.searchParams.get('latitude')).toBe('-33.85');
    expect(url.searchParams.get('longitude')).toBe('-179.95');
    const zero = await capture({ point: { latitude: 0, longitude: 0 } });
    expect(zero.url.searchParams.get('latitude')).toBe('0.00');
    expect(zero.url.searchParams.get('longitude')).toBe('0.00');
  });

  it('時刻は UTC の正時にして送る（分と秒を切り捨てる）', async () => {
    const { url } = await capture({ hour: new Date('2026-12-20T23:59:59.999Z') });
    expect(url.searchParams.get('start_hour')).toBe('2026-12-20T23:00');
    expect(url.searchParams.get('end_hour')).toBe('2026-12-20T23:00');
  });

  it('90 日ちょうどまでは予報の接続先、90 日を超えれば過去の接続先', async () => {
    const at90 = await capture({ hour: new Date(NOW.getTime() - 90 * DAY_MS), now: NOW });
    expect(`${at90.url.origin}${at90.url.pathname}`).toBe(FORECAST_URL);
    const beyond = await capture({ hour: new Date(NOW.getTime() - 90 * DAY_MS - 60 * 60 * 1000), now: NOW });
    expect(`${beyond.url.origin}${beyond.url.pathname}`).toBe(HISTORY_URL);
    expect(beyond.url.searchParams.get('timezone')).toBe('GMT');
    expect(beyond.url.searchParams.get('start_hour')).toBe(beyond.url.searchParams.get('end_hour'));
  });

  it('API キーがあれば apikey を付け、なければ付けない', async () => {
    const withKey = await capture({ apiKey: 'secret-key' });
    expect(withKey.url.searchParams.get('apikey')).toBe('secret-key');
    const withoutKey = await capture({ apiKey: null });
    expect(withoutKey.url.searchParams.has('apikey')).toBe(false);
    const emptyKey = await capture({ apiKey: '' });
    expect(emptyKey.url.searchParams.has('apikey')).toBe(false);
  });

  it('時間切れの signal を付けて GET で求める', async () => {
    const { init } = await capture();
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.method ?? 'GET').toBe('GET');
  });
});

describe('createOpenMeteoProvider：応答の写し', () => {
  it('200 の 1 時刻の値を読み、符号を区分にする', async () => {
    const { result } = await capture();
    expect(result).toEqual({
      ok: true,
      reading: { condition: 'partly-cloudy', temperatureC: 8.4, humidityPercent: 61, windSpeedMs: 3.2 },
    });
  });

  it('429 は上限', async () => {
    const { result } = await capture({}, async () => jsonResponse({ error: true, reason: 'limit' }, 429));
    expect(result).toEqual({ ok: false, reason: 'rate-limited' });
  });

  it('400 は応答の誤り', async () => {
    const { result } = await capture({}, async () => jsonResponse({ error: true, reason: 'bad' }, 400));
    expect(result).toEqual({ ok: false, reason: 'invalid-response' });
  });

  it.each([500, 502, 503])('%i は取得できない', async (status) => {
    const { result } = await capture({}, async () => new Response('oops', { status }));
    expect(result).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('通信の失敗は取得できない（投げない）', async () => {
    const { result } = await capture({}, async () => {
      throw new TypeError('fetch failed');
    });
    expect(result).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('fetch が同期で投げても、不正な時刻で URL を組み立てられなくても、投げずに取得できないにする', async () => {
    const throwsSync = vi.fn<FetchFn>(() => {
      throw new TypeError('sync failure');
    });
    await expect(providerWith(throwsSync).fetchHour({ point: POINT, hour: HOUR, domestic: true }, NOW)).resolves.toEqual({
      ok: false,
      reason: 'unavailable',
    });
    const neverCalled = vi.fn<FetchFn>(async () => jsonResponse(okBody()));
    await expect(
      providerWith(neverCalled).fetchHour({ point: POINT, hour: new Date(Number.NaN), domestic: true }, NOW),
    ).resolves.toEqual({ ok: false, reason: 'unavailable' });
    expect(neverCalled).not.toHaveBeenCalled();
  });

  it('時間切れの中断は取得できない', async () => {
    const { result } = await capture({}, async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    });
    expect(result).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('応答が時間内に来なければ、signal で中断して取得できないにする', async () => {
    const hanging = vi.fn<FetchFn>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );
    const provider = providerWith(hanging, { timeoutMs: 20 });
    const result = await provider.fetchHour({ point: POINT, hour: HOUR, domestic: true }, NOW);
    expect(result).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('本文が JSON でなければ応答の誤り', async () => {
    const { result } = await capture({}, async () => new Response('<html>', { status: 200 }));
    expect(result).toEqual({ ok: false, reason: 'invalid-response' });
  });

  it.each<[string, Record<string, unknown>]>([
    ['気温が null', { temperature_2m: [null] }],
    ['湿度がない', { relative_humidity_2m: undefined }],
    ['風速が文字列', { wind_speed_10m: ['3.2'] }],
    ['符号が空', { weather_code: [] }],
    ['時刻が 2 つ', { time: ['2026-12-20T03:00', '2026-12-20T04:00'] }],
    ['時刻が違う', { time: ['2026-12-20T04:00'] }],
  ])('値の欠けや形の違い（%s）は応答の誤り', async (_label, overrides) => {
    const { result } = await capture({}, async () => jsonResponse(okBody(overrides)));
    expect(result).toEqual({ ok: false, reason: 'invalid-response' });
  });

  it('hourly がなければ応答の誤り', async () => {
    const { result } = await capture({}, async () => jsonResponse({ latitude: 35.7 }));
    expect(result).toEqual({ ok: false, reason: 'invalid-response' });
  });

  it('NaN や無限大になる値は応答の誤り', async () => {
    // JSON には NaN を書けないので、本文の文字列で大きすぎる数を送る
    const body = JSON.stringify(okBody()).replace('8.4', '1e400');
    const { result } = await capture({}, async () => new Response(body, { status: 200 }));
    expect(result).toEqual({ ok: false, reason: 'invalid-response' });
  });

  it('表にない WMO の符号は応答の誤り', async () => {
    const { result } = await capture({}, async () => jsonResponse(okBody({ weather_code: [4] })));
    expect(result).toEqual({ ok: false, reason: 'invalid-response' });
  });
});

describe('createFixedWeatherProvider', () => {
  it('どの地点と時刻でも、晴れ、12.3°C、55%、2.4 m/s を返す', async () => {
    const provider = createFixedWeatherProvider();
    const expected: FetchResult = {
      ok: true,
      reading: { condition: 'clear', temperatureC: 12.3, humidityPercent: 55, windSpeedMs: 2.4 },
    };
    await expect(provider.fetchHour({ point: POINT, hour: HOUR, domestic: true }, NOW)).resolves.toEqual(expected);
    await expect(
      provider.fetchHour({ point: { latitude: 48.85, longitude: 2.35 }, hour: new Date(0), domestic: false }, NOW),
    ).resolves.toEqual(expected);
  });
});
