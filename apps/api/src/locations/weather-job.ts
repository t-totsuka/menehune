// 天気の取得とやり直しの処理（design.md「WeatherJob」）(7.1, 7.2, 7.6, 7.7, 7.8, 7.10, 10.3, 11.5)。
// server.ts が startWeatherJob({ db, provider, logger }) を呼び、投稿の保存のあとに kick()、終わるときの処理から stop() を呼ぶ。
// 起動の 1 分後に 1 回目が動き、その後 5 分ごとに動く。1 回の実行で次を行う
//   1. 要求から 24 時間を過ぎた pending を unavailable にする（7.8）
//   2. 次の試行の時刻を過ぎた pending を、削除済みでない投稿だけ（10.3）、要求の古い順に 20 件まで選ぶ
//   3. 1 件ずつ、公開位置の 0.05° の格子の点と観測の時刻で weather_observations を引き、あれば写す（7.10）。
//      なければ提供元に格子の点を渡して求め（4.4）、成功したら weather_observations に入れてから写す。
//      失敗したら attempts を 1 増やし、次の試行を 2、5、10、30、60 分、その後 60 分ごとに延ばす（7.7）
//   4. 上限（rate-limited）を受けたら、その行を失敗にしてから、その回の残りを止める（Performance の無料の枠）
// 写すときと失敗を書くときは、status が pending で requested_at が選んだときと同じ行だけを更新する
// （提供元を待つ間に地点か精度が変わり、天気が作り直された行を上書きしない。7.2）。
// 失敗しても投稿の保存には関わらない（7.6）。提供元は投げない（11.5）が、DB の失敗は logger.error に出し、
// 投げずに次の回にやり直す（runOnce も投げない）。
// ログには件数と誤りだけを出し、座標を出さない（DB の誤りは引数の値を落として出す）。
// 前の回が終わっていなければ重ねて動かさず、その間の要求は終わったあとの 1 回にまとめる。API は 1 台だけで動かす前提
import {
  and,
  asc,
  eq,
  isNotNull,
  lte,
  postLocations,
  posts,
  postWeather,
  sql,
  weatherObservations,
  type Db,
} from '@menehune/db';
import { WEATHER_RETRY_WINDOW_HOURS, type LatLon } from '@menehune/shared';
import type { Logger } from '../http/logger';
import { undeletedPostsCondition } from '../posts/visibility';
import { weatherGridOf } from './public-location';
import type { WeatherProvider, WeatherReading } from './weather-provider';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const FIRST_DELAY_MS = MINUTE_MS;
const INTERVAL_MS = 5 * MINUTE_MS;
/** 1 回に選ぶ件数の上限 */
const BATCH_SIZE = 20;
/** やり直しの間隔（分）。n 回目の失敗のあとに n 番目を使い、表を超えたら最後の値を使い続ける */
const RETRY_DELAYS_MINUTES = [2, 5, 10, 30, 60] as const;

export interface WeatherJob {
  /** 保存のあとに呼ぶ（待たない）。動いていれば、終わったあとにもう 1 回だけ動かす（runOnce と同じ） */
  kick(): void;
  /** 1 回動かす。動いていれば、終わったあとの 1 回（何回呼んでも 1 回にまとめる）の終わりを待つ。投げない */
  runOnce(): Promise<void>;
  /** タイマーを止め、まとめて待っている次の回を取り消す（動いている回は最後まで動く） */
  stop(): void;
}

/** 1 回の実行の件数 */
interface WeatherCounts {
  fetched: number;
  cached: number;
  failed: number;
  expired: number;
}

/** attempts 回目の失敗のあとに、次の試行まで待つ分（7.7） */
export function retryDelayMinutes(attempts: number): number {
  const index = Math.min(Math.max(attempts, 1), RETRY_DELAYS_MINUTES.length) - 1;
  return RETRY_DELAYS_MINUTES[index] ?? 60;
}

/** 格子の点を weather_observations の整数（× 100）にする */
function gridKey(grid: LatLon): { gridLatE2: number; gridLonE2: number } {
  return { gridLatE2: Math.round(grid.latitude * 100), gridLonE2: Math.round(grid.longitude * 100) };
}

/**
 * ログに出す誤り。Drizzle の問い合わせの誤りは文に引数（格子の値など）を含むので、
 * 文と原因（pg の誤り）だけを残す
 */
function errorForLog(err: unknown): unknown {
  if (err instanceof Error && 'params' in err && 'query' in err) {
    // pg の誤りの detail（Failing row contains ...）は行の値を含みうるので、cause は code と message だけ残す
    const cause = err.cause as { code?: unknown; message?: unknown } | undefined;
    return {
      name: err.name,
      query: (err as { query: unknown }).query,
      cause: cause ? { code: cause.code, message: cause.message } : undefined,
    };
  }
  return err;
}

async function expirePending(db: Db, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - WEATHER_RETRY_WINDOW_HOURS * HOUR_MS);
  const rows = await db
    .update(postWeather)
    .set({ status: 'unavailable' })
    .where(and(eq(postWeather.status, 'pending'), lte(postWeather.requestedAt, cutoff)))
    .returning({ postId: postWeather.postId });
  return rows.length;
}

async function selectDue(db: Db, now: Date) {
  return db
    .select({
      postId: postWeather.postId,
      observedAt: postWeather.observedAt,
      // 選んだときの要求の時刻。JS の Date はマイクロ秒を落とすので、DB の値の文字列のまま比べる
      requestedAt: sql<string>`${postWeather.requestedAt}::text`,
      attempts: postWeather.attempts,
      publicPoint: postLocations.publicPoint,
      countryCode: postLocations.countryCode,
      prefectureCode: postLocations.prefectureCode,
    })
    .from(postWeather)
    .innerJoin(postLocations, eq(postLocations.postId, postWeather.postId))
    .innerJoin(posts, eq(posts.id, postWeather.postId))
    // 「国」の位置には天気の行を作らない（公開位置の点がない）。もしあっても選ばず、24 時間で取得できないになる
    .where(
      and(
        eq(postWeather.status, 'pending'),
        lte(postWeather.nextAttemptAt, now),
        isNotNull(postLocations.publicPoint),
        undeletedPostsCondition(),
      ),
    )
    .orderBy(asc(postWeather.requestedAt), asc(postWeather.postId))
    .limit(BATCH_SIZE);
}

type DueRow = Awaited<ReturnType<typeof selectDue>>[number];

/** 選んだときと同じ状態と要求の時刻の行だけ（7.2） */
function sameRequest(row: DueRow) {
  return and(
    eq(postWeather.postId, row.postId),
    eq(postWeather.status, 'pending'),
    sql`${postWeather.requestedAt} = ${row.requestedAt}::timestamptz`,
  );
}

async function lookupCache(db: Db, grid: LatLon, observedAt: Date): Promise<WeatherReading | null> {
  const key = gridKey(grid);
  const [cached] = await db
    .select({
      condition: weatherObservations.condition,
      temperatureC: weatherObservations.temperatureC,
      humidityPercent: weatherObservations.humidityPercent,
      windSpeedMs: weatherObservations.windSpeedMs,
    })
    .from(weatherObservations)
    .where(
      and(
        eq(weatherObservations.gridLatE2, key.gridLatE2),
        eq(weatherObservations.gridLonE2, key.gridLonE2),
        eq(weatherObservations.observedAt, observedAt),
      ),
    );
  return cached ?? null;
}

async function storeCache(db: Db, grid: LatLon, observedAt: Date, reading: WeatherReading, now: Date): Promise<void> {
  await db
    .insert(weatherObservations)
    .values({ ...gridKey(grid), observedAt, ...reading, fetchedAt: now })
    .onConflictDoNothing();
}

async function copyReading(db: Db, row: DueRow, reading: WeatherReading): Promise<void> {
  await db
    .update(postWeather)
    .set({
      status: 'available',
      condition: reading.condition,
      temperatureC: reading.temperatureC,
      // 湿度は整数の列。提供元は整数を返すが、念のため丸める
      humidityPercent: Math.round(reading.humidityPercent),
      windSpeedMs: reading.windSpeedMs,
    })
    .where(sameRequest(row));
}

async function recordFailure(db: Db, row: DueRow, now: Date): Promise<void> {
  const attempts = row.attempts + 1;
  await db
    .update(postWeather)
    .set({ attempts, nextAttemptAt: new Date(now.getTime() + retryDelayMinutes(attempts) * MINUTE_MS) })
    .where(sameRequest(row));
}

async function runBatch(db: Db, provider: WeatherProvider, now: Date): Promise<WeatherCounts> {
  const counts: WeatherCounts = { fetched: 0, cached: 0, failed: 0, expired: await expirePending(db, now) };
  const due = await selectDue(db, now);
  for (const row of due) {
    // 選ぶ条件で除いているので、ここには来ない（型のための確かめ）
    if (row.publicPoint === null) continue;
    const grid = weatherGridOf(row.publicPoint);
    const cached = await lookupCache(db, grid, row.observedAt);
    if (cached) {
      await copyReading(db, row, cached);
      counts.cached += 1;
      continue;
    }
    const domestic = row.countryCode === 'JP' || row.prefectureCode !== null;
    const result = await provider.fetchHour({ point: grid, hour: row.observedAt, domestic }, now);
    if (result.ok) {
      await storeCache(db, grid, row.observedAt, result.reading, now);
      await copyReading(db, row, result.reading);
      counts.fetched += 1;
      continue;
    }
    await recordFailure(db, row, now);
    counts.failed += 1;
    if (result.reason === 'rate-limited') break;
  }
  return counts;
}

export function startWeatherJob(deps: { db: Db; provider: WeatherProvider; logger: Logger; now?: () => Date }): WeatherJob {
  const { db, provider, logger } = deps;
  const now = deps.now ?? (() => new Date());
  let running: Promise<void> | null = null;
  // 動いている間に来た要求（kick と runOnce）をまとめた、次の 1 回。今の回が終わったら動く
  let queued: Promise<void> | null = null;
  let stopped = false;
  let interval: ReturnType<typeof setInterval> | null = null;

  const start = (): Promise<void> => {
    running = (async () => {
      try {
        const counts = await runBatch(db, provider, now());
        logger.info('weather done', { ...counts });
      } catch (err) {
        logger.error('weather failed', { err: errorForLog(err) });
      } finally {
        running = null;
      }
    })();
    return running;
  };

  // 動いている回が選んだあとに入った行を次の 5 分ごとの回まで待たせないよう、動いている間の要求は捨てずに、
  // 終わったあとにもう 1 回だけ動かす（何回来ても 1 回にまとめる。重ねて動かさない）。
  // まとめた回を待っている間は、今の回が終わってもすぐには動かさない（まとめた回と重ねないため）
  const runOnce = (): Promise<void> => {
    if (queued) return queued;
    if (!running) return start();
    queued = running.then(() => {
      queued = null;
      // stop のあとは、待っていた回を動かさない
      return stopped ? undefined : start();
    });
    return queued;
  };

  // 処理の終わりを待たせないよう unref する（テストと、SIGTERM のあとの終了のため）
  const first = setTimeout(() => {
    void runOnce();
    interval = setInterval(() => void runOnce(), INTERVAL_MS);
    interval.unref?.();
  }, FIRST_DELAY_MS);
  first.unref?.();

  return {
    kick() {
      void runOnce();
    },
    runOnce,
    stop() {
      stopped = true;
      clearTimeout(first);
      if (interval) clearInterval(interval);
      interval = null;
    },
  };
}
