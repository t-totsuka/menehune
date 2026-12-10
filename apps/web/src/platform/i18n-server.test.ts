import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => request.headers,
}));

const { getFormatDate, getT } = await import('./i18n-server');

beforeEach(() => {
  request.headers = new Headers();
});

describe('getT', () => {
  it('要求の言語の辞書から引く (5.1)', async () => {
    expect((await getT())('site.name')).toBe('星と暦');
    request.headers.set('accept-language', 'en');
    expect((await getT())('pending.title')).toBe('Coming soon');
  });
});

describe('getFormatDate', () => {
  it('要求の言語で、日本時間で書式にする (6.1)', async () => {
    request.headers.set('accept-language', 'en');
    const formatDate = await getFormatDate();
    expect(formatDate('2026-11-16T09:42:00Z', 'time')).toBe('18:42');
    expect(formatDate('2026-11-16T09:42:00Z', 'time', 'America/New_York')).toBe('04:42 (GMT-5)');
  });
});
