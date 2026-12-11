import { beforeEach, describe, expect, it, vi } from 'vitest';

// next/headers は要求の中でしか使えないので、Cookie とヘッダーを差し替える
const request = vi.hoisted(() => ({ cookies: new Map<string, string>(), headers: new Headers() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (request.cookies.has(name) ? { name, value: request.cookies.get(name) } : undefined) }),
  headers: async () => request.headers,
}));

const { getLocale, getThemePreference, parseThemePreference, themeAttribute } = await import('./preferences');

beforeEach(() => {
  request.cookies.clear();
  request.headers = new Headers();
});

describe('getLocale', () => {
  it('Cookie もヘッダーもなければ ja (4.1)', async () => {
    expect(await getLocale()).toBe('ja');
  });

  it('Accept-Language が英語を優先していれば en (4.1)', async () => {
    request.headers.set('accept-language', 'en-US,en;q=0.9,ja;q=0.8');
    expect(await getLocale()).toBe('en');
  });

  it('Cookie の言語を Accept-Language より優先する (4.3)', async () => {
    request.headers.set('accept-language', 'en');
    request.cookies.set('locale', 'ja');
    expect(await getLocale()).toBe('ja');
  });

  it('Cookie の値が使えない言語なら Accept-Language を見る', async () => {
    request.headers.set('accept-language', 'en');
    request.cookies.set('locale', 'fr');
    expect(await getLocale()).toBe('en');
  });
});

describe('getThemePreference', () => {
  it('Cookie がなければ system (8.1)', async () => {
    expect(await getThemePreference()).toBe('system');
  });

  it.each(['light', 'dark', 'system'] as const)('Cookie の %s を返す', async (theme) => {
    request.cookies.set('theme', theme);
    expect(await getThemePreference()).toBe(theme);
  });
});

describe('parseThemePreference', () => {
  it.each([undefined, '', 'Dark', 'sepia'])('不正な値 %j は system にする', (value) => {
    expect(parseThemePreference(value)).toBe('system');
  });
});

describe('themeAttribute', () => {
  it('light と dark はその値を data-theme に付ける (8.4)', () => {
    expect(themeAttribute('light')).toBe('light');
    expect(themeAttribute('dark')).toBe('dark');
  });

  it('system は属性を付けず、tokens.css の prefers-color-scheme に任せる (8.2)', () => {
    expect(themeAttribute('system')).toBeUndefined();
  });
});
