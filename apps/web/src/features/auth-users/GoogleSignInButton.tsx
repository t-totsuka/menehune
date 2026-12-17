'use client';
// Google でログインするボタン（design.md の「GoogleSignInButton」、1.1、1.5–1.7）。押すとログインの開始の窓口
// （POST /api/auth/sign-in/social、同じ origin を Next.js の rewrites が API に転送する）を呼び、応答の url
// （Google の同意の画面）に移る。完了の戻り先は /login/complete?next={戻り先}、失敗の戻り先はこの画面
// （/login?next={戻り先}。Better Auth が error を付けて戻す）。戻り先は safeReturnPath で検査したものだけを渡す。
// 呼び出しに失敗したら onFailure で失敗の表示にする。押してから移るまでは、二重に押せないようにする
import { useState } from 'react';
import { useT } from '../../platform/i18n-client';
import { loginHref, safeReturnPath } from '../../platform/return-to';
import styles from './LoginView.module.css';

const SIGN_IN_PATH = '/api/auth/sign-in/social';
const COMPLETE_PATH = '/login/complete';

/** ログインの開始の窓口に送る本文（Better Auth 1.7.29 の sign-in/social。相対パスは同じ origin として通る） */
export function signInRequestBody(returnTo: string | null): {
  provider: 'google';
  callbackURL: string;
  errorCallbackURL: string;
  disableRedirect: true;
} {
  const next = safeReturnPath(returnTo);
  return {
    provider: 'google',
    callbackURL: next === null ? COMPLETE_PATH : `${COMPLETE_PATH}?${new URLSearchParams({ next }).toString()}`,
    errorCallbackURL: loginHref(next),
    // 応答の Location ではなく本文の url で移る（design.md の API Contract）
    disableRedirect: true,
  };
}

/** 開始の窓口を呼び、移る先の URL を返す。失敗（通信、エラーの応答、URL のない応答）は null */
async function requestSignInUrl(returnTo: string | null): Promise<string | null> {
  try {
    const response = await fetch(SIGN_IN_PATH, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(signInRequestBody(returnTo)),
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null || !('url' in body)) return null;
    return typeof body.url === 'string' && body.url !== '' ? body.url : null;
  } catch {
    return null;
  }
}

export interface GoogleSignInButtonProps {
  /** ログインのあとに戻る画面（検査前の値。安全でなければ渡さない） */
  returnTo: string | null;
  /** 呼び出しに失敗したとき（1.7 の失敗の表示） */
  onFailure(): void;
}

export function GoogleSignInButton({ returnTo, onFailure }: GoogleSignInButtonProps) {
  const t = useT();
  const [submitting, setSubmitting] = useState(false);

  async function start() {
    if (submitting) return;
    setSubmitting(true);
    const url = await requestSignInUrl(returnTo);
    if (url === null) {
      setSubmitting(false);
      onFailure();
      return;
    }
    // 移る途中も押せないままにする（ページを離れるまで submitting を戻さない）
    globalThis.location.assign(url);
  }

  return (
    <button type="button" onClick={() => void start()} disabled={submitting} aria-busy={submitting ? true : undefined}>
      <span className={styles.signinMark} aria-hidden="true" />
      <span>{t('screen.login.google')}</span>
    </button>
  );
}
