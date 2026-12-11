// 結合テストの DB の接続先を決める順（TEST_DATABASE_URL → DATABASE_URL → .env から作る）
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testDatabaseUrl } from './test-support';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('testDatabaseUrl', () => {
  it('TEST_DATABASE_URL があれば、それを使う', () => {
    vi.stubEnv('TEST_DATABASE_URL', 'postgres://t:t@example:1/test');
    vi.stubEnv('DATABASE_URL', 'postgres://a:a@db:5432/app');
    expect(testDatabaseUrl()).toBe('postgres://t:t@example:1/test');
  });

  it('コンテナの中（DATABASE_URL がある）では、DATABASE_URL を使う', () => {
    vi.stubEnv('TEST_DATABASE_URL', '');
    vi.stubEnv('DATABASE_URL', 'postgres://a:a@db:5432/app');
    expect(testDatabaseUrl()).toBe('postgres://a:a@db:5432/app');
  });

  it('どちらもなければ、ホストに開いた 127.0.0.1 の DB を指す', () => {
    vi.stubEnv('TEST_DATABASE_URL', '');
    vi.stubEnv('DATABASE_URL', '');
    expect(testDatabaseUrl()).toMatch(/^postgres:\/\/[^@]+@127\.0\.0\.1:\d+\/[^/]+$/);
  });
});
