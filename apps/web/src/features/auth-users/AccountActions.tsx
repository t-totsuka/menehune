'use client';
// 設定の画面のアカウントの区画の中身（design.md の「AccountActions」、4.1、4.3、4.4、10.1、10.2、10.7、10.10）。
// ログアウトのボタンは、ログアウトの窓口（POST /api/auth/sign-out、同じ origin を Next.js の rewrites が API に
// 転送する）を呼び、成功でトップを全体から読み直す（ヘッダーと帯を未ログインにする。4.3）。言語とテーマの Cookie には
// 触れない（4.4）。ヘッダーには置かない（4.1）。
// 退会は、消えるものと元に戻せないことの説明と、退会のボタンを置く（10.1）。ボタンは確認の dialog を開くだけで、
// 確認のボタンでだけ退会の窓口（DELETE /api/me）を呼ぶ（10.2）。成功でトップ（退会の知らせ付き）に移り（10.7）、
// 失敗で退会できなかったことを出してログインのまま残る（10.10）。
// 呼び出しの途中は、ログアウトと退会のどちらも二重に呼ばない
import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { getBrowserApiClient } from '../../platform/api-client';
import { useT } from '../../platform/i18n-client';
import styles from './AccountActions.module.css';

const SIGN_OUT_PATH = '/api/auth/sign-out';
/** ログアウトのあとに移る先 */
export const LOGGED_OUT_PATH = '/';
/** 退会のあとに移る先（AccountNotice が account=withdrawn で退会の知らせを出す。10.7） */
export const WITHDRAWN_PATH = '/?account=withdrawn';

/** その端末のセッションを終える（4.2）。本文は送らない（Better Auth 1.7.29 の sign-out は本文を読まない） */
async function signOut(): Promise<boolean> {
  try {
    const response = await fetch(SIGN_OUT_PATH, { method: 'POST', credentials: 'same-origin' });
    return response.ok;
  } catch {
    return false;
  }
}

/** 退会する（10.3–10.6）。成功は 204 */
async function withdraw(): Promise<boolean> {
  try {
    const response = await getBrowserApiClient().api.me.$delete();
    return response.ok;
  } catch {
    return false;
  }
}

export function AccountActions() {
  const t = useT();
  const id = useId();
  const [logoutFailed, setLogoutFailed] = useState(false);
  const [withdrawFailed, setWithdrawFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // 同じ描画の中で 2 回押されても 1 回だけ呼ぶ（state は次の描画まで変わらないため）
  const busyRef = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const withdrawButtonRef = useRef<HTMLButtonElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  const withdrawTitleId = `${id}-withdraw-title`;
  const withdrawDescriptionId = `${id}-withdraw-description`;
  const confirmTitleId = `${id}-confirm-title`;
  const confirmBodyId = `${id}-confirm-body`;

  function begin(): boolean {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    return true;
  }

  function end(): void {
    busyRef.current = false;
    setBusy(false);
  }

  async function logout(): Promise<void> {
    if (!begin()) return;
    setLogoutFailed(false);
    if (await signOut()) {
      // 全体を読み直して、サーバの描画を未ログインにする（4.3）。移るまで押せないままにする
      globalThis.location.assign(LOGGED_OUT_PATH);
      return;
    }
    end();
    setLogoutFailed(true);
  }

  function openConfirm(): void {
    if (busyRef.current) return;
    setWithdrawFailed(false);
    dialogRef.current?.showModal();
    // 取り消しやすいように、最初のフォーカスはキャンセルに置く
    cancelButtonRef.current?.focus();
  }

  function closeConfirm(): void {
    dialogRef.current?.close();
  }

  async function confirmWithdraw(): Promise<void> {
    if (!begin()) return;
    if (await withdraw()) {
      // 退会の知らせ付きでトップへ（10.7）。移るまで dialog を開いたまま、押せないままにする
      globalThis.location.assign(WITHDRAWN_PATH);
      return;
    }
    // 何も変えずに、ログインのまま残る（10.10）。閉じる前に退会のボタンを押せる状態に描き直し、
    // close でそこへフォーカスを戻せるようにする
    flushSync(() => {
      end();
      setWithdrawFailed(true);
    });
    closeConfirm();
  }

  return (
    <>
      <div className="l-stack">
        <p className="l-cluster">
          <button type="button" data-variant="secondary" disabled={busy} onClick={() => void logout()}>
            {t('nav.logout')}
          </button>
        </p>
        {/* 読み上げに知らせるため、領域は最初から置き、文だけを入れ替える */}
        <p className={styles.result} role="alert">
          {logoutFailed ? t('auth.logout.failed') : ''}
        </p>
      </div>

      <div className="l-stack" role="group" aria-labelledby={withdrawTitleId}>
        <h3 id={withdrawTitleId}>{t('account.withdraw.title')}</h3>
        <p className={styles.text} id={withdrawDescriptionId}>
          {t('account.withdraw.description')}
        </p>
        <p className="l-cluster">
          <button
            ref={withdrawButtonRef}
            type="button"
            className={styles.danger}
            aria-describedby={withdrawDescriptionId}
            aria-haspopup="dialog"
            disabled={busy}
            onClick={openConfirm}
          >
            {t('account.withdraw.button')}
          </button>
        </p>
        <p className={styles.result} role="alert">
          {withdrawFailed ? t('account.withdraw.failed') : ''}
        </p>
      </div>

      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-labelledby={confirmTitleId}
        aria-describedby={confirmBodyId}
        onCancel={(event) => {
          // 退会の途中は Escape で閉じない
          if (busyRef.current) event.preventDefault();
        }}
        onClose={() => withdrawButtonRef.current?.focus()}
      >
        <div className="l-stack">
          <h2 id={confirmTitleId}>{t('account.withdraw.confirm-title')}</h2>
          <p className={styles.text} id={confirmBodyId}>
            {t('account.withdraw.confirm-body')}
          </p>
          <p className="l-cluster">
            <button ref={cancelButtonRef} type="button" data-variant="secondary" disabled={busy} onClick={closeConfirm}>
              {t('button.cancel')}
            </button>
            <button
              type="button"
              className={styles.danger}
              disabled={busy}
              aria-busy={busy ? true : undefined}
              onClick={() => void confirmWithdraw()}
            >
              {t('account.withdraw.confirm')}
            </button>
          </p>
        </div>
      </dialog>
    </>
  );
}
