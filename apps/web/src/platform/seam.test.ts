import { afterEach, describe, expect, it, vi } from 'vitest';
import { withFallback } from './seam';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('withFallback', () => {
  it('成功すればその値を返す', async () => {
    expect(await withFallback('viewer', async () => 3, 0)).toBe(3);
  });

  it('失敗したら既定の値を返し、ログに出す（共通レイアウトを止めない）', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await withFallback('notices', async () => Promise.reject(new Error('boom')), null)).toBeNull();
    expect(String(log.mock.calls[0]?.[0])).toContain('notices');
  });
});
