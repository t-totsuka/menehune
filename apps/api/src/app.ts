// The API application (design.md "ApiApp"). Routes are added under /api with one chain of
// .route() calls, so that AppType keeps every route's types for the web app's typed client:
//   .route('/health', healthRoute(deps)).route('/{spec}', {spec}Route(deps))
// Add a spec's routes by appending one .route() to the chain below.
// Middleware order: request log -> sender (clientIp) -> rate limits -> routes.
// The member (c.var.member) is read per route with memberMiddleware (060 design.md "MemberHttp").
import type { DbHandle } from '@menehune/db';
import { Hono } from 'hono';
import type { AuthService } from './auth/better-auth';
import type { MemberStore, WithdrawalStep } from './auth/members';
import { clientIpMiddleware, type ClientIpEnv, type TrustedProxies } from './http/client-ip';
import { errorHandler, handleNotFound } from './http/errors';
import { requestLogger, type Logger } from './http/logger';
import type { MemberEnv } from './http/member';
import { rateLimitMiddleware, type RateLimitConfig } from './http/rate-limit';
import type { PostLocationService } from './locations/post-location-service';
import type { WeatherJob } from './locations/weather-job';
import { almanacRoute } from './routes/almanac';
import { astronomyEventsRoute } from './routes/astronomy-events';
import { authUsersRoute } from './routes/auth-users';
import { healthRoute } from './routes/health';
import { locationRoute } from './routes/post-location-weather';
import { postsCommentsRoute } from './routes/posts-comments';

export interface AppDeps {
  db: DbHandle;
  logger: Logger;
  rateLimit: RateLimitConfig;
  trustedProxies: TrustedProxies;
  /** Better Auth（createAuth）。/api/auth の許可の一覧とセッションの読み取りに使う */
  auth: AuthService;
  /** 会員の読み書き（createMemberStore。withdrawalSteps と同じ一覧で作る） */
  members: MemberStore;
  /** 変更の要求で許す origin（TRUSTED_WEB_ORIGINS。WEB_ORIGIN を含む） */
  trustedOrigins: readonly string[];
  /** 退会のトランザクションの中で呼ぶ処理の一覧。本 spec では空。server.ts が members を作るときに渡す */
  withdrawalSteps: readonly WithdrawalStep[];
  /** 投稿の位置のサービス（createPostLocationService）。地点の確かめと、投稿の位置の保存と読み出しに使う（080） */
  locations: PostLocationService;
  /** 天気の取得の処理（startWeatherJob）。位置の保存のあとに kick する（080） */
  weatherJob: WeatherJob;
  /** 現在時刻（投稿の対象日の範囲と回数の上限に使う）。既定は実行時の時計。テストで差し替える */
  now?: () => Date;
}

export type AppEnv = ClientIpEnv & MemberEnv;

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>().basePath('/api');
  app.use('*', requestLogger(deps.logger));
  app.use('*', clientIpMiddleware(deps.trustedProxies));
  app.use('*', ...rateLimitMiddleware(deps.rateLimit));
  app.onError(errorHandler(deps.logger));
  app.notFound(handleNotFound);
  return app
    .route('/health', healthRoute(deps))
    .route('/astronomy', astronomyEventsRoute({ logger: deps.logger }))
    .route('/almanac', almanacRoute({ logger: deps.logger }))
    .route('/', authUsersRoute(deps))
    .route('/', postsCommentsRoute(deps))
    .route('/', locationRoute(deps));
}

/** The app's type, imported by the web app with `import type` only. */
export type AppType = ReturnType<typeof createApp>;
