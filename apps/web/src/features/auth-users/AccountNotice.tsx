'use client';
// 退会の知らせ（design.md の「AccountNotice」、10.7）。退会のあとに移るトップ（AccountActions の WITHDRAWN_PATH、
// /?account=withdrawn）でだけ「退会しました」を読み上げ付き（role="status"）で出す。ほかの URL では何も描かない。
// useSearchParams を読むので、共通レイアウトが Suspense の中に置く
import { useSearchParams } from 'next/navigation';
import { useT } from '../../platform/i18n-client';
import styles from './AccountNotice.module.css';

/** 退会の知らせを出す URL の検索パラメータ（WITHDRAWN_PATH と合わせる） */
export const ACCOUNT_PARAM = 'account';
export const ACCOUNT_WITHDRAWN = 'withdrawn';

export function AccountNotice() {
  const t = useT();
  const params = useSearchParams();
  if (params.get(ACCOUNT_PARAM) !== ACCOUNT_WITHDRAWN) return null;
  return (
    <p className={styles.notice} role="status">
      {t('account.withdrawn')}
    </p>
  );
}
