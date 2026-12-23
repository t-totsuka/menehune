import { describe, expect, it } from 'vitest';
import { apiEnvSchema } from './env';

const VALID = {
  DATABASE_URL: 'postgres://app:app@db:5432/menehune',
  API_PORT: '8787',
  TRUSTED_PROXIES: '172.16.0.0/12',
  RATE_LIMIT_READ: '300/60',
  RATE_LIMIT_WRITE: '30/60',
  WEB_ORIGIN: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'local-dev-secret-0123456789abcdef',
  GOOGLE_CLIENT_ID: 'local-client-id',
  GOOGLE_CLIENT_SECRET: 'local-client-secret',
  LOCATION_FUZZ_SECRET: 'local-location-fuzz-secret-0123456789',
};

/** 誤りの変数の名前の一覧（path の先頭） */
function failedVariables(input: Record<string, string | undefined>): string[] {
  const result = apiEnvSchema.safeParse(input);
  return (result.error?.issues ?? []).map((issue) => String(issue.path[0]));
}

/** 誤りの文（全部）。受け取った値を含まないことを確かめる */
function messages(input: Record<string, string | undefined>): string {
  const result = apiEnvSchema.safeParse(input);
  return (result.error?.issues ?? []).map((issue) => issue.message).join('\n');
}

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

  describe('認証の変数 (3.5, 9.2, 9.4)', () => {
    it('既定では、追加の origin なし、管理者なし、テスト専用のログインは無効', () => {
      const env = apiEnvSchema.parse(VALID);
      expect(env.WEB_ORIGIN).toBe('http://localhost:3000');
      expect(env.TRUSTED_WEB_ORIGINS).toEqual(['http://localhost:3000']);
      expect(env.BETTER_AUTH_SECRET).toBe(VALID.BETTER_AUTH_SECRET);
      expect(env.GOOGLE_CLIENT_ID).toBe('local-client-id');
      expect(env.GOOGLE_CLIENT_SECRET).toBe('local-client-secret');
      expect(env.ADMIN_GOOGLE_SUBS.size).toBe(0);
      expect(env.AUTH_TEST_LOGIN).toBe('disabled');
    });

    it('WEB_ORIGIN の末尾の / を落とし、追加の origin の一覧は WEB_ORIGIN を含み、重複しない', () => {
      const env = apiEnvSchema.parse({
        ...VALID,
        WEB_ORIGIN: 'https://example.jp/',
        TRUSTED_WEB_ORIGINS: ' http://web:3000 , https://example.jp,,http://web:3000/ ',
      });
      expect(env.WEB_ORIGIN).toBe('https://example.jp');
      expect(env.TRUSTED_WEB_ORIGINS).toEqual(['https://example.jp', 'http://web:3000']);
    });

    it.each([
      ['WEB_ORIGIN', 'not-a-url'],
      ['WEB_ORIGIN', 'ftp://example.jp'],
      ['WEB_ORIGIN', 'https://example.jp/app'],
      ['WEB_ORIGIN', 'https://example.jp?x=1'],
      ['TRUSTED_WEB_ORIGINS', 'http://web:3000,nope'],
      ['TRUSTED_WEB_ORIGINS', 'http://web:3000/path'],
    ])('%s が origin でない（%s）と、その変数の名前で止まり、値を出さない', (name, value) => {
      const input = { ...VALID, [name]: value };
      expect(failedVariables(input)).toEqual([name]);
      expect(messages(input)).not.toContain(value);
    });

    it('BETTER_AUTH_SECRET がないか 32 文字より短いと止まる', () => {
      expect(failedVariables({ ...VALID, BETTER_AUTH_SECRET: undefined })).toEqual(['BETTER_AUTH_SECRET']);
      const short = 'short-s3cret-value-31-characters';
      expect(short.length).toBe(32);
      expect(failedVariables({ ...VALID, BETTER_AUTH_SECRET: short.slice(1) })).toEqual(['BETTER_AUTH_SECRET']);
      expect(messages({ ...VALID, BETTER_AUTH_SECRET: short.slice(1) })).not.toContain(short.slice(1));
      expect(apiEnvSchema.safeParse({ ...VALID, BETTER_AUTH_SECRET: short }).success).toBe(true);
    });

    it('Google のクライアントの ID と秘密は必須', () => {
      expect(failedVariables({ ...VALID, GOOGLE_CLIENT_ID: undefined })).toEqual(['GOOGLE_CLIENT_ID']);
      expect(failedVariables({ ...VALID, GOOGLE_CLIENT_SECRET: undefined })).toEqual(['GOOGLE_CLIENT_SECRET']);
    });

    it('ADMIN_GOOGLE_SUBS は前後の空白を落とし、空の項目を捨てる (9.2)', () => {
      const env = apiEnvSchema.parse({ ...VALID, ADMIN_GOOGLE_SUBS: ' 1001 ,,2002, ' });
      expect([...env.ADMIN_GOOGLE_SUBS]).toEqual(['1001', '2002']);
      expect(env.ADMIN_GOOGLE_SUBS.has('1001')).toBe(true);
      expect(env.ADMIN_GOOGLE_SUBS.has('3003')).toBe(false);
    });

    it('AUTH_TEST_LOGIN は enabled か disabled だけ', () => {
      expect(apiEnvSchema.parse({ ...VALID, NODE_ENV: 'test', AUTH_TEST_LOGIN: 'enabled' }).AUTH_TEST_LOGIN).toBe('enabled');
      expect(failedVariables({ ...VALID, AUTH_TEST_LOGIN: 'yes' })).toEqual(['AUTH_TEST_LOGIN']);
    });

    it('本番（NODE_ENV=production）でテスト専用のログインを有効にすると、AUTH_TEST_LOGIN の名前で止まる', () => {
      expect(failedVariables({ ...VALID, NODE_ENV: 'production', AUTH_TEST_LOGIN: 'enabled' })).toEqual(['AUTH_TEST_LOGIN']);
      expect(apiEnvSchema.safeParse({ ...VALID, NODE_ENV: 'production', AUTH_TEST_LOGIN: 'disabled' }).success).toBe(true);
      expect(apiEnvSchema.safeParse({ ...VALID, NODE_ENV: 'production' }).success).toBe(true);
      expect(apiEnvSchema.safeParse({ ...VALID, NODE_ENV: 'development', AUTH_TEST_LOGIN: 'enabled' }).success).toBe(true);
      expect(apiEnvSchema.safeParse({ ...VALID, NODE_ENV: 'test', AUTH_TEST_LOGIN: 'enabled' }).success).toBe(true);
      // ほかの変数の誤りがあっても、この誤りも出す
      expect(
        failedVariables({ ...VALID, NODE_ENV: 'production', AUTH_TEST_LOGIN: 'enabled', BETTER_AUTH_SECRET: undefined }).sort(),
      ).toEqual(['AUTH_TEST_LOGIN', 'BETTER_AUTH_SECRET']);
    });

    it.each([
      ['NODE_ENV がない', undefined],
      ['NODE_ENV が staging の', 'staging'],
      ['NODE_ENV が空の', ''],
    ])('%sときにテスト専用のログインを有効にすると、AUTH_TEST_LOGIN の名前で止まる（開発とテストのときだけ許す）', (_label, nodeEnv) => {
      expect(failedVariables({ ...VALID, NODE_ENV: nodeEnv, AUTH_TEST_LOGIN: 'enabled' })).toEqual(['AUTH_TEST_LOGIN']);
      expect(apiEnvSchema.safeParse({ ...VALID, NODE_ENV: nodeEnv }).success).toBe(true);
    });
  });

  describe('位置と天気の変数 (11.3)', () => {
    it('既定では Open-Meteo の予報と過去の接続先を使い、API キーはない', () => {
      const env = apiEnvSchema.parse(VALID);
      expect(env.WEATHER_PROVIDER).toBe('open-meteo');
      expect(env.WEATHER_API_URL).toBe('https://api.open-meteo.com/v1/forecast');
      expect(env.WEATHER_HISTORY_API_URL).toBe('https://historical-forecast-api.open-meteo.com/v1/forecast');
      expect(env.WEATHER_API_KEY).toBeNull();
      expect(env.LOCATION_FUZZ_SECRET).toBe(VALID.LOCATION_FUZZ_SECRET);
    });

    it('提供元、接続先、API キーを設定で替えられる', () => {
      const env = apiEnvSchema.parse({
        ...VALID,
        WEATHER_PROVIDER: 'fixed',
        WEATHER_API_URL: 'https://customer-api.open-meteo.com/v1/forecast',
        WEATHER_HISTORY_API_URL: 'https://customer-historical-forecast-api.open-meteo.com/v1/forecast',
        WEATHER_API_KEY: 'k3y',
      });
      expect(env).toMatchObject({
        WEATHER_PROVIDER: 'fixed',
        WEATHER_API_URL: 'https://customer-api.open-meteo.com/v1/forecast',
        WEATHER_HISTORY_API_URL: 'https://customer-historical-forecast-api.open-meteo.com/v1/forecast',
        WEATHER_API_KEY: 'k3y',
      });
    });

    it.each([
      ['WEATHER_PROVIDER', 'openmeteo'],
      ['WEATHER_API_URL', 'not-a-url'],
      ['WEATHER_API_URL', 'ftp://api.open-meteo.com/v1/forecast'],
      ['WEATHER_HISTORY_API_URL', 'not-a-url'],
    ])('%s が誤り（%s）だと、その変数の名前で止まる', (name, value) => {
      expect(failedVariables({ ...VALID, [name]: value })).toEqual([name]);
    });

    it('LOCATION_FUZZ_SECRET がないか 32 文字より短いと止まり、値を出さない', () => {
      expect(failedVariables({ ...VALID, LOCATION_FUZZ_SECRET: undefined })).toEqual(['LOCATION_FUZZ_SECRET']);
      const secret = 'fuzz-s3cret-value-32-characters!';
      expect(secret.length).toBe(32);
      expect(failedVariables({ ...VALID, LOCATION_FUZZ_SECRET: secret.slice(1) })).toEqual(['LOCATION_FUZZ_SECRET']);
      expect(messages({ ...VALID, LOCATION_FUZZ_SECRET: secret.slice(1) })).not.toContain(secret.slice(1));
      expect(apiEnvSchema.safeParse({ ...VALID, LOCATION_FUZZ_SECRET: secret }).success).toBe(true);
    });

    it('本番（NODE_ENV=production）で固定の値の提供元を選ぶと、WEATHER_PROVIDER の名前で止まる', () => {
      expect(failedVariables({ ...VALID, NODE_ENV: 'production', WEATHER_PROVIDER: 'fixed' })).toEqual(['WEATHER_PROVIDER']);
      expect(apiEnvSchema.safeParse({ ...VALID, NODE_ENV: 'production', WEATHER_PROVIDER: 'open-meteo' }).success).toBe(true);
      expect(apiEnvSchema.safeParse({ ...VALID, NODE_ENV: 'development', WEATHER_PROVIDER: 'fixed' }).success).toBe(true);
      expect(apiEnvSchema.safeParse({ ...VALID, NODE_ENV: 'test', WEATHER_PROVIDER: 'fixed' }).success).toBe(true);
      // ほかの変数の誤りがあっても、この誤りも出す
      expect(
        failedVariables({ ...VALID, NODE_ENV: 'production', WEATHER_PROVIDER: 'fixed', LOCATION_FUZZ_SECRET: undefined }).sort(),
      ).toEqual(['LOCATION_FUZZ_SECRET', 'WEATHER_PROVIDER']);
    });
  });
});
