'use client';
// 「ログイン」の画面の中身（design.md の「LoginView」、1.1、1.6–1.10、2.3）。構造はモック集の
// screens/login.html に合わせる。未ログインなら案内と Google でログインするボタン、会員ならボタンの代わりに
// 「すでにログイン」とトップと設定へのリンクを描く。受け取る情報と受け取らない情報の一覧と、
// プライバシーポリシーへのリンクはどちらにも描く。モック集の注記（screen.login.mock-note）は描かない（1.9）
import Link from 'next/link';
import { useState } from 'react';
import { useT } from '../../platform/i18n-client';
import { GoogleSignInButton } from './GoogleSignInButton';
import styles from './LoginView.module.css';
import type { LoginResult } from './login-result';

export type { LoginResult } from './login-result';

export interface LoginViewProps {
  /** 会員なら表示名。未ログインなら null */
  member: { displayName: string } | null;
  /** ログインのあとに戻る画面（クエリの next。検査はボタンが行う） */
  returnTo: string | null;
  result: LoginResult;
}

const INFO_HEADING_ID = 'login-info';

export function LoginView({ member, returnTo, result }: LoginViewProps) {
  const t = useT();
  // ボタンでの呼び出しの失敗。Google からの戻りの結果より新しいので、こちらを出す
  const [startFailed, setStartFailed] = useState(false);
  const shown: LoginResult = startFailed ? 'failed' : result;

  return (
    <>
      <h1>{t('screen.login.title')}</h1>
      {member === null ? (
        <div className="l-stack">
          <p>{t('screen.login.intro')}</p>
          {shown !== null ? (
            <p className={styles.result} role="alert">
              {t(shown === 'canceled' ? 'auth.login.canceled' : 'auth.login.failed')}
            </p>
          ) : null}
          <p className="l-cluster">
            <GoogleSignInButton returnTo={returnTo} onFailure={() => setStartFailed(true)} />
          </p>
        </div>
      ) : (
        <div className={`${styles.notice} l-stack`} role="note">
          <p>{t('screen.login.already', { name: member.displayName })}</p>
          <p className="l-cluster">
            <Link href="/">{t('screen.login.to-top')}</Link>
            <Link href="/settings">{t('nav.settings')}</Link>
          </p>
        </div>
      )}
      <section className="l-stack" aria-labelledby={INFO_HEADING_ID}>
        <h2 id={INFO_HEADING_ID}>{t('screen.login.info')}</h2>
        <p>{t('screen.login.minimal')}</p>
        <ul className={styles.infoList}>
          <li>{t('screen.login.received.id')}</li>
          <li>{t('screen.login.received.name')}</li>
        </ul>
        <h3>{t('screen.login.not-received')}</h3>
        <ul className={styles.infoList}>
          <li>{t('screen.login.not-received.password')}</li>
          <li>{t('screen.login.not-received.services')}</li>
          <li>{t('screen.login.not-received.location')}</li>
          <li>{t('screen.login.not-received.email')}</li>
        </ul>
        <p>
          <Link href="/privacy">{t('screen.login.privacy')}</Link>
        </p>
      </section>
    </>
  );
}
