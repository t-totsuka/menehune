import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '../../platform/viewer';

// 本物の差し込み口（platform/notices.ts）を通して、ヘッダーのお知らせの表示を確かめる（10.6、10.7、10.19）。
// 会員の読み取りと API の呼び出しだけを差し替える
const seams = vi.hoisted(() => ({ viewer: { kind: 'guest' } as Viewer, replyNotices: true }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ refresh: () => {} }) }));
vi.mock('../../platform/viewer', () => ({ getViewer: async () => seams.viewer }));
vi.mock('../../platform/member', () => ({
  getMember: async () =>
    seams.viewer.kind === 'guest'
      ? null
      : {
          displayName: seams.viewer.displayName,
          isAdmin: seams.viewer.isAdmin,
          locale: 'ja',
          settings: { defaultGuestVisible: true, defaultLocationPrecision: 'municipality', replyNotices: seams.replyNotices },
        },
}));

const { SiteHeader } = await import('./SiteHeader');
const { renderWithI18n } = await import('../../test/render');

const MEMBER: Viewer = { kind: 'member', displayName: 'ほくと', isAdmin: false };
const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ count: 2 }));

beforeEach(() => {
  seams.viewer = MEMBER;
  seams.replyNotices = true;
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api:8787');
});

afterEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json({ count: 2 }));
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const header = () => screen.getByRole('banner');
const noticesLink = () => within(header()).queryByRole('link', { name: /お知らせ/ });

describe('ヘッダーのお知らせ（差し込み口を通す）', () => {
  it('未ログインなら、お知らせのリンクを出さない (10.7)', async () => {
    seams.viewer = { kind: 'guest' };
    renderWithI18n(await SiteHeader());
    expect(noticesLink()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('受け取りの設定がオフなら、お知らせのリンクを出さない (10.7)', async () => {
    seams.replyNotices = false;
    renderWithI18n(await SiteHeader());
    expect(noticesLink()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('未読があれば「お知らせ（未読 n 件）」のリンクで、自分の投稿のお知らせの節へ移る (10.6)', async () => {
    renderWithI18n(await SiteHeader());
    const link = within(header()).getByRole('link', { name: 'お知らせ（未読 2 件）' });
    expect(link.getAttribute('href')).toBe('/my-posts#notices');
  });

  it('未読がなければ「お知らせ」のリンク (10.6)', async () => {
    fetchMock.mockImplementation(async () => Response.json({ count: 0 }));
    renderWithI18n(await SiteHeader());
    expect(within(header()).getByRole('link', { name: 'お知らせ' }).getAttribute('href')).toBe('/my-posts#notices');
    expect(within(header()).queryByText(/未読/)).toBeNull();
  });

  it('件数を読めなければ、ヘッダーを壊さずに件数のない「お知らせ」のリンクを出す (10.19)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockImplementation(async () => Promise.reject(new DOMException('timed out', 'TimeoutError')));
    renderWithI18n(await SiteHeader());
    expect(within(header()).getByText('ほくと さん')).toBeTruthy();
    expect(within(header()).getByRole('link', { name: 'お知らせ' }).getAttribute('href')).toBe('/my-posts#notices');
  });

  it('応答の件数が null なら、お知らせのリンクを出さない (10.7)', async () => {
    fetchMock.mockImplementation(async () => Response.json({ count: null }));
    renderWithI18n(await SiteHeader());
    expect(noticesLink()).toBeNull();
  });
});
