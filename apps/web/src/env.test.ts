import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadWebEnv } from './env';

describe('loadWebEnv', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('API の内部の URL を返す', () => {
    expect(loadWebEnv({ API_INTERNAL_URL: 'http://api:8787' })).toEqual({ API_INTERNAL_URL: 'http://api:8787' });
  });

  it('末尾の / を取り除く（rewrites の転送先を組み立てるため）', () => {
    expect(loadWebEnv({ API_INTERNAL_URL: 'http://api:8787/' }).API_INTERNAL_URL).toBe('http://api:8787');
  });

  it.each([
    ['足りない', {}, 'missing environment variable: API_INTERNAL_URL'],
    ['http でない', { API_INTERNAL_URL: 'ftp://api:8787' }, 'invalid environment variable: API_INTERNAL_URL'],
  ])('%s ときは変数の名前を出して止まる (1.5)', (_label, source, message) => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as typeof process.exit);

    expect(() => loadWebEnv(source)).toThrow('exit 1');
    expect(String(stderr.mock.calls[0]?.[0])).toContain(`[web] ${message}`);
    expect(String(stderr.mock.calls[0]?.[0])).not.toContain('ftp://');
  });
});
