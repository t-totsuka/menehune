'use client';
// 削除の確かめ（design.md の「ConfirmDialog」、3.2、8.3）。投稿の削除（PostOwnerActions）とコメントの削除
// （CommentTreeView）で使う。元のボタン（削除）は <dialog> を開くだけで、確かめのボタンでだけ onConfirm を呼ぶ。
// 開いたら確かめのボタンにフォーカスを置き、閉じたら（キャンセル、Escape、確かめのあと）元のボタンに戻す
// （060 の AccountActions と同じ作り）。元に戻せないことは body の文で示す（post.delete.confirm-body など）。
// onConfirm の途中は、ボタンを押せず、Escape でも閉じない。終わったら閉じる。失敗の表示は呼ぶ側が dialog の外に出す
import { useId, useRef, useState } from 'react';
import { useT } from '../../platform/i18n-client';
import styles from './ConfirmDialog.module.css';

export interface ConfirmDialogProps {
  /** 元のボタンの文字（例：button.delete） */
  triggerLabel: string;
  /** 元のボタンの読み上げ用の名前。見える文字（triggerLabel）を含める。省くと triggerLabel */
  triggerAriaLabel?: string;
  /** 確かめの見出し（dialog の名前） */
  title: string;
  /** 確かめの説明（dialog の説明）。元に戻せないことを書く */
  body: string;
  /** 確かめのボタンの文字 */
  confirmLabel: string;
  /** 確かめたときの操作。終わるまで dialog を開いたまま押せなくし、終わったら閉じる。結果の表示は呼ぶ側が持つ */
  onConfirm: () => Promise<void> | void;
  /** 元のボタンを押せなくする */
  disabled?: boolean;
}

export function ConfirmDialog({
  triggerLabel,
  triggerAriaLabel,
  title,
  body,
  confirmLabel,
  onConfirm,
  disabled = false,
}: ConfirmDialogProps) {
  const t = useT();
  const id = useId();
  const [busy, setBusy] = useState(false);
  // 同じ描画の中で 2 回押されても 1 回だけ呼ぶ（state は次の描画まで変わらないため）
  const busyRef = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const titleId = `${id}-title`;
  const bodyId = `${id}-body`;

  function open(): void {
    if (busyRef.current) return;
    dialogRef.current?.showModal();
    confirmRef.current?.focus();
  }

  function close(): void {
    dialogRef.current?.close();
  }

  async function confirm(): Promise<void> {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await onConfirm();
    } catch (error) {
      // 呼ぶ側は失敗を自分で表示する約束。投げられても、押せないまま残らないようにする
      console.error(error);
    } finally {
      busyRef.current = false;
      setBusy(false);
      close();
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={styles.danger}
        aria-label={triggerAriaLabel}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={open}
      >
        {triggerLabel}
      </button>
      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onCancel={(event) => {
          // 操作の途中は Escape で閉じない
          if (busyRef.current) event.preventDefault();
        }}
        onClose={() => triggerRef.current?.focus()}
      >
        <div className="l-stack">
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <p id={bodyId} className={styles.text}>
            {body}
          </p>
          <p className="l-cluster">
            <button type="button" data-variant="secondary" disabled={busy} onClick={close}>
              {t('button.cancel')}
            </button>
            <button
              ref={confirmRef}
              type="button"
              className={styles.danger}
              disabled={busy}
              aria-busy={busy ? true : undefined}
              onClick={() => void confirm()}
            >
              {confirmLabel}
            </button>
          </p>
        </div>
      </dialog>
    </>
  );
}
