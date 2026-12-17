'use client';
// 会員向けの画面の理由の 1 行（design.md の「LoginRequiredNotice」、5.5、5.6）。未ログインの利用者が会員向けの
// 画面を開いたとき、その画面の入力や操作の代わりに、画面の見出し、理由の 1 行、ログインへのリンクだけを描く。
// リンクの戻り先は loginHref で検査し、安全なときだけ next に入れる（ログインのあとにこの画面へ戻す、5.6）。
// 後続の spec の会員向けの画面も使うので、index.ts から書き出す
import type { MessageKey } from '@menehune/i18n';
import Link from 'next/link';
import { useT } from '../../platform/i18n-client';
import { loginHref } from '../../platform/return-to';

export interface LoginRequiredNoticeProps {
  /** 画面の見出し（例：screen.settings.title） */
  titleKey: MessageKey;
  /** 理由の 1 行（例：screen.settings.login-required） */
  reasonKey: MessageKey;
  /** ログインのあとに戻る画面（例：/settings） */
  returnTo: string;
}

export function LoginRequiredNotice({ titleKey, reasonKey, returnTo }: LoginRequiredNoticeProps) {
  const t = useT();
  return (
    <>
      <h1>{t(titleKey)}</h1>
      <p>{t(reasonKey)}</p>
      <Link href={loginHref(returnTo)}>{t('guest-notice.login')}</Link>
    </>
  );
}
