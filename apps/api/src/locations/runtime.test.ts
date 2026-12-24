// API の起動で位置と天気をつなぐ部品（server.ts が呼ぶ。design.md「Modified Files」の server.ts）を確かめる。
// 環境変数で天気の提供元を選ぶこと（11.3）、天気の処理のタイマーが起動して stop で止まること（7.1、11.5）、
// 定期的な処理に位置と天気の消去の手順が渡ること（10.2）を、DB とネットワークに出ずに確かめる
import { createDb } from '@menehune/db';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from '../http/logger';
import { startMaintenance } from '../posts/maintenance';
import { createShutdown } from '../shutdown';
import { locationPurgeStep } from './purge';
import { createWeatherProviderFromEnv, startLocationRuntime, type LocationRuntimeEnv } from './runtime';
import { startWeatherJob } from './weather-job';

const FORECAST_URL = 'https://customer-api.open-meteo.com/v1/forecast';
const HISTORY_URL = 'https://customer-historical-forecast-api.open-meteo.com/v1/forecast';
const POINT = { latitude: 35.7, longitude: 139.75 };
const NOW = new Date('2026-12-24T00:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function fakeLogger() {
  return { info: vi.fn<Logger['info']>(), warn: vi.fn<Logger['warn']>(), error: vi.fn<Logger['error']>() } satisfies Logger;
}

function env(overrides: Partial<LocationRuntimeEnv> = {}): LocationRuntimeEnv {
  return {
    WEATHER_PROVIDER: 'open-meteo',
    WEATHER_API_URL: FORECAST_URL,
    WEATHER_HISTORY_API_URL: HISTORY_URL,
    WEATHER_API_KEY: 'paid-key',
    LOCATION_FUZZ_SECRET: 'runtime-test-fuzz-secret-0123456789abcdef',
    ...overrides,
  };
}

/** 呼ばれた URL を記録し、500 を返す fetch（提供元は失敗として返す） */
function recordingFetch() {
  const urls: string[] = [];
  const fetchImpl = vi.fn<typeof fetch>(async (input) => {
    urls.push(String(input));
    return new Response('{}', { status: 500 });
  });
  return { urls, fetchImpl };
}

describe('createWeatherProviderFromEnv', () => {
  it('open-meteo では、予報の接続先と API キーで Open-Meteo に求める', async () => {
    const { urls, fetchImpl } = recordingFetch();
    const provider = createWeatherProviderFromEnv(env(), { fetch: fetchImpl });
    await provider.fetchHour({ point: POINT, hour: new Date(NOW.getTime() - DAY_MS), domestic: true }, NOW);
    expect(urls).toHaveLength(1);
    const url = new URL(urls[0] ?? '');
    expect(`${url.origin}${url.pathname}`).toBe(FORECAST_URL);
    expect(url.searchParams.get('apikey')).toBe('paid-key');
  });

  it('open-meteo では、90 日より前の時刻を履歴の接続先に求める', async () => {
    const { urls, fetchImpl } = recordingFetch();
    const provider = createWeatherProviderFromEnv(env({ WEATHER_API_KEY: null }), { fetch: fetchImpl });
    await provider.fetchHour({ point: POINT, hour: new Date(NOW.getTime() - 120 * DAY_MS), domestic: true }, NOW);
    const url = new URL(urls[0] ?? '');
    expect(`${url.origin}${url.pathname}`).toBe(HISTORY_URL);
    expect(url.searchParams.has('apikey')).toBe(false);
  });

  it('fixed では、外部に出ずに固定の値を返す', async () => {
    const { fetchImpl } = recordingFetch();
    const provider = createWeatherProviderFromEnv(env({ WEATHER_PROVIDER: 'fixed' }), { fetch: fetchImpl });
    const result = await provider.fetchHour({ point: POINT, hour: NOW, domestic: true }, NOW);
    expect(result).toEqual({ ok: true, reading: { condition: 'clear', temperatureC: 12.3, humidityPercent: 55, windSpeedMs: 2.4 } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('startLocationRuntime', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // createDb は要求のときまで接続しない。タイマーを進めないので、DB には出ない
  const db = createDb('postgres://app:app@127.0.0.1:1/unused');
  afterEach(async () => {
    await db.close();
  });

  it('天気の処理と定期的な処理のタイマーを起動し、stop で両方を止める', () => {
    vi.useFakeTimers();
    const runtime = startLocationRuntime({ db: db.db, env: env(), logger: fakeLogger() });
    // 天気の処理と定期的な処理の、1 回目のタイマーが 1 つずつ
    expect(vi.getTimerCount()).toBe(2);
    runtime.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('終わるときの処理（server.ts と同じ渡し方）で、天気の処理と定期的な処理のタイマーが止まる', async () => {
    vi.useFakeTimers();
    const runtime = startLocationRuntime({ db: db.db, env: env(), logger: fakeLogger() });
    expect(vi.getTimerCount()).toBe(2);
    const shutdown = createShutdown({
      logger: fakeLogger(),
      maintenance: runtime,
      closeServer: async () => {},
      closeDb: async () => {},
      exit: () => {},
    });
    await shutdown('SIGTERM');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('定期的な処理に位置と天気の消去の手順を渡し、天気の処理に選んだ提供元を渡す', () => {
    const maintenance = { stop: vi.fn(), runOnce: vi.fn(async () => {}) };
    const weatherJob = { kick: vi.fn(), runOnce: vi.fn(async () => {}), stop: vi.fn() };
    const startMaintenanceSpy = vi.fn<typeof startMaintenance>(() => maintenance);
    const startWeatherJobSpy = vi.fn<typeof startWeatherJob>(() => weatherJob);
    const logger = fakeLogger();
    const runtime = startLocationRuntime({
      db: db.db,
      env: env({ WEATHER_PROVIDER: 'fixed' }),
      logger,
      startMaintenance: startMaintenanceSpy,
      startWeatherJob: startWeatherJobSpy,
    });

    expect(startMaintenanceSpy).toHaveBeenCalledWith(db.db, logger, { steps: [locationPurgeStep] });
    expect(startWeatherJobSpy).toHaveBeenCalledWith(expect.objectContaining({ db: db.db, logger }));
    expect(runtime.weatherJob).toBe(weatherJob);
    expect(runtime.maintenance).toBe(maintenance);
    expect(typeof runtime.locations.preview).toBe('function');

    runtime.stop();
    expect(maintenance.stop).toHaveBeenCalledOnce();
    expect(weatherJob.stop).toHaveBeenCalledOnce();
  });
});
