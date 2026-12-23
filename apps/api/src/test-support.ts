// テストで API のアプリ（createApp）を作るための依存。テストのファイルだけが読む
import type { DbHandle } from '@menehune/db';
import type { AppDeps } from './app';
import { createAuth, type AuthConfig } from './auth/better-auth';
import { createMemberStore } from './auth/members';
import { parseTrustedProxies } from './http/client-ip';
import type { Logger } from './http/logger';
import { createGeoLookup } from './locations/geo-lookup';
import { createPostLocationService } from './locations/post-location-service';
import { createTimeZoneLookup } from './locations/time-zone';
import type { WeatherJob } from './locations/weather-job';
import { postsWithdrawalStep } from './posts/withdrawal';

export const TEST_WEB_ORIGIN = 'http://localhost:3000';
export const TEST_AUTH_SECRET = 'test-secret-0123456789abcdefghijklmnopqrstuvwxyz';
/** テストの「約 1 km」のずらしの鍵（LOCATION_FUZZ_SECRET。32 文字以上） */
export const TEST_LOCATION_FUZZ_SECRET = 'test-location-fuzz-secret-0123456789abcdef';

/** 何もしない天気の処理。テストは外部の提供元に出ず、タイマーも動かさない */
export function noopWeatherJob(): WeatherJob {
  return { kick: () => {}, runOnce: async () => {}, stop: () => {} };
}

export function testAuthConfig(overrides: Partial<AuthConfig> = {}): AuthConfig {
  return {
    webOrigin: TEST_WEB_ORIGIN,
    trustedOrigins: [TEST_WEB_ORIGIN, 'http://web:3000'],
    secret: TEST_AUTH_SECRET,
    google: { clientId: 'test-client-id.apps.googleusercontent.com', clientSecret: 'test-client-secret' },
    testLogin: false,
    ...overrides,
  };
}

export interface TestAppOptions {
  auth?: Partial<AuthConfig>;
  adminSubs?: ReadonlySet<string>;
  rateLimit?: AppDeps['rateLimit'];
  trustedProxies?: string;
  /** 天気の処理。既定は何もしない処理（noopWeatherJob）。kick を確かめるテストで差し替える */
  weatherJob?: WeatherJob;
}

/**
 * 本物の Better Auth と会員の読み書きで、AppDeps を作る（DB への接続は要求のときまで行わない）。
 * 退会の手順は server.ts と同じ一覧にし、HTTP の退会のテストでも投稿の退会の手順を通す。
 * 位置のサービスは本物の区域の判定（区域の表は各テストが loadGeoFixture で入れる）と時刻帯で作り、
 * 天気の処理は既定で何もしない
 */
export function testAppDeps(db: DbHandle, logger: Logger, options: TestAppOptions = {}): AppDeps {
  const authConfig = testAuthConfig(options.auth);
  const withdrawalSteps = [postsWithdrawalStep];
  return {
    db,
    logger,
    rateLimit: options.rateLimit ?? { read: { limit: 1000, windowSeconds: 60 }, write: { limit: 1000, windowSeconds: 60 } },
    trustedProxies: parseTrustedProxies(options.trustedProxies ?? ''),
    auth: createAuth(db.db, authConfig, logger),
    members: createMemberStore(db.db, { adminSubs: options.adminSubs ?? new Set(), withdrawalSteps, logger }),
    trustedOrigins: authConfig.trustedOrigins,
    withdrawalSteps,
    locations: createPostLocationService({
      db: db.db,
      geo: createGeoLookup(db.db),
      timeZones: createTimeZoneLookup(),
      logger,
      fuzzSecret: TEST_LOCATION_FUZZ_SECRET,
    }),
    weatherJob: options.weatherJob ?? noopWeatherJob(),
  };
}
