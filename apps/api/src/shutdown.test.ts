// 終わるときの処理（server.ts の SIGTERM と SIGINT）を確かめる。定期的な処理を止めてから、
// HTTP の受け付けを閉じ、DB を閉じて終わること、2 つ目の合図では重ねて動かないことを確かめる
import { describe, expect, it, vi } from 'vitest';
import type { Logger } from './http/logger';
import { createShutdown } from './shutdown';

function setup(options: { closeDb?: () => Promise<void> } = {}) {
  const calls: string[] = [];
  const logger = { info: vi.fn<Logger['info']>(), warn: vi.fn<Logger['warn']>(), error: vi.fn<Logger['error']>() } satisfies Logger;
  const exit = vi.fn((code: number) => void calls.push(`exit ${code}`));
  const shutdown = createShutdown({
    logger,
    maintenance: { stop: () => void calls.push('maintenance.stop') },
    closeServer: async () => void calls.push('closeServer'),
    closeDb: options.closeDb ?? (async () => void calls.push('closeDb')),
    exit,
  });
  return { calls, logger, exit, shutdown };
}

describe('createShutdown', () => {
  it('定期的な処理を止め、受け付けを閉じ、DB を閉じてから、0 で終わる', async () => {
    const { calls, logger, shutdown } = setup();
    await shutdown('SIGTERM');
    expect(calls).toEqual(['maintenance.stop', 'closeServer', 'closeDb', 'exit 0']);
    expect(logger.info).toHaveBeenCalledWith('shutting down', { signal: 'SIGTERM' });
  });

  it('DB を閉じるのに失敗しても、エラーのログを出して終わる', async () => {
    const failure = new Error('close failed');
    const { calls, logger, shutdown } = setup({ closeDb: () => Promise.reject(failure) });
    await shutdown('SIGINT');
    expect(logger.error).toHaveBeenCalledWith('shutdown failed', { err: failure });
    expect(calls.at(-1)).toBe('exit 0');
  });

  it('2 つ目の合図では、重ねて動かない', async () => {
    const { calls, shutdown } = setup();
    await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')]);
    expect(calls).toEqual(['maintenance.stop', 'closeServer', 'closeDb', 'exit 0']);
  });
});
