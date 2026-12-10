import { describe, expect, it } from 'vitest';
import { apiEnvSchema } from './env';

describe('apiEnvSchema', () => {
  it('returns typed settings for valid values', () => {
    expect(apiEnvSchema.parse({ DATABASE_URL: 'postgres://app:app@db:5432/menehune', API_PORT: '8787' })).toEqual({
      DATABASE_URL: 'postgres://app:app@db:5432/menehune',
      API_PORT: 8787,
    });
  });

  it('rejects a missing DATABASE_URL, a non-postgres URL and a bad port', () => {
    expect(apiEnvSchema.safeParse({ API_PORT: '8787' }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ DATABASE_URL: 'http://db', API_PORT: '8787' }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ DATABASE_URL: 'postgres://db/x', API_PORT: '0' }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ DATABASE_URL: 'postgres://db/x', API_PORT: 'abc' }).success).toBe(false);
  });
});
