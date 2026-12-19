import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadMessages } from '@menehune/i18n';
import type { Loaded } from '../../components/pager/types';
import type { MutationResult, NoticesPage, NoticeView } from './client-api';

const env = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: env.refresh, push: env.push }) }));
// 2 ページ目からの読み取りと、既読の呼び出し（ブラウザの API の呼び出し）を差し替える
const api = vi.hoisted(() => ({
  load: vi.fn<(page: number) => Promise<Loaded<NoticesPage>>>(),
  markAll: vi.fn<() => Promise<MutationResult<null>>>(),
  markRead: vi.fn<(id: string) => Promise<MutationResult<null>>>(),
}));
vi.mock('./client-api', () => ({
  loadNoticesPage: api.load,
  markAllNoticesRead: api.markAll,
  markNoticeRead: api.markRead,
}));

const { renderWithI18n } = await import('../../test/render');
const { NoticeSection } = await import('./NoticeSection');

const ja = loadMessages('ja');

/** n 件目のお知らせ（新しい順） */
function noticeOf(n: number, overrides: Partial<NoticeView> = {}): NoticeView {
  return {
    id: `2d9a8b5e-3b4c-4d5e-8f0a-${String(n).padStart(12, '0')}`,
    kind: 'reply',
    read: false,
    createdAt: '2026-11-16T09:42:00.000Z',
    actorName: `会員${n}`,
    myCommentExcerpt: '自分のコメント',
    commentExcerpt: `返信の冒頭 ${n}`,
    postId: '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f',
    commentId: `1c8f7e4d-2a3b-4c5d-9e0f-${String(n).padStart(12, '0')}`,
    postAuthorName: '月見',
    postTargetDate: '2026-11-17',
    ...overrides,
  };
}

/** total 件のお知らせの page ページ目。read は全件の既読の状態 */
function numberedPage(page: number, total: number, opts: { read?: boolean; receiving?: boolean } = {}): NoticesPage {
  const read = opts.read ?? false;
  const from = (page - 1) * 30 + 1;
  const to = Math.min(total, page * 30);
  const items = from > to ? [] : Array.from({ length: to - from + 1 }, (_, i) => noticeOf(from + i, { read }));
  return { items, total, page, pageSize: 30, unread: read ? 0 : total, receiving: opts.receiving ?? true };
}

const ok = (data: NoticesPage): Loaded<NoticesPage> => ({ ok: true, data });

function renderSection(result: Loaded<NoticesPage>) {
  return renderWithI18n(<NoticeSection result={result} />);
}

const region = () => screen.getByRole('region', { name: 'お知らせ' });
const items = () => within(screen.getByRole('list', { name: 'お知らせの一覧' })).getAllByRole('listitem');
const markAllButton = () => screen.queryByRole('button', { name: 'すべて既読にする' });

afterEach(() => {
  env.refresh.mockReset();
  env.push.mockReset();
  api.load.mockReset();
  api.markAll.mockReset();
  api.markRead.mockReset();
});

describe('NoticeSection (10.8, 10.11–10.13, 10.16–10.18)', () => {
  it('節（id="notices"）に、見出し（フォーカスを受けられる）と説明、受け取った順（新しい順）の一覧を出す (10.8)', () => {
    renderSection(ok(numberedPage(1, 3)));
    expect(region().id).toBe('notices');
    const heading = within(region()).getByRole('heading', { level: 2, name: 'お知らせ' });
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(within(region()).getByText(ja['screen.my-posts.notices-hint'])).toBeTruthy();
    expect(items().map((item) => within(item).getByText(/^返信の冒頭/).textContent)).toEqual(['返信の冒頭 1', '返信の冒頭 2', '返信の冒頭 3']);
  });

  it('未読があるときだけ「すべて既読にする」を出す (10.11)', () => {
    const { unmount } = renderSection(ok(numberedPage(1, 2)));
    expect(markAllButton()).toBeTruthy();
    unmount();
    renderSection(ok(numberedPage(1, 2, { read: true })));
    expect(markAllButton()).toBeNull();
  });

  it('「すべて既読にする」を押したら既読にして refresh する。新しい 1 ページ目で、2 ページ目の表示も既読になる (10.12, 10.13)', async () => {
    api.load.mockResolvedValueOnce(ok(numberedPage(2, 31)));
    const view = renderSection(ok(numberedPage(1, 31)));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'お知らせのページ' })).getByRole('button', { name: '2 ページ目' }));
    await waitFor(() => expect(items().map((item) => within(item).getByText(/^返信の冒頭/).textContent)).toEqual(['返信の冒頭 31']));
    expect(within(items()[0]!).getByText('未読')).toBeTruthy();
    expect(within(region()).getByRole('heading', { level: 2 })).toBe(document.activeElement);

    api.markAll.mockResolvedValue({ ok: true, value: null });
    await act(async () => fireEvent.click(markAllButton()!));
    expect(api.markAll).toHaveBeenCalledTimes(1);
    expect(env.refresh).toHaveBeenCalledTimes(1);

    // refresh で、サーバの描画が新しい 1 ページ目を渡す
    api.load.mockResolvedValueOnce(ok(numberedPage(2, 31, { read: true })));
    view.rerender(<NoticeSection result={ok(numberedPage(1, 31, { read: true }))} />);
    await waitFor(() => expect(within(items()[0]!).getByText('既読')).toBeTruthy());
    expect(api.load).toHaveBeenLastCalledWith(2);
    expect(items()).toHaveLength(1);
    expect(markAllButton()).toBeNull();
  });

  it('「すべて既読にする」のあとで refresh によりボタンが消えたら、フォーカスを節の見出しに移す (10.13)', async () => {
    api.markAll.mockResolvedValue({ ok: true, value: null });
    const view = renderSection(ok(numberedPage(1, 2)));
    const button = markAllButton()!;
    button.focus();
    await act(async () => fireEvent.click(button));
    expect(env.refresh).toHaveBeenCalledTimes(1);
    view.rerender(<NoticeSection result={ok(numberedPage(1, 2, { read: true }))} />);
    expect(markAllButton()).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(within(region()).getByRole('heading', { level: 2, name: 'お知らせ' })));
  });

  it('「すべて既読にする」を押していなければ、未読がなくなってもフォーカスを動かさない', async () => {
    const view = renderSection(ok(numberedPage(1, 2)));
    view.rerender(<NoticeSection result={ok(numberedPage(1, 2, { read: true }))} />);
    await act(async () => {});
    expect(document.activeElement).toBe(document.body);
  });

  it('「すべて既読にする」が失敗したら、refresh せずに節の中に失敗を出す (10.12)', async () => {
    api.markAll.mockResolvedValue({ ok: false, kind: 'message', messageKey: 'notice.mark-all-read-failed' });
    renderSection(ok(numberedPage(1, 2)));
    await act(async () => fireEvent.click(markAllButton()!));
    expect(env.refresh).not.toHaveBeenCalled();
    expect(within(region()).getByRole('alert').textContent).toBe(ja['notice.mark-all-read-failed']);
    expect(markAllButton()).toBeTruthy();
  });

  it('受け取りがオフなら、その旨と設定への導線を出し、これまでのお知らせも出す (10.16)', () => {
    renderSection(ok(numberedPage(1, 2, { receiving: false, read: true })));
    expect(within(region()).getByText(ja['notice.receiving-off'])).toBeTruthy();
    expect(within(region()).getByRole('link', { name: '設定で受け取りを変える' }).getAttribute('href')).toBe('/settings');
    expect(items()).toHaveLength(2);
  });

  it('受け取りがオンなら、オフの表示を出さない', () => {
    renderSection(ok(numberedPage(1, 2)));
    expect(within(region()).queryByText(ja['notice.receiving-off'])).toBeNull();
    expect(within(region()).queryByRole('link', { name: '設定で受け取りを変える' })).toBeNull();
  });

  it('お知らせがなければ、ここにお知らせすることを出し、失敗の表示を出さない (10.17)', () => {
    renderSection(ok(numberedPage(1, 0)));
    expect(within(region()).getByText(ja['notice.empty'])).toBeTruthy();
    expect(within(region()).queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('list', { name: 'お知らせの一覧' })).toBeNull();
    expect(markAllButton()).toBeNull();
  });

  it('受け取りがオフで、お知らせもなければ、オフの表示と空の表示を出す (10.16, 10.17)', () => {
    renderSection(ok(numberedPage(1, 0, { receiving: false })));
    expect(within(region()).getByText(ja['notice.receiving-off'])).toBeTruthy();
    expect(within(region()).getByText(ja['notice.empty'])).toBeTruthy();
  });

  it('取得できなければ、節の中に、投稿の一覧の失敗と区別した文言で失敗を出す (10.18)', () => {
    renderSection({ ok: false, messageKey: 'error.notices' });
    const alert = within(region()).getByRole('alert');
    expect(alert.textContent).toBe(ja['error.notices']);
    expect(alert.textContent).not.toBe(ja['post.error.list-fetch']);
    expect(within(region()).queryByText(ja['notice.empty'])).toBeNull();
    expect(within(region()).getByRole('heading', { level: 2, name: 'お知らせ' })).toBeTruthy();
  });

  it('2 ページ目を取得できなければ、節の中にお知らせの失敗を出す (10.18)', async () => {
    api.load.mockResolvedValueOnce({ ok: false, messageKey: 'error.notices' });
    renderSection(ok(numberedPage(1, 31)));
    fireEvent.click(screen.getByRole('button', { name: '2 ページ目' }));
    await waitFor(() => expect(within(region()).getByRole('alert').textContent).toBe(ja['error.notices']));
  });

  it('「返信を見る」は、そのお知らせのコメントの位置を指す (10.9)', () => {
    renderSection(ok(numberedPage(1, 1)));
    const link = within(items()[0]!).getByRole('link', { name: /^返信を見る/ });
    expect(link.getAttribute('href')).toBe(`/posts/0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f#comment-${noticeOf(1).commentId}`);
  });
});
