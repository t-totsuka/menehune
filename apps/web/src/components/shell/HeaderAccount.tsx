'use client';
// ヘッダーのアカウントの表示（7.4、7.5）。未ログインはログインへのリンク、ログイン中は表示名と
// 設定へのリンク（設定のページでは aria-current="page"）。表示名は利用者が書いた文なので、訳さずに差し込む
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useT } from '../../platform/i18n-client';
import type { Viewer } from '../../platform/viewer';
import styles from './SiteHeader.module.css';

export function HeaderAccount({ viewer }: { viewer: Viewer }) {
  const t = useT();
  const pathname = usePathname();
  if (viewer.kind === 'guest') {
    return (
      <div className={styles.account}>
        <Link href="/login">{t('nav.login')}</Link>
      </div>
    );
  }
  const onSettings = pathname === '/settings' || pathname.startsWith('/settings/');
  return (
    <div className={styles.account}>
      <span className={styles.user}>{t('header.signed-in-as', { name: viewer.displayName })}</span>
      <Link href="/settings" aria-current={onSettings ? 'page' : undefined}>
        {t('nav.settings')}
      </Link>
    </div>
  );
}
