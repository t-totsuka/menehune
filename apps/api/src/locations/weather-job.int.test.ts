// 天気の取得とやり直しの処理（design.md「WeatherJob」）の 1 回の実行（runOnce）を、一時の DB で確かめる。
// 取得した値が写り、使い回しの表に入ること（7.1）、同じ格子と時刻の 2 件目は提供元を呼ばずに使い回すこと（7.10）、
// 失敗で回数が増え、次の試行が 2、5、10、30、60 分、その後 60 分ごとに延びること（7.6、7.7、11.5）、
// 24 時間で取得できないになること（7.8）、削除済みの投稿は選ばないこと（10.3）、
// 途中で要求の時刻が変わった行を上書きしないこと（7.2）、上限の応答でその回が止まること、
// 20 件までを古い順に選ぶこと、ログに件数だけが出て座標が出ないこと、重ねて動かないことを確かめる
import { fileURLToPath } from 'node:url';
import {
  createDb,
  eq,
  postLocations,
  posts,
  postWeather,
  runMigrations,
  users,
  weatherObservations,
  type DbHandle,
} from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import type { LatLon } from '@menehune/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from '../http/logger';
import { weatherGridOf } from './public-location';
import { createFixedWeatherProvider, type FetchResult, type WeatherProvider } from './weather-provider';
import { startWeatherJob } from './weather-job';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const NOW = new Date('2026-12-18T12:00:00Z');
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const OBSERVED_AT = new Date('2026-12-18T09:00:00Z');
/** 千代田区のあたり（国内）。公開位置の点として使う */
const TOKYO: LatLon = { latitude: 35.6941, longitude: 139.7536 };
/** パリ（国外） */
const PARIS: LatLon = { latitude: 48.8566, longitude: 2.3522 };

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let authorId: string;

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  const [user] = await handle.db
    .insert(users)
    .values({ name: '星を見る人', email: `${crypto.randomUUID()}@member.invalid` })
    .returning({ id: users.id });
  if (!user) throw new Error('user not created');
  authorId = user.id;
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

beforeEach(async () => {
  // 投稿は消さない（物理削除しない前提）。天気と位置と使い回しだけを空にして、テストごとに独立させる
  await handle.db.delete(postWeather);
  await handle.db.delete(postLocations);
  await handle.db.delete(weatherObservations);
});

function fakeLogger() {
  return { info: vi.fn<Logger['info']>(), warn: vi.fn<Logger['warn']>(), error: vi.fn<Logger['error']>() } satisfies Logger;
}

interface SeedOptions {
  point?: LatLon;
  domestic?: boolean;
  requestedAt?: Date;
  nextAttemptAt?: Date;
  attempts?: number;
  deletedAt?: Date | null;
}

/** 投稿と位置と取得を待つ天気の行を作り、投稿の id を返す（4.2 の保存の代わりに直接書く） */
async function seed(options: SeedOptions = {}): Promise<string> {
  const point = options.point ?? TOKYO;
  const domestic = options.domestic ?? true;
  const requestedAt = options.requestedAt ?? new Date(NOW.getTime() - 10 * MINUTE_MS);
  const [post] = await handle.db
    .insert(posts)
    .values({
      authorId,
      targetDate: '2026-12-18',
      body: '投稿の本文',
      guestVisible: true,
      createdAt: OBSERVED_AT,
      deletedAt: options.deletedAt ?? null,
      deletionReason: options.deletedAt ? 'author' : null,
    })
    .returning({ id: posts.id });
  if (!post) throw new Error('post not created');
  await handle.db.insert(postLocations).values({
    postId: post.id,
    exact: point,
    chosenPrecision: 'exact',
    effectivePrecision: 'exact',
    publicPoint: point,
    areaCode: null,
    countryCode: domestic ? 'JP' : 'FR',
    countryNameJa: domestic ? '日本' : 'フランス',
    countryNameEn: domestic ? 'Japan' : 'France',
    prefectureCode: domestic ? '13' : null,
    prefectureName: domestic ? '東京都' : null,
    municipalityName: domestic ? '千代田区' : null,
    timeZone: domestic ? 'Asia/Tokyo' : 'Europe/Paris',
    updatedAt: requestedAt,
  });
  await handle.db.insert(postWeather).values({
    postId: post.id,
    status: 'pending',
    observedAt: OBSERVED_AT,
    requestedAt,
    nextAttemptAt: options.nextAttemptAt ?? requestedAt,
    attempts: options.attempts ?? 0,
  });
  return post.id;
}

async function weatherOf(postId: string) {
  const [row] = await handle.db.select().from(postWeather).where(eq(postWeather.postId, postId));
  if (!row) throw new Error('weather not found');
  return row;
}

/** 呼ばれた引数を記録する差し替えの提供元 */
function scriptedProvider(next: (input: { point: LatLon; hour: Date; domestic: boolean }) => FetchResult | Promise<FetchResult>) {
  const fetchHour = vi.fn<WeatherProvider['fetchHour']>(async (input) => next(input));
  return { fetchHour } satisfies WeatherProvider;
}

const READING = { condition: 'rain', temperatureC: -1.5, humidityPercent: 88, windSpeedMs: 7.25 } as const;

function startJob(provider: WeatherProvider, logger = fakeLogger(), now: Date = NOW) {
  const job = startWeatherJob({ db: handle.db, provider, logger, now: () => now });
  return { job, logger };
}

describe('WeatherJob.runOnce', () => {
  it('取得した値を投稿の天気に写し、使い回しの表に格子と時刻で入れる（固定の提供元）', async () => {
    const postId = await seed();
    const { job, logger } = startJob(createFixedWeatherProvider());
    await job.runOnce();
    job.stop();

    const row = await weatherOf(postId);
    expect(row).toMatchObject({ status: 'available', condition: 'clear', humidityPercent: 55 });
    expect(row.temperatureC).toBeCloseTo(12.3, 5);
    expect(row.windSpeedMs).toBeCloseTo(2.4, 5);

    const grid = weatherGridOf(TOKYO);
    const cached = await handle.db.select().from(weatherObservations);
    expect(cached).toHaveLength(1);
    expect(cached[0]).toMatchObject({
      gridLatE2: Math.round(grid.latitude * 100),
      gridLonE2: Math.round(grid.longitude * 100),
      observedAt: OBSERVED_AT,
      condition: 'clear',
      fetchedAt: NOW,
    });
    expect(logger.info).toHaveBeenCalledWith('weather done', { fetched: 1, cached: 0, failed: 0, expired: 0 });
  });

  it('提供元には格子の点、観測の時刻、国内かどうかを渡す', async () => {
    await seed({ point: TOKYO, domestic: true });
    await seed({ point: PARIS, domestic: false, requestedAt: new Date(NOW.getTime() - 5 * MINUTE_MS) });
    const provider = scriptedProvider(() => ({ ok: true, reading: READING }));
    const { job } = startJob(provider);
    await job.runOnce();
    job.stop();

    expect(provider.fetchHour).toHaveBeenCalledTimes(2);
    expect(provider.fetchHour).toHaveBeenNthCalledWith(1, { point: weatherGridOf(TOKYO), hour: OBSERVED_AT, domestic: true }, NOW);
    expect(provider.fetchHour).toHaveBeenNthCalledWith(2, { point: weatherGridOf(PARIS), hour: OBSERVED_AT, domestic: false }, NOW);
  });

  it('同じ格子と時刻の 2 件目は使い回し、提供元を 1 回だけ呼ぶ（7.10）', async () => {
    const first = await seed({ point: TOKYO, requestedAt: new Date(NOW.getTime() - 20 * MINUTE_MS) });
    // 同じ 0.05° の格子に入る近くの点
    const second = await seed({ point: { latitude: 35.6952, longitude: 139.7541 }, requestedAt: new Date(NOW.getTime() - 10 * MINUTE_MS) });
    const provider = scriptedProvider(() => ({ ok: true, reading: READING }));
    const { job, logger } = startJob(provider);
    await job.runOnce();

    expect(provider.fetchHour).toHaveBeenCalledTimes(1);
    for (const id of [first, second]) {
      const row = await weatherOf(id);
      expect(row).toMatchObject({ status: 'available', condition: 'rain', humidityPercent: 88 });
      expect(row.temperatureC).toBeCloseTo(-1.5, 5);
    }
    expect(logger.info).toHaveBeenCalledWith('weather done', { fetched: 1, cached: 1, failed: 0, expired: 0 });

    // 別の回の新しい投稿も、表に残っている値を使い回す
    const third = await seed({ point: TOKYO });
    await job.runOnce();
    job.stop();
    expect(provider.fetchHour).toHaveBeenCalledTimes(1);
    expect((await weatherOf(third)).status).toBe('available');
  });

  it('失敗すると回数を増やし、次の試行を 2、5、10、30、60 分、その後 60 分ごとに延ばす（7.7、11.5）', async () => {
    const postId = await seed({ requestedAt: new Date(NOW.getTime() - HOUR_MS) });
    const provider = scriptedProvider(() => ({ ok: false, reason: 'unavailable' }));
    const expectedMinutes = [2, 5, 10, 30, 60, 60, 60];
    let now = NOW;
    for (const [index, minutes] of expectedMinutes.entries()) {
      const { job, logger } = startJob(provider, fakeLogger(), now);
      await job.runOnce();
      job.stop();
      const row = await weatherOf(postId);
      expect(row.status).toBe('pending');
      expect(row.attempts).toBe(index + 1);
      expect(row.nextAttemptAt).toEqual(new Date(now.getTime() + minutes * MINUTE_MS));
      expect(logger.info).toHaveBeenCalledWith('weather done', { fetched: 0, cached: 0, failed: 1, expired: 0 });
      // 次の試行の時刻より前は選ばない
      const early = startJob(provider, fakeLogger(), new Date(row.nextAttemptAt.getTime() - 1000));
      await early.job.runOnce();
      early.job.stop();
      expect((await weatherOf(postId)).attempts).toBe(index + 1);
      now = row.nextAttemptAt;
    }
    expect(provider.fetchHour).toHaveBeenCalledTimes(expectedMinutes.length);
  });

  it('要求から 24 時間を過ぎた取得を待つ天気は取得できないにし、提供元を呼ばない（7.8）', async () => {
    const expired = await seed({ requestedAt: new Date(NOW.getTime() - 24 * HOUR_MS) });
    const justBefore = await seed({ requestedAt: new Date(NOW.getTime() - 24 * HOUR_MS + 1000), nextAttemptAt: new Date(NOW.getTime() + HOUR_MS) });
    const provider = scriptedProvider(() => ({ ok: true, reading: READING }));
    const { job, logger } = startJob(provider);
    await job.runOnce();
    job.stop();

    expect((await weatherOf(expired)).status).toBe('unavailable');
    expect((await weatherOf(justBefore)).status).toBe('pending');
    expect(provider.fetchHour).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith('weather done', { fetched: 0, cached: 0, failed: 0, expired: 1 });
  });

  it('削除済みの投稿の天気は選ばない（10.3）', async () => {
    const deleted = await seed({ deletedAt: new Date(NOW.getTime() - MINUTE_MS) });
    const provider = scriptedProvider(() => ({ ok: true, reading: READING }));
    const { job } = startJob(provider);
    await job.runOnce();
    job.stop();

    expect(provider.fetchHour).not.toHaveBeenCalled();
    expect(await weatherOf(deleted)).toMatchObject({ status: 'pending', attempts: 0 });
  });

  it('取得の途中で要求の時刻が変わった行（地点の変更）は、成功でも失敗でも上書きしない（7.2）', async () => {
    const succeeded = await seed({ requestedAt: new Date(NOW.getTime() - 20 * MINUTE_MS) });
    const failed = await seed({ point: PARIS, domestic: false, requestedAt: new Date(NOW.getTime() - 10 * MINUTE_MS) });
    const reRequestedAt = new Date(NOW.getTime() - 1000);
    // 提供元の待ちの間に、保存が天気を作り直した（要求の時刻と次の試行が新しくなる）
    const reRequest = async (postId: string) => {
      await handle.db
        .update(postWeather)
        .set({ requestedAt: reRequestedAt, nextAttemptAt: reRequestedAt, attempts: 0 })
        .where(eq(postWeather.postId, postId));
    };
    const provider = scriptedProvider(async (input) => {
      if (input.domestic) {
        await reRequest(succeeded);
        return { ok: true, reading: READING };
      }
      await reRequest(failed);
      return { ok: false, reason: 'unavailable' };
    });
    const { job } = startJob(provider);
    await job.runOnce();
    job.stop();

    expect(await weatherOf(succeeded)).toMatchObject({ status: 'pending', condition: null, attempts: 0, requestedAt: reRequestedAt });
    expect(await weatherOf(failed)).toMatchObject({ status: 'pending', attempts: 0, nextAttemptAt: reRequestedAt });
  });

  it('上限（rate-limited）を受けたら、その行を失敗にして、その回の残りを止める', async () => {
    const first = await seed({ point: TOKYO, requestedAt: new Date(NOW.getTime() - 30 * MINUTE_MS) });
    const second = await seed({ point: PARIS, domestic: false, requestedAt: new Date(NOW.getTime() - 20 * MINUTE_MS) });
    const third = await seed({ point: { latitude: 43.06, longitude: 141.35 }, requestedAt: new Date(NOW.getTime() - 10 * MINUTE_MS) });
    const provider = scriptedProvider(() => ({ ok: false, reason: 'rate-limited' }));
    const { job, logger } = startJob(provider);
    await job.runOnce();
    job.stop();

    expect(provider.fetchHour).toHaveBeenCalledTimes(1);
    expect(await weatherOf(first)).toMatchObject({ status: 'pending', attempts: 1, nextAttemptAt: new Date(NOW.getTime() + 2 * MINUTE_MS) });
    expect(await weatherOf(second)).toMatchObject({ status: 'pending', attempts: 0 });
    expect(await weatherOf(third)).toMatchObject({ status: 'pending', attempts: 0 });
    expect(logger.info).toHaveBeenCalledWith('weather done', { fetched: 0, cached: 0, failed: 1, expired: 0 });
  });

  it('1 回に 20 件までを、要求の古い順に選ぶ', async () => {
    // 格子が重ならないよう 0.1° ずつずらし、要求の時刻は i が大きいほど新しい。作る順は逆にする
    const ids: string[] = Array.from({ length: 21 }, () => '');
    for (let i = 20; i >= 0; i--) {
      ids[i] = await seed({
        point: { latitude: 30 + i * 0.1, longitude: 135 },
        requestedAt: new Date(NOW.getTime() - (60 - i) * MINUTE_MS),
      });
    }
    const provider = scriptedProvider(() => ({ ok: true, reading: READING }));
    const { job } = startJob(provider);
    await job.runOnce();
    job.stop();

    expect(provider.fetchHour).toHaveBeenCalledTimes(20);
    const latitudes = provider.fetchHour.mock.calls.map(([input]) => input.point.latitude);
    expect(latitudes).toEqual(Array.from({ length: 20 }, (_, i) => weatherGridOf({ latitude: 30 + i * 0.1, longitude: 135 }).latitude));
    for (const [i, id] of ids.entries()) {
      expect((await weatherOf(id)).status).toBe(i < 20 ? 'available' : 'pending');
    }
  });

  it('ログには件数と誤りだけを出し、座標を出さない', async () => {
    await seed({ point: TOKYO });
    await seed({ point: PARIS, domestic: false });
    const provider = scriptedProvider((input) => (input.domestic ? { ok: true, reading: READING } : { ok: false, reason: 'invalid-response' }));
    const { job, logger } = startJob(provider);
    await job.runOnce();
    job.stop();

    const logged = JSON.stringify([...logger.info.mock.calls, ...logger.warn.mock.calls, ...logger.error.mock.calls]);
    for (const value of [TOKYO.latitude, TOKYO.longitude, PARIS.latitude, PARIS.longitude]) {
      expect(logged).not.toContain(String(value));
      expect(logged).not.toContain(value.toFixed(2));
    }
    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith('weather done', { fetched: 1, cached: 0, failed: 1, expired: 0 });
  });

  it('動いている間の kick と runOnce は重ねて動かさず、終わったあとの 1 回にまとめる', async () => {
    const postId = await seed();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const provider = scriptedProvider(async () => {
      await gate;
      return { ok: true, reading: READING };
    });
    const { job, logger } = startJob(provider);
    const first = job.runOnce();
    job.kick();
    const second = job.runOnce();
    expect(second).not.toBe(first);
    expect(job.runOnce()).toBe(second);
    await vi.waitFor(() => expect(provider.fetchHour).toHaveBeenCalledTimes(1));
    release();
    await first;
    await second;
    job.stop();

    // あとの回は、写し終えた行を選ばない
    expect(provider.fetchHour).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledTimes(2);
    expect(logger.info).toHaveBeenLastCalledWith('weather done', { fetched: 0, cached: 0, failed: 0, expired: 0 });
    expect((await weatherOf(postId)).status).toBe('available');
  });
});
