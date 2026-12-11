import { describe, expect, it } from 'vitest';
import { apiEnvSchema } from './env';

const VALID = {
  DATABASE_URL: 'postgres://app:app@db:5432/menehune',
  API_PORT: '8787',
  TRUSTED_PROXIES: '172.16.0.0/12',
  RATE_LIMIT_READ: '300/60',
  RATE_LIMIT_WRITE: '30/60',
};

describe('apiEnvSchema', () => {
  it('returns typed settings for valid values', () => {
    const env = apiEnvSchema.parse(VALID);
    expect(env).toMatchObject({
      DATABASE_URL: 'postgres://app:app@db:5432/menehune',
      API_PORT: 8787,
      RATE_LIMIT_READ: { limit: 300, windowSeconds: 60 },
      RATE_LIMIT_WRITE: { limit: 30, windowSeconds: 60 },
    });
    expect(env.TRUSTED_PROXIES.has('172.18.0.3')).toBe(true);
  });

  it('rejects a missing DATABASE_URL, a non-postgres URL and a bad port', () => {
    expect(apiEnvSchema.safeParse({ ...VALID, DATABASE_URL: undefined }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ ...VALID, DATABASE_URL: 'http://db' }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ ...VALID, API_PORT: '0' }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ ...VALID, API_PORT: 'abc' }).success).toBe(false);
  });

  it('rejects invalid rate limits and trusted proxies', () => {
    expect(apiEnvSchema.safeParse({ ...VALID, RATE_LIMIT_READ: '300' }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ ...VALID, RATE_LIMIT_WRITE: '0/60' }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ ...VALID, TRUSTED_PROXIES: 'nope' }).success).toBe(false);
  });

  it('誤りには書き方の案内を付け、受け取った値は含めない', () => {
    const rate = apiEnvSchema.safeParse({ ...VALID, RATE_LIMIT_READ: '300' });
    expect(rate.error?.issues[0]?.message).toContain('"300/60"');
    const proxies = apiEnvSchema.safeParse({ ...VALID, TRUSTED_PROXIES: 's3cret-entry' });
    expect(proxies.error?.issues[0]?.message).toContain('none');
    expect(proxies.error?.issues[0]?.message).not.toContain('s3cret-entry');
  });

  it('TRUSTED_PROXIES=none では、どの転送元も信頼しない', () => {
    const env = apiEnvSchema.parse({ ...VALID, TRUSTED_PROXIES: 'none' });
    expect(env.TRUSTED_PROXIES.has('172.18.0.3')).toBe(false);
  });
});
