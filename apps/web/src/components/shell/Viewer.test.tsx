import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '../../platform/viewer';

// 差し込み口を差し替えて、ログイン状態とお知らせの件数ごとの表示を確かめる (7.4–7.7)
const seams = vi.hoisted(() => ({ viewer: { kind: 'guest' } as Viewer, unread: null as number | null, pathname: '/' }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock('next/navigation', () => ({ usePathname: () => seams.pathname, useRouter: () => ({ refresh: () => {} }) }));
vi.mock('../../platform/viewer', () => ({ getViewer: async () => seams.viewer }));
vi.mock('../../platform/notices', () => ({ getUnreadNoticeCount: async () => seams.unread }));

const { SiteHeader } = await import('./SiteHeader');
const { GuestNoticeBand } = await import('./GuestNoticeBand');
const { renderWithI18n } = await import('../../test/render');

const MEMBER: Viewer = { kind: 'member', displayName: 'ほくと', isAdmin: false };
const ADMIN: Viewer = { kind: 'member', displayName: 'かんり', isAdmin: true };

beforeEach(() => {
  seams.viewer = { kind: 'guest' };
  seams.unread = null;
  seams.pathname = '/';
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

describe('未ログイン (7.4)', () => {
  it('ヘッダーの直下に名前付きの帯で案内とログインへのリンクを出し、ヘッダーにログインへのリンクを出す', async () => {
    const { container } = await renderShell();
    const region = band();
    expect(region).not.toBeNull();
    expect(container.querySelector('header')?.nextElementSibling).toBe(region);
    expect(within(region!).getByText(/閲覧のみできます/)).toBeTruthy();
    expect(within(region!).getByRole('link', { name: 'ログインする' }).getAttribute('href')).toBe('/login');
    expect(within(header()).getByRole('link', { name: 'ログイン' }).getAttribute('href')).toBe('/login');
    expect(within(header()).queryByRole('link', { name: '設定' })).toBeNull();
    expect(within(header()).queryByRole('link', { name: /お知らせ/ })).toBeNull();
  });

  it('ログインのページでは帯を出さない', async () => {
    seams.pathname = '/login';
    await renderShell();
    expect(band()).toBeNull();
  });
});

describe('ログイン中 (7.5, 4.1)', () => {
  it('帯を出さず、表示名と設定へのリンクを出す。管理はメニューになく、ログアウトもない', async () => {
    seams.viewer = MEMBER;
    await renderShell();
    expect(band()).toBeNull();
    expect(within(header()).getByText('ほくと さん')).toBeTruthy();
    expect(within(header()).getByRole('link', { name: '設定' }).getAttribute('href')).toBe('/settings');
    expect(within(header()).queryByRole('link', { name: 'ログイン' })).toBeNull();
    expect(within(header()).queryByRole('link', { name: '管理' })).toBeNull();
    // ログアウトは設定の画面にだけ置き、ヘッダーには置かない (4.1)
    expect(within(header()).queryByRole('button', { name: /ログアウト/ })).toBeNull();
    expect(within(header()).queryByRole('link', { name: /ログアウト/ })).toBeNull();
  });

  it('設定のページでは、設定のリンクに aria-current を付ける', async () => {
    seams.viewer = MEMBER;
    seams.pathname = '/settings';
    await renderShell();
    expect(within(header()).getByRole('link', { name: '設定' }).getAttribute('aria-current')).toBe('page');
  });
});

describe('管理者 (7.6)', () => {
  it('メインメニューの最後に管理を足す', async () => {
    seams.viewer = ADMIN;
    await renderShell();
    const nav = within(header()).getByRole('navigation', { name: 'メインメニュー' });
    const labels = within(nav).getAllByRole('link').map((a) => a.textContent);
    expect(labels).toEqual(['カレンダー', '天文現象', '星図', '自分の投稿', '管理']);
    expect(within(nav).getByRole('link', { name: '管理' }).getAttribute('href')).toBe('/admin');
  });
});

describe('お知らせ (7.7)', () => {
  it('件数が 2 件なら、件数を文字で出すリンク', async () => {
    seams.viewer = MEMBER;
    seams.unread = 2;
    await renderShell();
    const link = within(header()).getByRole('link', { name: 'お知らせ（未読 2 件）' });
    expect(link.getAttribute('href')).toBe('/my-posts#notices');
  });

  it('0 件なら、件数なしのリンクだけ', async () => {
    seams.viewer = MEMBER;
    seams.unread = 0;
    await renderShell();
    expect(within(header()).getByRole('link', { name: 'お知らせ' }).getAttribute('href')).toBe('/my-posts#notices');
    expect(within(header()).queryByText(/未読/)).toBeNull();
  });

  it('機能がない（null）ときは、リンクを出さない', async () => {
    seams.viewer = MEMBER;
    seams.unread = null;
    await renderShell();
    expect(within(header()).queryByRole('link', { name: /お知らせ/ })).toBeNull();
  });

  it('未ログインなら、件数があってもリンクを出さない', async () => {
    seams.unread = 2;
    await renderShell();
    expect(within(header()).queryByRole('link', { name: /お知らせ/ })).toBeNull();
  });
});
