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
});
