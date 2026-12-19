import { act, fireEvent, screen } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MutationResult } from './client-api';

const env = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: env.refresh }) }));
const api = vi.hoisted(() => ({ deletePost: vi.fn<(id: string) => Promise<MutationResult<null>>>() }));
vi.mock('./client-api', () => ({ deletePost: api.deletePost }));

const { renderWithI18n } = await import('../../test/render');
const { PostOwnerActions } = await import('./PostOwnerActions');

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

const ID = '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f';

beforeEach(() => {
  env.refresh.mockReset();
  api.deletePost.mockReset();
});

function renderActions() {
  renderWithI18n(<PostOwnerActions postId={ID} />);
  const trigger = screen.getByRole('button', { name: 'この投稿を削除する' });
  const dialog = screen.getByRole('dialog', { hidden: true }) as HTMLDialogElement;
  const confirm = () => screen.getByRole('button', { name: '削除する', hidden: true });
  return { trigger, dialog, confirm };
}

describe('PostOwnerActions (2.1, 3.1, 3.2, 3.9)', () => {
  it('編集の画面への導線を出す (2.1)', () => {
    renderActions();
    expect(screen.getByRole('link', { name: 'この投稿を編集する' }).getAttribute('href')).toBe(`/posts/${ID}/edit`);
  });

  it('削除のボタンは確かめを開くだけで、元に戻せないことを示し、確かめるまで削除しない (3.1, 3.2)', () => {
    const { trigger, dialog } = renderActions();
    fireEvent.click(trigger);
    expect(dialog.open).toBe(true);
    expect(screen.getByText('この投稿を削除しますか？')).toBeTruthy();
    expect(screen.getByText('削除した投稿は元に戻せません。本文、投稿者、コメントは、だれにも表示されなくなります。')).toBeTruthy();
    expect(api.deletePost).not.toHaveBeenCalled();
  });

  it('キャンセルしたら削除しない', () => {
    const { trigger } = renderActions();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル', hidden: true }));
    expect(api.deletePost).not.toHaveBeenCalled();
    expect(env.refresh).not.toHaveBeenCalled();
  });

  it('確かめたら削除し、成功したら画面を読み直して削除済みの表示にする', async () => {
    api.deletePost.mockResolvedValue({ ok: true, value: null });
    const { trigger, confirm, dialog } = renderActions();
    fireEvent.click(trigger);
    await act(async () => fireEvent.click(confirm()));
    expect(api.deletePost).toHaveBeenCalledWith(ID);
    expect(env.refresh).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('失敗したら、読み直さずに、確かめの外に失敗を出す (3.9)', async () => {
    api.deletePost.mockResolvedValue({ ok: false, kind: 'message', messageKey: 'post.error.delete-failed' });
    const { trigger, confirm, dialog } = renderActions();
    fireEvent.click(trigger);
    await act(async () => fireEvent.click(confirm()));
    expect(env.refresh).not.toHaveBeenCalled();
    expect(dialog.open).toBe(false);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('削除できませんでした。投稿はそのままです。時間をおいてもう一度お試しください。');
    expect(dialog.contains(alert)).toBe(false);
  });

  it('回数の上限などの別の失敗は、その文言を出す。もう一度削除して成功したら失敗の表示を消す', async () => {
    api.deletePost.mockResolvedValueOnce({ ok: false, kind: 'message', messageKey: 'error.rate-limited' });
    api.deletePost.mockResolvedValueOnce({ ok: true, value: null });
    const { trigger, confirm } = renderActions();
    fireEvent.click(trigger);
    await act(async () => fireEvent.click(confirm()));
    expect(screen.getByRole('alert').textContent).not.toBe('');
    fireEvent.click(trigger);
    await act(async () => fireEvent.click(confirm()));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(env.refresh).toHaveBeenCalledTimes(1);
  });
});
