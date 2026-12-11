'use client';
// 未ログインの案内の帯の中身（7.4）。ログインのページでは出さない。URL はクライアントで読む
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useT } from '../../platform/i18n-client';
import styles from './GuestNoticeBand.module.css';

export function GuestNoticeBandContent() {
  const t = useT();
  if (usePathname() === '/login') return null;
  return (
    <section className={styles.band} aria-label={t('guest-notice.band-label')}>
      <div className={styles.inner}>
        <p className={styles.text}>{t('guest-notice.read-only')}</p>
        <Link className={styles.login} href="/login">
          {t('guest-notice.login')}
        </Link>
      </div>
    </section>
  );
}
