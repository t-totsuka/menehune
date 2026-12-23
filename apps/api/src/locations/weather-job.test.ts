// 天気の取得とやり直しの処理（design.md「WeatherJob」）のタイマーと間隔を、DB なしで確かめる。
// 起動の 1 分後に 1 回目、その後 5 分ごとに動き、stop で止まること、kick で動くこと、
// 動いている間の kick と runOnce は、終わったあとに 1 回だけまとめて動かし直すこと（stop で取り消す）、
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

/**
 * 1 回の実行の始まり（期限切れの pending を unavailable にする update）を止めておける DB。
 * update を呼んだ回数で実行の回数を数え、releaseNext で止めている実行を 1 つ進める（どの問い合わせも 0 行を返す）
 */
function controllableDb() {
  const held: Array<() => void> = [];
  let started = 0;
  const chain = (gated: boolean): unknown =>
    new Proxy(() => undefined, {
      get(_target, prop) {
        if (prop === 'then') {
          return (resolve: (rows: unknown[]) => void) => {
            if (gated) held.push(() => resolve([]));
            else resolve([]);
          };
        }
        return () => chain(gated);
      },
    });
  const db = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'update') started += 1;
        return () => chain(prop === 'update');
      },
    },
  ) as Db;
  return {
    db,
    started: () => started,
    releaseNext: () => {
      const next = held.shift();
      if (!next) throw new Error('no run is held');
      next();
    },
  };
}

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

  it('動いている間の kick と runOnce は、終わったあとに 1 回だけまとめて動かし直す', async () => {
    const control = controllableDb();
    const logger = fakeLogger();
    const job = startWeatherJob({ db: control.db, provider: createFixedWeatherProvider(), logger });
    const first = job.runOnce();
    await vi.advanceTimersByTimeAsync(0);
    expect(control.started()).toBe(1);
    // 動いている間の要求は重ねて動かさず、何回呼んでも次の 1 回にまとめる
    job.kick();
    job.kick();
    const queued = job.runOnce();
    expect(job.runOnce()).toBe(queued);
    expect(queued).not.toBe(first);
    await vi.advanceTimersByTimeAsync(0);
    expect(control.started()).toBe(1);

    control.releaseNext();
    await first;
    await vi.advanceTimersByTimeAsync(0);
    expect(control.started()).toBe(2);
    expect(logger.info).toHaveBeenCalledTimes(1);

    // まとめた要求の promise は、あとの回が終わってから解ける
    let settled = false;
    void queued.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    control.releaseNext();
    await queued;
    expect(logger.info).toHaveBeenCalledTimes(2);
    expect(logger.info).toHaveBeenLastCalledWith('weather done', { fetched: 0, cached: 0, failed: 0, expired: 0 });

    // あとの回の間に要求がなければ、それ以上は動かない
    await vi.advanceTimersByTimeAsync(0);
    expect(control.started()).toBe(2);
    job.stop();
  });

  it('動いていないときの kick は、すぐに 1 回だけ動かす（あとの回を残さない）', async () => {
    const control = controllableDb();
    const logger = fakeLogger();
    const job = startWeatherJob({ db: control.db, provider: createFixedWeatherProvider(), logger });
    job.kick();
    await vi.advanceTimersByTimeAsync(0);
    expect(control.started()).toBe(1);
    control.releaseNext();
    await vi.advanceTimersByTimeAsync(0);
    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(control.started()).toBe(1);
    job.stop();
  });

  it('stop は、まとめて待っている次の回を取り消す', async () => {
    const control = controllableDb();
    const logger = fakeLogger();
    const job = startWeatherJob({ db: control.db, provider: createFixedWeatherProvider(), logger });
    const first = job.runOnce();
    await vi.advanceTimersByTimeAsync(0);
    job.kick();
    const queued = job.runOnce();
    job.stop();
    control.releaseNext();
    await first;
    await expect(queued).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(control.started()).toBe(1);
    expect(logger.info).toHaveBeenCalledTimes(1);
  });
});
