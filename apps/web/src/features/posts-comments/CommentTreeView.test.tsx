import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
const { CommentTreeView } = await import('./CommentTreeView');

// jsdom は dialog の showModal と close を持たない。開閉と close のイベントだけを補う（ConfirmDialog.test.tsx と同じ）
const dialogProto: { showModal?: (() => void) | undefined; close?: (() => void) | undefined } = HTMLDialogElement.prototype;
beforeAll(() => {
  dialogProto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  dialogProto.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterAll(() => {
  delete dialogProto.showModal;
  delete dialogProto.close;
});

beforeEach(() => {
  env.refresh.mockReset();
  api.addComment.mockReset();
  api.deleteComment.mockReset();
});

const POST_ID = '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f';

function shown(id: string, depth: number, over: Partial<Extract<CommentNode, { state: 'shown' }>> = {}): CommentNode {
  return {
    state: 'shown',
    id,
    depth,
    authorName: `会員${id}`,
    isOwn: false,
    body: `${id} の本文`,
    createdAt: '2026-11-10T09:42:00.000Z',
    replyTo: null,
    children: [],
    ...over,
  };
}

/** 深さ 1 から 8 まで、1 本につながったコメント（7 段目から先は返信先を持つ。サーバの CommentTree と同じ） */
function chain(): CommentNode[] {
  let node: CommentNode | null = null;
  for (let depth = 8; depth >= 1; depth -= 1) {
    const replyTo = depth > 6 ? { kind: 'member' as const, displayName: `会員d${depth - 1}` } : null;
    node = shown(`d${depth}`, depth, { replyTo, children: node === null ? [] : [node] });
  }
  return node === null ? [] : [node];
}

function item(id: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`li[data-comment-id="${id}"]`);
  if (el === null) throw new Error(`no comment ${id}`);
  return el;
}

function renderTree(nodes: CommentNode[], options: { canReply?: boolean; targetedId?: string | null } = {}) {
  const onPosted = vi.fn();
  renderWithI18n(
    <CommentTreeView postId={POST_ID} nodes={nodes} canReply={options.canReply ?? true} targetedId={options.targetedId ?? null} onPosted={onPosted} />,
  );
  return { onPosted };
}

describe('CommentTreeView のツリー (7.7, 7.8, 7.9)', () => {
  it('見せる節には、表示名、日時（日本時間）、本文を出す (7.9)', () => {
    renderTree([shown('c1', 1, { body: 'https://example.com を見て' })]);
    const box = within(item('c1'));
    expect(box.getByText('会員c1')).toBeTruthy();
    expect(box.getByText('2026年11月10日(火) 18:42').getAttribute('dateTime')).toBe('2026-11-10T09:42:00.000Z');
    // 本文は投稿と同じ表示（URL のリンク）にする (5.3)
    expect(box.getByRole('link', { name: /https:\/\/example\.com/ }).getAttribute('href')).toBe('https://example.com');
  });

  it('一番上の一覧は「コメント」の名前の ol で、各コメントは li にする', () => {
    renderTree([shown('c1', 1), shown('c2', 1)]);
    const list = screen.getByRole('list', { name: 'コメント' });
    expect(list.tagName).toBe('OL');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  });

  it('1〜6 段目は返信の一覧を字下げし、7 段目から先は字下げしない (7.8)', () => {
    renderTree(chain());
    for (let depth = 2; depth <= 8; depth += 1) {
      const list = item(`d${depth}`).parentElement;
      expect(list?.getAttribute('data-indent')).toBe(depth <= 6 ? 'step' : 'flat');
      expect(item(`d${depth}`).getAttribute('data-depth')).toBe(String(depth));
    }
  });

  it('7 段目から先は、どのコメントへの返信かを出し、6 段目までは出さない (7.8)', () => {
    renderTree(chain());
    expect(within(item('d7')).getAllByText('会員d6 さんへの返信')[0]).toBeTruthy();
    expect(within(item('d8')).getByText('会員d7 さんへの返信')).toBeTruthy();
    expect(document.querySelector(`li[data-comment-id="d6"] > div`)?.textContent).not.toContain('さんへの返信');
  });
});

describe('CommentTreeView の削除されたコメント (8.5, 8.7, 12.2, 13.4)', () => {
  const tree = (): CommentNode[] => [
    {
      state: 'removed',
      id: 'r1',
      depth: 1,
      replyTo: null,
      children: [shown('c2', 2, { replyTo: { kind: 'removed' } })],
    },
  ];

  it('「削除された」節は「削除されたコメント」だけを出し、返信のツリーの形を保つ (8.5)', () => {
    renderTree(tree());
    const removed = item('r1');
    expect(removed.querySelector(':scope > div')?.textContent).toBe('削除されたコメント');
    expect(item('c2').parentElement?.closest('li')).toBe(removed);
  });

  it('削除されたコメントへの返信には「削除されたコメントへの返信」と出す (8.7)', () => {
    renderTree(tree());
    expect(within(item('c2')).getByText('削除されたコメントへの返信')).toBeTruthy();
  });

  it('「削除された」節には、返信と削除の導線を出さない', () => {
    renderTree(tree());
    const own = item('r1').querySelector(':scope > div');
    expect(own?.querySelector('button')).toBeNull();
  });
});

describe('CommentTreeView の返信の導線 (7.1, 7.12)', () => {
  it('未ログイン（返信できない）では、返信の導線を出さない (7.12)', () => {
    renderTree(chain(), { canReply: false });
    expect(screen.queryByRole('button', { name: /返信/ })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('返信の導線を押すと、返信先のコメントの下に入力欄を開く', () => {
    renderTree([shown('c1', 1, { children: [shown('c2', 2)] }), shown('c3', 1)]);
    const open = screen.getByRole('button', { name: '会員c1 さんのコメントに返信する' });
    expect(open.textContent).toBe('返信');
    expect(open.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(open);
    expect(open.getAttribute('aria-expanded')).toBe('true');
    const textbox = screen.getByRole('textbox', { name: '会員c1 さんへの返信を書く' });
    // 返信先の li の中で、返信先の本文の後、返信の一覧の前に置く
    const target = item('c1');
    expect(target.contains(textbox)).toBe(true);
    expect(item('c2').contains(textbox)).toBe(false);
    const box = target.querySelector(':scope > div');
    expect(box !== null && (box.compareDocumentPosition(textbox) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).toBe(true);
    expect(document.activeElement).toBe(textbox);
  });

  it('返信を送れたら入力欄を閉じ、新しいコメントの id を知らせる (7.6)', async () => {
    api.addComment.mockResolvedValue({ ok: true, value: { id: 'new1' } });
    const { onPosted } = renderTree([shown('c1', 1)]);
    fireEvent.click(screen.getByRole('button', { name: '会員c1 さんのコメントに返信する' }));
    fireEvent.change(screen.getByRole('textbox', { name: '会員c1 さんへの返信を書く' }), { target: { value: ' ありがとう ' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '送信' })));
    expect(api.addComment).toHaveBeenCalledWith(POST_ID, 'ありがとう', 'c1');
    expect(onPosted).toHaveBeenCalledWith('new1');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('キャンセルで返信の入力欄を閉じる', () => {
    renderTree([shown('c1', 1)]);
    fireEvent.click(screen.getByRole('button', { name: '会員c1 さんのコメントに返信する' }));
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }));
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('キャンセルで閉じたら、そのコメントの返信の導線にフォーカスを戻す', () => {
    renderTree([shown('c1', 1), shown('c2', 1)]);
    const open = screen.getByRole('button', { name: '会員c2 さんのコメントに返信する' });
    fireEvent.click(open);
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }));
    expect(document.activeElement).toBe(open);
    expect(open.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('CommentTreeView のコメントの削除 (8.1, 8.3)', () => {
  it('自分のコメントにだけ削除のボタンを出す (8.1)', () => {
    renderTree([shown('c1', 1, { isOwn: true }), shown('c2', 1)]);
    expect(within(item('c1')).getByRole('button', { name: '削除' })).toBeTruthy();
    expect(within(item('c2')).queryByRole('button', { name: '削除' })).toBeNull();
  });

  it('確かめるまで削除せず、確かめたら削除して画面を読み直す (8.3)', async () => {
    api.deleteComment.mockResolvedValue({ ok: true, value: null });
    renderTree([shown('c1', 1, { isOwn: true })]);
    fireEvent.click(within(item('c1')).getByRole('button', { name: '削除' }));
    expect(screen.getByText('このコメントを削除しますか？')).toBeTruthy();
    expect(api.deleteComment).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '削除する', hidden: true })));
    expect(api.deleteComment).toHaveBeenCalledWith('c1');
    expect(env.refresh).toHaveBeenCalledTimes(1);
  });

  it('削除に失敗したら、読み直さずに、コメントの近くに失敗を出す', async () => {
    api.deleteComment.mockResolvedValue({ ok: false, kind: 'message', messageKey: 'comment.error.delete-failed' });
    renderTree([shown('c1', 1, { isOwn: true })]);
    fireEvent.click(within(item('c1')).getByRole('button', { name: '削除' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '削除する', hidden: true })));
    expect(env.refresh).not.toHaveBeenCalled();
    expect(within(item('c1')).getByRole('alert').textContent).toBe('コメントを削除できませんでした。時間をおいてもう一度お試しください。');
  });
});

describe('CommentTreeView のコメントの位置 (7.15)', () => {
  it('各コメントは comment-{id} の id を持ち、フォーカスを受けられる', () => {
    renderTree([shown('c1', 1)]);
    const anchor = document.getElementById('comment-c1');
    expect(anchor).not.toBeNull();
    expect(anchor?.getAttribute('tabindex')).toBe('-1');
    expect(item('c1').contains(anchor)).toBe(true);
  });

  it('目立たせるコメントにだけ data-targeted を付ける', () => {
    renderTree([shown('c1', 1), shown('c2', 1)], { targetedId: 'c2' });
    expect(document.getElementById('comment-c2')?.hasAttribute('data-targeted')).toBe(true);
    expect(document.getElementById('comment-c1')?.hasAttribute('data-targeted')).toBe(false);
  });
});
