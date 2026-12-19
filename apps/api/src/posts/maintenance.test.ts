// 定期的な処理（design.md「MaintenanceJob」）の動く時刻を、偽のタイマーで確かめる。
// 起動の 1 分後と、その後 1 時間ごとに動くこと、stop() で止まること、失敗はエラーのログに出して次の回にやり直すこと、
// 前の回が終わっていなければ重ねて動かないことを確かめる。DB の中身の変化は maintenance.int.test.ts が確かめる
import type { Db } from '@menehune/db';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from '../http/logger';
import { startMaintenance } from './maintenance';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const COUNTS = { notices: 1, posts: 2, comments: 3 };

/** transaction だけを持つ偽の DB。コールバックは呼ばず、決めた結果を返す */
function fakeDb(transaction: () => Promise<unknown>): { db: Db; transaction: ReturnType<typeof vi.fn> } {
  const fn = vi.fn(transaction);
  return { db: { transaction: fn } as unknown as Db, transaction: fn };
}

function fakeLogger() {
  return { info: vi.fn<Logger['info']>(), warn: vi.fn<Logger['warn']>(), error: vi.fn<Logger['error']>() } satisfies Logger;
}

let job: ReturnType<typeof startMaintenance> | undefined;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  job?.stop();
  job = undefined;
  vi.useRealTimers();
});

describe('startMaintenance の動く時刻', () => {
  it('起動の 1 分後に 1 回目が動き、その後 1 時間ごとに動く', async () => {
    const { db, transaction } = fakeDb(async () => COUNTS);
    const logger = fakeLogger();
    job = startMaintenance(db, logger);

    await vi.advanceTimersByTimeAsync(MINUTE_MS - 1);
    expect(transaction).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(transaction).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(HOUR_MS - 1);
    expect(transaction).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(transaction).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('消した件数を maintenance done のログに出す', async () => {
    const { db } = fakeDb(async () => COUNTS);
    const logger = fakeLogger();
    job = startMaintenance(db, logger);

    await vi.advanceTimersByTimeAsync(MINUTE_MS);

    expect(logger.info).toHaveBeenCalledWith('maintenance done', COUNTS);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('1 回目の前に stop() を呼ぶと、一度も動かない', async () => {
    const { db, transaction } = fakeDb(async () => COUNTS);
    job = startMaintenance(db, fakeLogger());

    job.stop();
    await vi.advanceTimersByTimeAsync(3 * HOUR_MS);

    expect(transaction).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('1 回目のあとに stop() を呼ぶと、それより後は動かない', async () => {
    const { db, transaction } = fakeDb(async () => COUNTS);
    job = startMaintenance(db, fakeLogger());

    await vi.advanceTimersByTimeAsync(MINUTE_MS);
    job.stop();
    await vi.advanceTimersByTimeAsync(3 * HOUR_MS);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('失敗はエラーのログに出して投げず、次の回にやり直す', async () => {
    const failure = new Error('db down');
    const { db, transaction } = fakeDb(async () => COUNTS);
    transaction.mockRejectedValueOnce(failure);
    const logger = fakeLogger();
    job = startMaintenance(db, logger);

    await vi.advanceTimersByTimeAsync(MINUTE_MS);
    expect(logger.error).toHaveBeenCalledWith('maintenance failed', { err: failure });
    expect(logger.info).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(logger.info).toHaveBeenCalledWith('maintenance done', COUNTS);
  });

  it('runOnce は失敗しても投げず、エラーのログに出す', async () => {
    const failure = new Error('db down');
    const { db } = fakeDb(async () => {
      throw failure;
    });
    const logger = fakeLogger();
    job = startMaintenance(db, logger);

    await expect(job.runOnce()).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith('maintenance failed', { err: failure });
  });

  it('前の回が終わっていなければ、重ねて動かない', async () => {
    let finish: (value: unknown) => void = () => {};
    const { db, transaction } = fakeDb(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const logger = fakeLogger();
    job = startMaintenance(db, logger);

    await vi.advanceTimersByTimeAsync(MINUTE_MS);
    expect(transaction).toHaveBeenCalledTimes(1);
    // 1 回目が終わらないまま、次の時刻が来る。runOnce も同じ回を待つ
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    const waiting = job.runOnce();
    expect(transaction).toHaveBeenCalledTimes(1);

    finish(COUNTS);
    await waiting;
    expect(logger.info).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(transaction).toHaveBeenCalledTimes(2);
  });
});
