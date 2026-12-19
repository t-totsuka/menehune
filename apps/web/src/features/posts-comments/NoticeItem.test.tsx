import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MutationResult, NoticeView } from './client-api';

const env = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: env.push }) }));
const api = vi.hoisted(() => ({ markNoticeRead: vi.fn<(id: string) => Promise<MutationResult<null>>>() }));
vi.mock('./client-api', () => ({ markNoticeRead: api.markNoticeRead }));

const { renderWithI18n } = await import('../../test/render');
const { NoticeItem } = await import('./NoticeItem');

const POST_ID = '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f';
const COMMENT_ID = '1c8f7e4d-2a3b-4c5d-9e0f-1a2b3c4d5e6f';
const DESTINATION = `/posts/${POST_ID}#comment-${COMMENT_ID}`;

function noticeOf(overrides: Partial<NoticeView> = {}): NoticeView {
  return {
    id: '2d9a8b5e-3b4c-4d5e-8f0a-2b3c4d5e6f70',
    kind: 'reply',
    read: false,
    // 日本時間では 2026年11月16日 18:42
    createdAt: '2026-11-16T09:42:00.000Z',
    actorName: '星野',
    myCommentExcerpt: '流星がたくさん見えました',
    commentExcerpt: 'こちらでも見えました',
    postId: POST_ID,
    commentId: COMMENT_ID,
    postAuthorName: '月見',
    postTargetDate: '2026-11-17',
    ...overrides,
  };
}

function renderItem(notice: NoticeView) {
  renderWithI18n(
    <ul>
      <NoticeItem notice={notice} />
    </ul>,
  );
  return screen.getByRole('listitem');
}

const openLink = () => screen.getByRole('link', { name: '返信を見る（星野 さん、2026年11月16日(月) 18:42）' });

beforeEach(() => {
  env.push.mockReset();
  api.markNoticeRead.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('NoticeItem (10.8–10.10)', () => {
  it('返信のお知らせに、未読の文字、日本時間の日時、した人、自分のコメントの冒頭、返信の冒頭、どの投稿かを出す (10.8)', () => {
    const item = renderItem(noticeOf());
    expect(item.getAttribute('data-read')).toBe('false');
    expect(within(item).getByText('未読')).toBeTruthy();
    const time = within(item).getByText('2026年11月16日(月) 18:42');
    expect(time.tagName).toBe('TIME');
    expect(time.getAttribute('datetime')).toBe('2026-11-16T09:42:00.000Z');
    expect(within(item).getByText('星野 さんが、あなたのコメントに返信しました')).toBeTruthy();
    expect(within(item).getByText('あなたのコメント：')).toBeTruthy();
    expect(within(item).getByText('流星がたくさん見えました')).toBeTruthy();
    expect(within(item).getByText('返信：')).toBeTruthy();
    expect(within(item).getByText('こちらでも見えました')).toBeTruthy();
    expect(within(item).getByText('投稿：')).toBeTruthy();
    expect(within(item).getByText('月見 さんの投稿（2026年11月17日(火)）')).toBeTruthy();
  });

  it('投稿へのコメントのお知らせは、自分のコメントの冒頭を出さず、コメントの冒頭を出す。既読なら既読の文字 (10.8)', () => {
    const item = renderItem(noticeOf({ kind: 'comment', myCommentExcerpt: null, read: true }));
    expect(item.getAttribute('data-read')).toBe('true');
    expect(within(item).getByText('既読')).toBeTruthy();
    expect(within(item).queryByText('未読')).toBeNull();
    expect(within(item).getByText('星野 さんが、あなたの投稿にコメントしました')).toBeTruthy();
    expect(within(item).queryByText('あなたのコメント：')).toBeNull();
    expect(within(item).getByText('コメント：')).toBeTruthy();
    expect(within(item).getByText('こちらでも見えました')).toBeTruthy();
  });

  it('「返信を見る」の導線は、投稿の詳細のそのコメントの位置を指す (10.9)', () => {
    renderItem(noticeOf());
    expect(openLink().getAttribute('href')).toBe(DESTINATION);
    expect(openLink().textContent).toBe('返信を見る');
  });

  it('押したら既読にしてから、コメントの位置へ移る (10.9, 10.10)', async () => {
    let resolve: (value: MutationResult<null>) => void = () => {};
    api.markNoticeRead.mockReturnValue(new Promise((r) => (resolve = r)));
    renderItem(noticeOf());
    fireEvent.click(openLink());
    expect(api.markNoticeRead).toHaveBeenCalledWith('2d9a8b5e-3b4c-4d5e-8f0a-2b3c4d5e6f70');
    expect(env.push).not.toHaveBeenCalled();
    await act(async () => resolve({ ok: true, value: null }));
    expect(env.push).toHaveBeenCalledWith(DESTINATION);
  });

  it('既読にできなくても、コメントの位置へ移る (10.9)', async () => {
    api.markNoticeRead.mockResolvedValue({ ok: false, kind: 'message', messageKey: 'notice.mark-all-read-failed' });
    renderItem(noticeOf());
    await act(async () => fireEvent.click(openLink()));
    expect(env.push).toHaveBeenCalledWith(DESTINATION);
  });

  it('既読の呼び出しが投げても、コメントの位置へ移る (10.9)', async () => {
    api.markNoticeRead.mockRejectedValue(new Error('network'));
    renderItem(noticeOf());
    await act(async () => fireEvent.click(openLink()));
    expect(env.push).toHaveBeenCalledWith(DESTINATION);
  });

  it('既読の呼び出しは最長 2 秒だけ待ち、返らなければそのまま移る (10.9)', async () => {
    vi.useFakeTimers();
    api.markNoticeRead.mockReturnValue(new Promise(() => {}));
    renderItem(noticeOf());
    fireEvent.click(openLink());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1999);
    });
    expect(env.push).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(env.push).toHaveBeenCalledWith(DESTINATION);
    expect(env.push).toHaveBeenCalledTimes(1);
  });

  it('待っているあいだに何度押しても、既読の呼び出しと移動は 1 回だけ', async () => {
    let resolve: (value: MutationResult<null>) => void = () => {};
    api.markNoticeRead.mockReturnValue(new Promise((r) => (resolve = r)));
    renderItem(noticeOf());
    fireEvent.click(openLink());
    fireEvent.click(openLink());
    await act(async () => resolve({ ok: true, value: null }));
    expect(api.markNoticeRead).toHaveBeenCalledTimes(1);
    expect(env.push).toHaveBeenCalledTimes(1);
  });
});
