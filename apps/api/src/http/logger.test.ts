import { describe, expect, it } from 'vitest';
import { createLogger } from './logger';

describe('createLogger', () => {
  it('writes one JSON line per entry with level, time and msg', () => {
    const lines: string[] = [];
    const logger = createLogger((line) => lines.push(line));
    logger.info('listening', { port: 8787 });
    logger.warn('db unreachable', { reason: 'timeout' });
    logger.error('request failed', { err: new Error('boom') });
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line.endsWith('\n') && !line.slice(0, -1).includes('\n')).toBe(true);
    const [info, warn, error] = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(info).toMatchObject({ level: 'info', msg: 'listening', port: 8787 });
    expect(new Date(String(info?.['time'])).toISOString()).toBe(info?.['time']);
    expect(warn).toMatchObject({ level: 'warn', msg: 'db unreachable', reason: 'timeout' });
    expect(error).toMatchObject({ level: 'error', msg: 'request failed', err: { name: 'Error', message: 'boom' } });
    expect(String((error?.['err'] as { stack?: string }).stack)).toContain('boom');
  });

  it('呼ぶ側の欄で level、time、msg を上書きさせない', () => {
    const lines: string[] = [];
    createLogger((line) => lines.push(line)).error('payment failed', { level: 'debug', msg: 'forged', time: 'x', id: 7 });
    const entry = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(entry).toMatchObject({ level: 'error', msg: 'payment failed', id: 7 });
    expect(entry['time']).not.toBe('x');
  });

  it('Drizzle の問い合わせの誤りは、引数と pg の detail を落として出す（4.3）', () => {
    // drizzle-orm の DrizzleQueryError と同じ形：文に引数を含み、params を持ち、cause に pg の誤りを持つ
    const cause = Object.assign(new Error('column m.geom does not exist'), {
      code: '42703',
      detail: 'Failing row contains (138.47, 35.93)',
      where: 'ST_MakePoint(138.47, 35.93)',
    });
    const queryError = Object.assign(new Error('Failed query: select ST_MakePoint($1::float8, $2::float8)\nparams: 138.47,35.93'), {
      query: 'select ST_MakePoint($1::float8, $2::float8)',
      params: [138.47, 35.93],
      cause,
    });
    queryError.name = 'DrizzleQueryError';
    const lines: string[] = [];
    const logger = createLogger((line) => lines.push(line));
    logger.error('unhandled error', { err: queryError });
    // 別の誤りの原因として包まれていても落とす
    logger.error('wrapped', { err: new Error('outer', { cause: queryError }) });
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).not.toContain('138.47');
      expect(line).not.toContain('35.93');
    }
    const entry = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(entry['err']).toEqual({
      name: 'DrizzleQueryError',
      query: 'select ST_MakePoint($1::float8, $2::float8)',
      cause: { code: '42703', message: 'column m.geom does not exist' },
    });
  });
});
