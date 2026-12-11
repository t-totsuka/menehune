import { afterEach, describe, expect, it, vi } from 'vitest';
import { register } from './instrumentation';

describe('register', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('サーバの起動時に環境変数を検査し、足りなければ要求を受ける前に止まる (1.5)', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('API_INTERNAL_URL', '');
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as typeof process.exit);

    await expect(register()).rejects.toThrow('exit 1');
    expect(String(stderr.mock.calls[0]?.[0])).toContain('[web] missing environment variable: API_INTERNAL_URL');
  });

  it('正しい値なら何もせずに戻る', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('API_INTERNAL_URL', 'http://api:8787');
    await expect(register()).resolves.toBeUndefined();
  });
});
