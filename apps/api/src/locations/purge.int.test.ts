// 位置と天気の消去の手順（design.md「LocationPurgeStep」）を、定期的な処理の 1 回の実行（runOnce）で、一時の DB で確かめる。
// 削除から 180 日を過ぎた投稿の位置と天気が、本文と同じ回で消えること（10.2）、
// 180 日に満たない投稿と削除済みでない投稿の行は残ること、
// 取ってから 7 日を過ぎた天気の使い回しの行が消え、7 日に満たない行は残ること、
// 件数が maintenance done に手順の名前で出ること、2 回目は何も変えないことを確かめる
import { fileURLToPath } from 'node:url';
import { createDb, eq, postLocations, posts, postWeather, runMigrations, users, weatherObservations, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { DELETED_CONTENT_RETENTION_DAYS } from '@menehune/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Logger } from '../http/logger';
import { startMaintenance } from '../posts/maintenance';
import { LOCATION_PURGE_STEP_NAME, locationPurgeStep, WEATHER_OBSERVATION_RETENTION_DAYS } from './purge';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const NOW = new Date('2026-12-18T12:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const TOKYO = { latitude: 35.681236, longitude: 139.767125 };

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

/** NOW から days 日と hours 時間だけ前の時刻 */
function ago(days: number, hours = 0): Date {
  return new Date(NOW.getTime() - days * DAY_MS - hours * HOUR_MS);
}

function fakeLogger() {
  return { info: vi.fn<Logger['info']>(), warn: vi.fn<Logger['warn']>(), error: vi.fn<Logger['error']>() } satisfies Logger;
}

async function createUser(): Promise<string> {
  const [user] = await handle.db
    .insert(users)
    .values({ name: '星を見る人', email: `${crypto.randomUUID()}@member.invalid` })
    .returning({ id: users.id });
  if (!user) throw new Error('user not created');
  return user.id;
}

/** 位置と天気のついた投稿を作る。withWeather が false なら天気を作らない（「国」の位置） */
async function insertPostWithLocation(
  authorId: string,
  values: Partial<typeof posts.$inferInsert> = {},
  withWeather = true,
): Promise<string> {
  const [row] = await handle.db
    .insert(posts)
    .values({ authorId, targetDate: '2026-06-01', body: '投稿の本文', guestVisible: true, createdAt: ago(400), ...values })
    .returning({ id: posts.id });
  if (!row) throw new Error('post not created');
  await handle.db.insert(postLocations).values({
    postId: row.id,
    exact: TOKYO,
    chosenPrecision: withWeather ? 'exact' : 'country',
    effectivePrecision: withWeather ? 'exact' : 'country',
    publicPoint: withWeather ? TOKYO : null,
    countryCode: 'JP',
    countryNameJa: '日本',
    countryNameEn: 'Japan',
    prefectureCode: '13',
    prefectureName: '東京都',
    municipalityName: '千代田区',
    timeZone: withWeather ? 'Asia/Tokyo' : null,
    updatedAt: ago(400),
  });
  if (withWeather) {
    await handle.db.insert(postWeather).values({
      postId: row.id,
      status: 'available',
      observedAt: ago(400),
      requestedAt: ago(400),
      nextAttemptAt: ago(400),
      condition: 'clear',
      temperatureC: 5,
      humidityPercent: 40,
      windSpeedMs: 2,
    });
  }
  return row.id;
}

async function insertObservation(gridLatE2: number, fetchedAt: Date): Promise<void> {
  await handle.db.insert(weatherObservations).values({
    gridLatE2,
    gridLonE2: 13975,
    observedAt: new Date('2026-12-01T00:00:00Z'),
    condition: 'cloudy',
    temperatureC: 3,
    humidityPercent: 55,
    windSpeedMs: 1.5,
    fetchedAt,
  });
}

async function hasLocation(postId: string): Promise<boolean> {
  return (await handle.db.select().from(postLocations).where(eq(postLocations.postId, postId))).length === 1;
}

async function hasWeather(postId: string): Promise<boolean> {
  return (await handle.db.select().from(postWeather).where(eq(postWeather.postId, postId))).length === 1;
}

async function observationGrids(): Promise<number[]> {
  const rows = await handle.db.select({ grid: weatherObservations.gridLatE2 }).from(weatherObservations);
  return rows.map((row) => row.grid).sort();
}

async function postBody(id: string): Promise<string | null> {
  const [row] = await handle.db.select({ body: posts.body }).from(posts).where(eq(posts.id, id));
  if (!row) throw new Error('post not found');
  return row.body;
}

describe('LocationPurgeStep', () => {
  it('手順の名前は 070 の件数の名前と重ならない', () => {
    expect(locationPurgeStep.name).toBe(LOCATION_PURGE_STEP_NAME);
    expect(['notices', 'posts', 'comments']).not.toContain(locationPurgeStep.name);
  });

  it('削除から 180 日を過ぎた投稿の位置と天気を本文と同じ回で消し、ほかは残す。古い天気の使い回しも消す (10.2)', async () => {
    const author = await createUser();
    const expiredPost = await insertPostWithLocation(author, { deletedAt: ago(DELETED_CONTENT_RETENTION_DAYS, 1), deletionReason: 'author' });
    const expiredCountryPost = await insertPostWithLocation(
      author,
      { deletedAt: ago(DELETED_CONTENT_RETENTION_DAYS + 30), deletionReason: 'withdrawal' },
      false,
    );
    const recentPost = await insertPostWithLocation(author, { deletedAt: ago(DELETED_CONTENT_RETENTION_DAYS - 1, 23), deletionReason: 'author' });
    const livePost = await insertPostWithLocation(author);
    // 天気の使い回し：取ってから 7 日を 1 時間過ぎた行は消え、7 日の 1 時間前と最近の行は残る
    await insertObservation(3570, ago(WEATHER_OBSERVATION_RETENTION_DAYS, 1));
    await insertObservation(3575, ago(WEATHER_OBSERVATION_RETENTION_DAYS - 1, 23));
    await insertObservation(3580, ago(0, 1));

    const logger = fakeLogger();
    const job = startMaintenance(handle.db, logger, { now: () => NOW, steps: [locationPurgeStep] });
    try {
      await job.runOnce();

      expect(logger.error).not.toHaveBeenCalled();
      // 件数は消した投稿の位置の行の数（天気の使い回しの行は数えない）
      expect(logger.info).toHaveBeenCalledWith('maintenance done', { notices: 0, posts: 2, comments: 0, [LOCATION_PURGE_STEP_NAME]: 2 });

      // 本文と同じ回で位置と天気が消える
      expect(await postBody(expiredPost)).toBeNull();
      expect(await hasLocation(expiredPost)).toBe(false);
      expect(await hasWeather(expiredPost)).toBe(false);
      expect(await postBody(expiredCountryPost)).toBeNull();
      expect(await hasLocation(expiredCountryPost)).toBe(false);
      // 投稿の行は残る（070 の論理削除）
      expect(await handle.db.select().from(posts).where(eq(posts.id, expiredPost))).toHaveLength(1);

      // 180 日に満たない投稿と、削除済みでない投稿の位置と天気は残る
      expect(await hasLocation(recentPost)).toBe(true);
      expect(await hasWeather(recentPost)).toBe(true);
      expect(await hasLocation(livePost)).toBe(true);
      expect(await hasWeather(livePost)).toBe(true);

      expect(await observationGrids()).toEqual([3575, 3580]);

      // 2 回目は何も変えない
      logger.info.mockClear();
      await job.runOnce();
      expect(logger.error).not.toHaveBeenCalled();
      expect(logger.info).toHaveBeenCalledWith('maintenance done', { notices: 0, posts: 0, comments: 0, [LOCATION_PURGE_STEP_NAME]: 0 });
      expect(await hasLocation(recentPost)).toBe(true);
      expect(await hasLocation(livePost)).toBe(true);
      expect(await observationGrids()).toEqual([3575, 3580]);
    } finally {
      job.stop();
    }
  });
});
