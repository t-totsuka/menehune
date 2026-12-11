import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { parseEnv } from './env';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  API_PORT: z.coerce.number().int().positive(),
  TRUSTED_PROXIES: z.string().default(''),
});

class ExitCalled extends Error {
  constructor(readonly code: number | string | null | undefined) {
    super(`process.exit(${String(code)})`);
  }
}

let stderr: string[];

beforeEach(() => {
  stderr = [];
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
    stderr.push(String(chunk));
    return true;
  });
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    throw new ExitCalled(code);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** parseEnv を実行し、求めた終了コードを返す。ふつうに戻ったときは undefined */
function exitCodeOf(run: () => unknown): number | string | null | undefined {
  try {
    run();
    return undefined;
  } catch (e) {
    if (e instanceof ExitCalled) return e.code;
    throw e;
  }
}

describe('parseEnv', () => {
  it('returns typed values, applying coercion and defaults', () => {
    const env = parseEnv(schema, { DATABASE_URL: 'postgres://db/app', API_PORT: '8787' }, 'api');
    expect(env).toEqual({ DATABASE_URL: 'postgres://db/app', API_PORT: 8787, TRUSTED_PROXIES: '' });
    expect(stderr).toEqual([]);
  });

  it('exits with 1 and names every missing variable on its own line', () => {
    const code = exitCodeOf(() => parseEnv(schema, {}, 'api'));
    expect(code).toBe(1);
    const lines = stderr.join('').trimEnd().split('\n');
    expect(lines).toContain('[api] missing environment variable: DATABASE_URL');
    expect(lines).toContain('[api] missing environment variable: API_PORT');
    expect(lines.some((l) => l.includes('TRUSTED_PROXIES'))).toBe(false);
  });

  it('treats an empty string as missing', () => {
    expect(exitCodeOf(() => parseEnv(schema, { DATABASE_URL: '', API_PORT: '1' }, 'api'))).toBe(1);
    expect(stderr.join('')).toContain('[api] missing environment variable: DATABASE_URL');
  });

  it('names an invalid variable without printing its value', () => {
    const secretLike = 'not-a-number-s3cr3t';
    const code = exitCodeOf(() => parseEnv(schema, { DATABASE_URL: 'postgres://db/app', API_PORT: secretLike }, 'api'));
    expect(code).toBe(1);
    const out = stderr.join('');
    expect(out).toMatch(/^\[api\] invalid environment variable: API_PORT \(.+\)$/m);
    expect(out).not.toContain(secretLike);
  });

  it('独自の検査の失敗には、その決まった案内を出す（code の "custom" ではなく）', () => {
    const rule = z.object({
      RULE: z.string().transform((_value, ctx) => {
        ctx.addIssue({ code: 'custom', message: 'expected "requests/seconds"' });
        return z.NEVER;
      }),
    });
    expect(exitCodeOf(() => parseEnv(rule, { RULE: '300' }, 'api'))).toBe(1);
    expect(stderr.join('')).toContain('[api] invalid environment variable: RULE (expected "requests/seconds")');
  });

  it('ignores variables the schema does not know', () => {
    const env = parseEnv(schema, { DATABASE_URL: 'x', API_PORT: '1', PATH: '/usr/bin' }, 'web');
    expect(env).not.toHaveProperty('PATH');
  });
});
