// Starts the API on Node (`pnpm --filter @menehune/api dev` / Compose `api`).
// The API starts even when the DB is down: /api/health then answers 503 (1.6).
// 退会の手順に投稿の退会の手順（postsWithdrawalStep）を入れ、定期的な処理（MaintenanceJob）を始める。
// 位置と天気（080）：環境変数で選んだ天気の提供元で天気の処理（WeatherJob）を始め、定期的な処理に位置と天気の消去の手順を渡す。
// 起動時に区域のデータの版の記録を確かめ、なければ警告のログを出す（API は起動を続ける）。
// 終わるときは shutdown.ts の順（定期的な処理と天気の処理のタイマーを止める → 受け付けを閉じる → DB を閉じる）で止める
import { serve } from '@hono/node-server';
import { createDb } from '@menehune/db';
import { createApp } from './app';
import { createAuth } from './auth/better-auth';
import { createMemberStore, type WithdrawalStep } from './auth/members';
import { loadApiEnv } from './env';
import { createLogger } from './http/logger';
import { checkGeoDatasets, startLocationRuntime } from './locations/runtime';
import { postsWithdrawalStep } from './posts/withdrawal';
import { createShutdown } from './shutdown';

const env = loadApiEnv();
const logger = createLogger();
const db = createDb(env.DATABASE_URL);
const auth = createAuth(
  db.db,
  {
    webOrigin: env.WEB_ORIGIN,
    trustedOrigins: env.TRUSTED_WEB_ORIGINS,
    secret: env.BETTER_AUTH_SECRET,
    google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET },
    testLogin: env.AUTH_TEST_LOGIN === 'enabled',
  },
  logger,
);
// 退会のトランザクションの中で、users の行を消す前に呼ぶ処理（070：投稿とコメントを削除済みにする。12.1、12.6）
const withdrawalSteps: readonly WithdrawalStep[] = [postsWithdrawalStep];
const members = createMemberStore(db.db, { adminSubs: env.ADMIN_GOOGLE_SUBS, withdrawalSteps, logger });
// 位置のサービス、天気の処理（起動の 1 分後と、その後 5 分ごと）、定期的な処理（起動の 1 分後と、その後 1 時間ごと）。
// 定期的な処理は、保持の期間を過ぎたお知らせと削除した本文（3.7、10.14、12.4）に加えて、位置と天気を消す（10.2）。
// API は 1 台だけで動かす前提。2 台以上にするときは advisory lock を足す
const locationRuntime = startLocationRuntime({ db: db.db, env, logger });
const app = createApp({
  db,
  logger,
  rateLimit: { read: env.RATE_LIMIT_READ, write: env.RATE_LIMIT_WRITE },
  trustedProxies: env.TRUSTED_PROXIES,
  auth,
  members,
  trustedOrigins: env.TRUSTED_WEB_ORIGINS,
  withdrawalSteps,
  locations: locationRuntime.locations,
  weatherJob: locationRuntime.weatherJob,
});

const server = serve({ fetch: app.fetch, port: env.API_PORT, hostname: '0.0.0.0' }, (info) => {
  logger.info('listening', { port: info.port });
});

// 区域のデータを取り込んだかを確かめる。なければ警告だけ出し、起動は止めない（投げない）
void checkGeoDatasets(db.db, logger);

const shutdown = createShutdown({
  logger,
  // 定期的な処理と天気の処理の、両方のタイマーを止める
  maintenance: locationRuntime,
  closeServer: () => new Promise<void>((resolve) => server.close(() => resolve())),
  closeDb: () => db.close(),
  exit: (code) => process.exit(code),
});
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));
