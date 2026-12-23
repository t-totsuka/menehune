// 天気の取得とやり直しの処理（design.md「WeatherJob」）のタイマーと間隔を、DB なしで確かめる。
// 起動の 1 分後に 1 回目、その後 5 分ごとに動き、stop で止まること、kick で動くこと、
// 失敗が投げずに weather failed のログになること（DB の誤りは引数を落とす）、やり直しの間隔の表（7.7）を確かめる
import type { Db } from '@menehune/db';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from '../http/logger';
import { createFixedWeatherProvider } from './weather-provider';
import { retryDelayMinutes, startWeatherJob } from './weather-job';

function fakeLogger() {
  return { info: vi.fn<Logger['info']>(), warn: vi.fn<Logger['warn']>(), error: vi.fn<Logger['error']>() } satisfies Logger;
}

/** どの操作でも投げる DB。1 回の実行は必ず失敗し、weather failed のログで回数を数えられる */
const failingDb = new Proxy(
  {},
  {
    get() {
      throw new Error('db unavailable');
    },
  },
) as Db;

describe('retryDelayMinutes', () => {
  it('失敗の回数に応じて 2、5、10、30、60 分、その後 60 分ごと', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 50].map(retryDelayMinutes)).toEqual([2, 5, 10, 30, 60, 60, 60, 60]);
  });
});

describe('startWeatherJob のタイマー', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('起動の 1 分後に 1 回目、その後 5 分ごとに動き、stop のあとは動かない', async () => {
    const logger = fakeLogger();
    const job = startWeatherJob({ db: failingDb, provider: createFixedWeatherProvider(), logger });
    await vi.advanceTimersByTimeAsync(59_999);
    expect(logger.error).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith('weather failed', expect.objectContaining({ err: expect.anything() }));
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(logger.error).toHaveBeenCalledTimes(2);
    job.stop();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  it('1 回目の前に stop すれば、一度も動かない', async () => {
    const logger = fakeLogger();
    const job = startWeatherJob({ db: failingDb, provider: createFixedWeatherProvider(), logger });
    job.stop();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(logger.error).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('DB の問い合わせの誤りは、引数（格子の値）を落としてログに出す', async () => {
    // pg の誤りの detail は行の値を含みうる（Failing row contains ...）
    const cause = Object.assign(new Error('connection terminated'), { code: '23502', detail: 'Failing row contains (3570, 13975)' });
    const queryError = Object.assign(new Error('Failed query: insert into "weather_observations" ...\nparams: 3570,13975'), {
      query: 'insert into "weather_observations" ...',
      params: [3570, 13975],
      cause,
    });
    const throwingDb = new Proxy(
      {},
      {
        get() {
          throw queryError;
        },
      },
    ) as Db;
    const logger = fakeLogger();
    const job = startWeatherJob({ db: throwingDb, provider: createFixedWeatherProvider(), logger });
    await job.runOnce();
    job.stop();
    expect(logger.error).toHaveBeenCalledWith('weather failed', {
      err: { name: 'Error', query: queryError.query, cause: { code: '23502', message: 'connection terminated' } },
    });
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('3570');
  });

  it('kick は待たずに 1 回動かし、runOnce は投げない', async () => {
    const logger = fakeLogger();
    const job = startWeatherJob({ db: failingDb, provider: createFixedWeatherProvider(), logger });
    expect(job.kick()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(0);
    expect(logger.error).toHaveBeenCalledTimes(1);
    await expect(job.runOnce()).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledTimes(2);
    job.stop();
  });
});
