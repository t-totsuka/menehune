// テストで API のアプリ（createApp）を作るための依存。テストのファイルだけが読む
import type { DbHandle } from '@menehune/db';
import type { AppDeps } from './app';
import { createAuth, type AuthConfig } from './auth/better-auth';
import { createMemberStore } from './auth/members';
import { parseTrustedProxies } from './http/client-ip';
import type { Logger } from './http/logger';
import { postsWithdrawalStep } from './posts/withdrawal';

export const TEST_WEB_ORIGIN = 'http://localhost:3000';
export const TEST_AUTH_SECRET = 'test-secret-0123456789abcdefghijklmnopqrstuvwxyz';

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
}

/**
 * 本物の Better Auth と会員の読み書きで、AppDeps を作る（DB への接続は要求のときまで行わない）。
 * 退会の手順は server.ts と同じ一覧にし、HTTP の退会のテストでも投稿の退会の手順を通す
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
  };
}
