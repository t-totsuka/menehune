import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MutationResult } from './client-api';

const env = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: env.refresh }) }));
const api = vi.hoisted(() => ({
  addComment: vi.fn<(postId: string, body: string, parentId: string | null) => Promise<MutationResult<{ id: string }>>>(),
}));
vi.mock('./client-api', () => ({ addComment: api.addComment }));

const { renderWithI18n } = await import('../../test/render');
const { CommentForm } = await import('./CommentForm');

const POST_ID = '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f';

beforeEach(() => {
  env.refresh.mockReset();
  api.addComment.mockReset();
});

function renderForm(parentId: string | null = null) {
  const onPosted = vi.fn();
  renderWithI18n(<CommentForm postId={POST_ID} parentId={parentId} label="コメントを書く" onPosted={onPosted} />);
  const textbox = screen.getByRole('textbox', { name: 'コメントを書く' }) as HTMLTextAreaElement;
  const type = (value: string) => fireEvent.change(textbox, { target: { value } });
  const submit = () => act(async () => fireEvent.click(screen.getByRole('button', { name: '送信' })));
  return { textbox, type, submit, onPosted };
}

/** 欄の誤りが、aria-invalid と aria-describedby で欄に結び付いているか (14.6) */
function fieldError(textbox: HTMLElement): string | null {
  if (textbox.getAttribute('aria-invalid') !== 'true') return null;
  const ids = (textbox.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
}

describe('CommentForm の送る前の確かめ (7.3, 7.4, 14.6)', () => {
  it('空白だけなら送らずに、欄の直下に誤りを出して欄に結び付け、欄にフォーカスを置く', async () => {
    const { textbox, type, submit } = renderForm();
    type('   ');
    await submit();
    expect(api.addComment).not.toHaveBeenCalled();
    expect(fieldError(textbox)).toBe('コメントを入力してください。');
    expect(document.activeElement).toBe(textbox);
    // 入力した内容は保つ (7.4)
    expect(textbox.value).toBe('   ');
  });

  it('2,000 文字を超えたら送らずに、文字数の誤りを出す (7.3)', async () => {
    const { textbox, type, submit } = renderForm();
    type('あ'.repeat(2001));
    await submit();
    expect(api.addComment).not.toHaveBeenCalled();
    expect(fieldError(textbox)).toBe('コメントは 2,000 文字以内で入力してください（前後の空白は数えません）。');
    expect(textbox.value).toHaveLength(2001);
  });

  it('誤りがなければ、欄の誤りの印を付けない', () => {
    const { textbox } = renderForm();
    expect(textbox.hasAttribute('aria-invalid')).toBe(false);
  });
});

describe('CommentForm の送信の結果 (7.6, 7.14, 11.4)', () => {
  it('成功したら、前後の空白を除いて送り、画面を読み直して、新しいコメントの id を知らせ、欄を空にする', async () => {
    api.addComment.mockResolvedValue({ ok: true, value: { id: 'new1' } });
    const { textbox, type, submit, onPosted } = renderForm('c1');
    type('  しし座流星群、見えました  ');
    await submit();
    expect(api.addComment).toHaveBeenCalledWith(POST_ID, 'しし座流星群、見えました', 'c1');
    expect(env.refresh).toHaveBeenCalledTimes(1);
    expect(onPosted).toHaveBeenCalledWith('new1');
    expect(textbox.value).toBe('');
  });

  it('保存に失敗したら、入力を保ったまま、送れなかったことを出す (7.14)', async () => {
    api.addComment.mockResolvedValue({ ok: false, kind: 'message', messageKey: 'comment.error.save-failed' });
    const { textbox, type, submit, onPosted } = renderForm();
    type('こんばんは');
    await submit();
    expect(screen.getByRole('alert').textContent).toBe('コメントを送れませんでした。入力した内容はそのままです。時間をおいてもう一度お試しください。');
    expect(textbox.value).toBe('こんばんは');
    expect(env.refresh).not.toHaveBeenCalled();
    expect(onPosted).not.toHaveBeenCalled();
  });

  it('回数の上限なら、入力を保ったまま、しばらくしてから試せることを出す (11.4)', async () => {
    api.addComment.mockResolvedValue({ ok: false, kind: 'message', messageKey: 'comment.error.quota' });
    const { textbox, type, submit } = renderForm();
    type('こんばんは');
    await submit();
    expect(screen.getByRole('alert').textContent).toContain('しばらくしてからもう一度お試しください');
    expect(textbox.value).toBe('こんばんは');
  });

  it('サーバが欄の誤りを返したら、欄に結び付けて出し、入力を保つ (7.4)', async () => {
    api.addComment.mockResolvedValue({ ok: false, kind: 'fields', fields: { body: 'comment.error.body-too-long' } });
    const { textbox, type, submit } = renderForm();
    type('長い本文');
    await submit();
    expect(fieldError(textbox)).toBe('コメントは 2,000 文字以内で入力してください（前後の空白は数えません）。');
    expect(textbox.value).toBe('長い本文');
  });

  it('直したあとに送れたら、前の誤りと失敗の表示を消す', async () => {
    api.addComment.mockResolvedValueOnce({ ok: false, kind: 'message', messageKey: 'comment.error.save-failed' });
    api.addComment.mockResolvedValueOnce({ ok: true, value: { id: 'new2' } });
    const { textbox, type, submit } = renderForm();
    type('');
    await submit();
    expect(fieldError(textbox)).not.toBeNull();
    type('こんばんは');
    await submit();
    expect(screen.getByRole('alert')).toBeTruthy();
    await submit();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(fieldError(textbox)).toBeNull();
  });
});
