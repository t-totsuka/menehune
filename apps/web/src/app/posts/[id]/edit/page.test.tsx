import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Loaded, PostDetail } from '../../../../features/posts-comments/load';
import type { Viewer } from '../../../../platform/viewer';
import { renderWithI18n } from '../../../../test/render';

// 投稿の詳細の読み取り（null は存在しない投稿）と、ログイン状態を差し替える
const state = vi.hoisted(() => ({
  detail: null as Loaded<PostDetail> | null,
  viewer: { kind: 'guest' } as Viewer,
}));
vi.mock('../../../../features/posts-comments/load', () => ({ loadPostDetail: vi.fn(async () => state.detail) }));
vi.mock('../../../../platform/viewer', () => ({ getViewer: vi.fn(async () => state.viewer) }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const { default: EditPostPage, generateMetadata } = await import('./page');

const ID = '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f';
const MEMBER: Viewer = { kind: 'member', displayName: '星見の会員', isAdmin: false };
const visible: Extract<PostDetail, { status: 'visible' }> = {
  status: 'visible',
  post: {
    id: ID,
    authorName: '星見の会員',
    targetDate: '2026-11-16',
    body: '今夜はしし座流星群を見に行きます',
    guestVisible: false,
    createdAt: '2026-11-10T03:00:00.000Z',
    editedAt: null,
  },
  isAuthor: true,
  hiddenForOthers: false,
  comments: [],
  canComment: true,
  commentLimitReached: false,
  location: null,
};
const params = () => ({ params: Promise.resolve({ id: ID }) });

beforeEach(() => {
  state.detail = null;
  state.viewer = MEMBER;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-19T01:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

async function renderPage() {
  return renderWithI18n(<>{await EditPostPage(params())}</>);
}

describe('投稿の編集の画面 (2.1, 2.7)', () => {
  it('本人の削除済みでない投稿は、保存した値を初期値にしたフォームを出す', async () => {
    state.detail = { ok: true, data: visible };
    await renderPage();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('投稿を編集');
    expect((screen.getByLabelText('対象日') as HTMLInputElement).value).toBe('2026-11-16');
    expect((screen.getByRole('textbox', { name: '本文' }) as HTMLTextAreaElement).value).toBe('今夜はしし座流星群を見に行きます');
    expect((screen.getByRole('checkbox', { name: 'ログインしていない人にも公開する' }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole('button', { name: '保存' })).toBeTruthy();
  });

  it('自分の一時非表示の投稿も編集できる', async () => {
    state.detail = { ok: true, data: { ...visible, hiddenForOthers: true } };
    await renderPage();
    expect(screen.getByRole('textbox', { name: '本文' })).toBeTruthy();
  });

  it('他人の投稿は、見つからないページにする (2.7)', async () => {
    state.detail = { ok: true, data: { ...visible, isAuthor: false } };
    await expect(EditPostPage(params())).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  });

  it.each(['deleted', 'hidden', 'members-only'] as const)('%s の投稿は、見つからないページにする (2.7)', async (status) => {
    state.detail = { ok: true, data: { status } };
    await expect(EditPostPage(params())).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  });

  it('存在しない投稿は、見つからないページにする', async () => {
    state.detail = null;
    await expect(EditPostPage(params())).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  });

  it('未ログインなら、入力欄を出さず、この編集の画面に戻るログインの導線を出す', async () => {
    state.viewer = { kind: 'guest' };
    state.detail = { ok: true, data: { ...visible, isAuthor: false } };
    const { container } = await renderPage();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('投稿を編集');
    expect(screen.getByText('投稿を作成・編集するには、ログインしてください。')).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('href')).toBe(`/login?next=${encodeURIComponent(`/posts/${ID}/edit`)}`);
    expect(container.querySelectorAll('form, input, textarea')).toHaveLength(0);
  });

  it('読み取りに失敗したら、フォームを出さずに失敗の文言を出す', async () => {
    state.detail = { ok: false, messageKey: 'error.server' };
    await renderPage();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('投稿を編集');
    expect(screen.getByRole('alert').textContent).toBe('サーバでエラーが起きました。時間をおいてもう一度お試しください。');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('ページの題名は、編集の画面の題名', async () => {
    expect(await generateMetadata()).toEqual({ title: '投稿を編集' });
  });
});
