import { act, fireEvent, screen } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { ConfirmDialog, type ConfirmDialogProps } from './ConfirmDialog';

// jsdom 31 は dialog の showModal と close を持たない。開閉と close のイベントだけを補う
// （060 の AccountActions.test.tsx と同じ。モーダルと Escape の本当の振る舞いは E2E で確かめる）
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

const TEXTS = {
  triggerLabel: '削除',
  title: 'この投稿を削除しますか？',
  body: '削除した投稿は元に戻せません。本文、投稿者、コメントは、だれにも表示されなくなります。',
  confirmLabel: '削除する',
} as const;

function renderDialog(props: Partial<ConfirmDialogProps> = {}) {
  const onConfirm = props.onConfirm ?? vi.fn();
  renderWithI18n(<ConfirmDialog {...TEXTS} {...props} onConfirm={onConfirm} />);
  const trigger = screen.getByRole('button', { name: '削除' });
  const dialog = screen.getByRole('dialog', { hidden: true });
  if (!(dialog instanceof HTMLDialogElement)) throw new Error('dialog element expected');
  const confirm = () => screen.getByRole('button', { name: '削除する', hidden: true }) as HTMLButtonElement;
  const cancel = () => screen.getByRole('button', { name: 'キャンセル', hidden: true }) as HTMLButtonElement;
  return { onConfirm, trigger, dialog, confirm, cancel };
}

describe('ConfirmDialog (3.2, 8.3)', () => {
  it('最初は閉じていて、元のボタンは確かめの表示を開くことを示す', () => {
    const { trigger, dialog } = renderDialog();
    expect(dialog.open).toBe(false);
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('元のボタンを押すと開き、操作は呼ばない。フォーカスを確かめのボタンに置く', () => {
    const { trigger, dialog, onConfirm, confirm } = renderDialog();
    fireEvent.click(trigger);
    expect(dialog.open).toBe(true);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(confirm());
  });

  it('見出しを名前に、元に戻せないことの説明を説明にする', () => {
    const { trigger, dialog } = renderDialog();
    fireEvent.click(trigger);
    expect(document.getElementById(dialog.getAttribute('aria-labelledby') ?? '')?.textContent).toBe(TEXTS.title);
    expect(document.getElementById(dialog.getAttribute('aria-describedby') ?? '')?.textContent).toBe(TEXTS.body);
  });

  it('キャンセルすると操作を呼ばずに閉じ、フォーカスを元のボタンに戻す', () => {
    const { trigger, dialog, onConfirm, cancel } = renderDialog();
    fireEvent.click(trigger);
    fireEvent.click(cancel());
    expect(dialog.open).toBe(false);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });

  it('Escape（cancel のイベント）で閉じても操作を呼ばず、フォーカスを元のボタンに戻す', () => {
    const { trigger, dialog, onConfirm } = renderDialog();
    fireEvent.click(trigger);
    const notCanceled = dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    if (notCanceled) dialog.close();
    expect(dialog.open).toBe(false);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });

  it('確かめると操作を 1 回だけ呼び、終わったら閉じてフォーカスを元のボタンに戻す', async () => {
    const { trigger, dialog, onConfirm, confirm } = renderDialog({ onConfirm: vi.fn(async () => {}) });
    fireEvent.click(trigger);
    await act(async () => {
      fireEvent.click(confirm());
      // 二重に押しても 1 回だけ呼ぶ
      fireEvent.click(confirm());
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('操作の途中は、ボタンを押せず、Escape でも閉じない', async () => {
    let finish: () => void = () => {};
    const onConfirm = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { trigger, dialog, confirm, cancel } = renderDialog({ onConfirm });
    fireEvent.click(trigger);
    act(() => {
      fireEvent.click(confirm());
    });
    expect(confirm().disabled).toBe(true);
    expect(confirm().getAttribute('aria-busy')).toBe('true');
    expect(cancel().disabled).toBe(true);
    expect(dialog.dispatchEvent(new Event('cancel', { cancelable: true }))).toBe(false);
    expect(dialog.open).toBe(true);
    await act(async () => finish());
    expect(dialog.open).toBe(false);
    expect(confirm().disabled).toBe(false);
  });

  it('操作が失敗して投げても、閉じて押せる状態に戻す', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onConfirm = vi.fn(async () => {
      throw new Error('boom');
    });
    const { trigger, dialog, confirm } = renderDialog({ onConfirm });
    fireEvent.click(trigger);
    await act(async () => fireEvent.click(confirm()));
    expect(dialog.open).toBe(false);
    expect(confirm().disabled).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(consoleError).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it('disabled のときは元のボタンを押せない', () => {
    const { trigger } = renderDialog({ disabled: true });
    expect((trigger as HTMLButtonElement).disabled).toBe(true);
  });

  it('元のボタンに読み上げ用の名前を別に付けられる（見える文字は名前に含める）', () => {
    renderWithI18n(<ConfirmDialog {...TEXTS} triggerAriaLabel="削除（星見の会員 さんのコメント）" onConfirm={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: '削除（星見の会員 さんのコメント）' });
    expect(trigger.textContent).toBe('削除');
  });
});
