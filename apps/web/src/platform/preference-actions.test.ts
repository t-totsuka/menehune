import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => ({ headers: new Headers(), set: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ set: request.set }),
  headers: async () => request.headers,
}));

const { setLocale, setTheme } = await import('./preference-actions');

const YEAR = 60 * 60 * 24 * 365;

beforeEach(() => {
  request.headers = new Headers();
  request.set.mockClear();
});

describe('setLocale', () => {
  it('使える言語を 1 年の Cookie に保存する（クライアントが確かめられるよう HttpOnly にしない） (4.3)', async () => {
    expect(await setLocale('en')).toBe(true);
    expect(request.set).toHaveBeenCalledWith('locale', 'en', { path: '/', maxAge: YEAR, sameSite: 'lax', httpOnly: false, secure: false });
  });

  it('HTTPS で届いた要求なら Secure を付ける', async () => {
    request.headers.set('x-forwarded-proto', 'https');
    await setLocale('ja');
    expect(request.set).toHaveBeenCalledWith('locale', 'ja', expect.objectContaining({ secure: true }));
  });

  it.each(['fr', '', 'EN', null, 42])('不正な値 %j は保存せず false', async (value) => {
    expect(await setLocale(value as never)).toBe(false);
    expect(request.set).not.toHaveBeenCalled();
  });
});

describe('setTheme', () => {
  it.each(['system', 'light', 'dark'] as const)('%s を保存する (8.3)', async (theme) => {
    expect(await setTheme(theme)).toBe(true);
    expect(request.set).toHaveBeenCalledWith('theme', theme, expect.objectContaining({ path: '/', maxAge: YEAR, httpOnly: false }));
  });

  it.each(['sepia', '', undefined])('不正な値 %j は保存せず false', async (value) => {
    expect(await setTheme(value as never)).toBe(false);
    expect(request.set).not.toHaveBeenCalled();
  });
});
