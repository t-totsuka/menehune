'use client';
// メインメニュー（7.1、7.2）。URL から今いるページの項目を決め、aria-current="page" と、
// 色だけに頼らない見た目（下線を太く、太字）で示す
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useT } from '../../platform/i18n-client';
import styles from './SiteHeader.module.css';
import { currentNavItem, navItems } from './nav-items';

export function MainNav({ isAdmin }: { isAdmin: boolean }) {
  const t = useT();
  const current = currentNavItem(usePathname());
  return (
    <nav className={styles.nav} aria-label={t('nav.main')}>
      <ul>
        {navItems({ isAdmin }).map((item) => (
          <li key={item.id}>
            <Link href={item.href} aria-current={item.id === current ? 'page' : undefined}>
              {t(item.labelKey)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
