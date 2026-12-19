import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 差し込み口を差し替えずに、受けた要求の Cookie と API の /api/me の応答から、ヘッダーと帯の表示を確かめる
// （2.6、5.1–5.4、5.7）。API は fetch を差し替えて応答させる
const request = vi.hoisted(() => ({ cookie: '' }));
vi.mock('next/headers', () => ({
  cookies: async () => {
    const jar = new Map(
      request.cookie
        .split('; ')
        .filter(Boolean)
        .map((pair) => pair.split('=') as [string, string]),
    );
    return { get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) };
  },
  headers: async () => new Headers(request.cookie === '' ? {} : { cookie: request.cookie }),
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ refresh: () => {} }) }));

const { SiteHeader } = await import('./SiteHeader');
const { GuestNoticeBand } = await import('./GuestNoticeBand');
const { renderWithI18n } = await import('../../test/render');

const MEMBER = {
  displayName: 'ほくと',
  isAdmin: false,
  locale: 'ja',
  settings: { defaultGuestVisible: true, defaultLocationPrecision: 'municipality', replyNotices: true },
};

/** 会員を返す応答。ヘッダーの未読の件数（/api/me/notices/unread）には 0 件を返す */
function answerAs(member: typeof MEMBER): typeof fetch {
  return async (input) =>
    String(input instanceof Request ? input.url : input).includes('/api/me/notices/unread')
      ? Response.json({ count: 0 })
      : Response.json({ member });
}

const fetchMock = vi.fn<typeof fetch>(answerAs(MEMBER));

beforeEach(() => {
  request.cookie = '';
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api:8787');
});

afterEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(answerAs(MEMBER));
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function renderShell() {
  return renderWithI18n(
    <>
      {await SiteHeader()}
      {await GuestNoticeBand()}
    </>,
  );
}

const header = () => screen.getByRole('banner');
const band = () => screen.queryByRole('region', { name: 'ログインの案内' });

function expectGuest() {
  expect(band()).not.toBeNull();
  expect(within(header()).getByRole('link', { name: 'ログイン' }).getAttribute('href')).toBe('/login');
  expect(within(header()).queryByRole('link', { name: '設定' })).toBeNull();
}

describe('セッションの Cookie がない', () => {
  it('API を呼ばずに、未ログインの表示で描く', async () => {
    request.cookie = 'locale=ja; theme=dark';
    await renderShell();
    expect(fetchMock).not.toHaveBeenCalled();
    expectGuest();
  });
});

describe('セッションの Cookie がある', () => {
  beforeEach(() => {
    request.cookie = 'menehune.session_token=token.sig';
  });

  it('会員の応答なら、帯を出さず、ヘッダーに表示名と設定へのリンクを出す (5.1)', async () => {
    await renderShell();
    expect(band()).toBeNull();
    expect(within(header()).getByText('ほくと さん')).toBeTruthy();
    expect(within(header()).getByRole('link', { name: '設定' }).getAttribute('href')).toBe('/settings');
    expect(within(header()).queryByRole('link', { name: 'ログイン' })).toBeNull();
    const [input, init] = fetchMock.mock.calls[0] ?? [];
    expect(new Request(input!, init).headers.get('cookie')).toBe('menehune.session_token=token.sig');
  });

  it('管理者なら、メインメニューに管理を足す', async () => {
    fetchMock.mockImplementation(answerAs({ ...MEMBER, isAdmin: true }));
    await renderShell();
    const nav = within(header()).getByRole('navigation', { name: 'メインメニュー' });
    expect(within(nav).getByRole('link', { name: '管理' }).getAttribute('href')).toBe('/admin');
  });

  it('会員なし（終わった・偽のセッション）の応答なら、未ログインの表示 (5.3、5.4)', async () => {
    fetchMock.mockImplementation(async () => Response.json({ member: null }));
    await renderShell();
    expectGuest();
  });

  it('API が失敗したら、未ログインの表示で描く (5.7)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockImplementation(async () => Response.json({ error: { code: 'internal' } }, { status: 500 }));
    await renderShell();
    expectGuest();
  });

  it('API に届かなければ、未ログインの表示で描く (5.7)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockImplementation(async () => Promise.reject(new TypeError('fetch failed')));
    await renderShell();
    expectGuest();
  });

  it('API が応答しなければ、打ち切って未ログインの表示で描く（2 秒で進む）(5.7)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // 2 秒の打ち切りを短くして、応答しない API でも描画が進むことを確かめる
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const spy = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(20));
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );
    await renderShell();
    expect(spy).toHaveBeenCalledWith(2000);
    expectGuest();
  });
});
