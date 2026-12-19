import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MutationResult } from './client-api';
import type { CommentNode } from './CommentTreeView';

const env = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: env.refresh }) }));
const api = vi.hoisted(() => ({
  addComment: vi.fn<(postId: string, body: string, parentId: string | null) => Promise<MutationResult<{ id: string }>>>(),
  deleteComment: vi.fn<(id: string) => Promise<MutationResult<null>>>(),
}));
vi.mock('./client-api', () => ({ addComment: api.addComment, deleteComment: api.deleteComment }));

const { renderWithI18n } = await import('../../test/render');
const { CommentSection } = await import('./CommentSection');

const POST_ID = '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f';

// jsdom は scrollIntoView を持たない。呼ばれたかだけを見る
const scrolled = vi.fn();
beforeEach(() => {
  env.refresh.mockReset();
  api.addComment.mockReset();
  api.deleteComment.mockReset();
  scrolled.mockReset();
  Element.prototype.scrollIntoView = scrolled;
});
afterEach(() => {
  history.replaceState(null, '', '/');
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

function shown(id: string, children: CommentNode[] = []): CommentNode {
  return {
    state: 'shown',
    id,
    depth: 1,
    authorName: `会員${id}`,
    isOwn: false,
    body: `${id} の本文`,
    createdAt: '2026-11-10T09:42:00.000Z',
    replyTo: null,
    children,
  };
}

const TREE: CommentNode[] = [shown('c1'), shown('c2')];

interface Options {
  comments?: CommentNode[];
  isMember?: boolean;
  canComment?: boolean;
  commentLimitReached?: boolean;
  hiddenForOthers?: boolean;
}

function props({ comments = TREE, isMember = true, canComment = true, commentLimitReached = false, hiddenForOthers = false }: Options = {}) {
  return { postId: POST_ID, comments, isMember, canComment, commentLimitReached, hiddenForOthers };
}

function renderSection(options: Options = {}) {
  return renderWithI18n(<CommentSection {...props(options)} />);
}

describe('CommentSection の入力欄 (7.1, 7.10, 7.11, 7.12)', () => {
  it('コメントできる会員には、先頭（ツリーの前）に入力欄を出す (7.1)', () => {
    renderSection();
    const textbox = screen.getByRole('textbox', { name: 'コメントを書く' });
    const tree = screen.getByRole('list', { name: 'コメント' });
    expect(textbox.compareDocumentPosition(tree) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(screen.getAllByRole('button', { name: /さんのコメントに返信する$/ })).toHaveLength(2);
  });

  it('コメントをすべて出す (7.10)', () => {
    renderSection();
    expect(screen.getByText('c1 の本文')).toBeTruthy();
    expect(screen.getByText('c2 の本文')).toBeTruthy();
  });

  it('上限に達したら、入力欄の位置に上限の文言を出し、入力欄と返信の導線を出さない (7.11)', () => {
    renderSection({ canComment: false, commentLimitReached: true });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /返信/ })).toBeNull();
    const notice = screen.getByText('この投稿のコメントは 500 件に達したため、新しいコメントは書けません。');
    const tree = screen.getByRole('list', { name: 'コメント' });
    expect(notice.compareDocumentPosition(tree) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  it('未ログインには、ツリーだけを出し、入力欄、返信の導線、上限の文言を出さない (7.12)', () => {
    renderSection({ isMember: false, canComment: false, commentLimitReached: true });
    expect(screen.getByRole('list', { name: 'コメント' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /返信/ })).toBeNull();
    expect(screen.queryByText(/500 件に達した/)).toBeNull();
  });

  it('自分の一時非表示の投稿では、入力欄の位置にコメントを書けないことを出す (13.3)', () => {
    renderSection({ canComment: false, hiddenForOthers: true });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('一時的に非表示になっている投稿には、コメントを書けません。')).toBeTruthy();
  });

  it('コメントがなければ、まだないことを出す', () => {
    renderSection({ comments: [] });
    expect(screen.getByText('まだコメントはありません。')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'コメント' })).toBeNull();
  });
});

describe('CommentSection のコメントの位置への移動 (7.6, 7.15)', () => {
  it('URL の #comment-{id} のコメントへ移り、フォーカスを置いて目立たせる (7.15)', async () => {
    history.replaceState(null, '', '/posts/x#comment-c2');
    renderSection();
    const target = document.getElementById('comment-c2');
    await waitFor(() => expect(document.activeElement).toBe(target));
    expect(target?.hasAttribute('data-targeted')).toBe(true);
    expect(scrolled).toHaveBeenCalled();
    expect(document.getElementById('comment-c1')?.hasAttribute('data-targeted')).toBe(false);
  });

  it('hash が変わったら、新しいコメントへ移る (7.15)', async () => {
    history.replaceState(null, '', '/posts/x#comment-c1');
    renderSection();
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('comment-c1')));
    await act(async () => {
      history.replaceState(null, '', '/posts/x#comment-c2');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const target = document.getElementById('comment-c2');
    await waitFor(() => expect(document.activeElement).toBe(target));
    expect(target?.hasAttribute('data-targeted')).toBe(true);
    expect(document.getElementById('comment-c1')?.hasAttribute('data-targeted')).toBe(false);
  });

  it('コメントの形でない hash や、ないコメントの hash では、何もしない', () => {
    history.replaceState(null, '', '/posts/x#notices');
    renderSection();
    expect(document.querySelector('[data-targeted]')).toBeNull();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('送れたら、読み直した後のツリーで、新しいコメントの位置へ移る (7.6)', async () => {
    api.addComment.mockResolvedValue({ ok: true, value: { id: 'c3' } });
    const view = renderSection();
    fireEvent.change(screen.getByRole('textbox', { name: 'コメントを書く' }), { target: { value: '3 つめ' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '送信' })));
    expect(env.refresh).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(window.location.hash).toBe('#comment-c3'));
    // refresh の結果のサーバの描画が届くまでは、まだ新しいコメントがない
    expect(document.getElementById('comment-c3')).toBeNull();
    view.rerender(<CommentSection {...props({ comments: [...TREE, shown('c3')] })} />);
    const target = document.getElementById('comment-c3');
    await waitFor(() => expect(document.activeElement).toBe(target));
    expect(target?.hasAttribute('data-targeted')).toBe(true);
  });

  it('移ったあとにツリーが読み直されても、フォーカスを奪い直さない', async () => {
    history.replaceState(null, '', '/posts/x#comment-c1');
    const view = renderSection();
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('comment-c1')));
    const textbox = screen.getByRole('textbox', { name: 'コメントを書く' });
    textbox.focus();
    view.rerender(<CommentSection {...props({ comments: [...TREE] })} />);
    expect(document.activeElement).toBe(textbox);
  });
});
