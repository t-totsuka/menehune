// サイトのフッター（design.md の「SiteFooter」、7.8）。出典表示とプライバシーポリシーへのリンク
import Link from 'next/link';
import { getT } from '../../platform/i18n-server';
import styles from './SiteFooter.module.css';

export async function SiteFooter() {
  const t = await getT();
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <nav className={styles.nav} aria-label={t('footer.links')}>
          <ul>
            <li>
              <Link href="/attribution">{t('screen.attribution.title')}</Link>
            </li>
            <li>
              <Link href="/privacy">{t('screen.privacy.title')}</Link>
            </li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
