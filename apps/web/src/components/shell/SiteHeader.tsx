// サイトのヘッダー（design.md の「SiteHeader」、7.1、7.3、8.8）。構成と順はモック集の
// mk-site-header と同じ：スキップリンク、背景の星、バー（ロゴ）、メニュー（メインメニュー）。
// お知らせとアカウント（4.4）、メニューの開閉（4.5）、言語とテーマの切り替え（4.6）は後のタスクで足す
import Link from 'next/link';
import { getT } from '../../platform/i18n-server';
import { MainNav } from './MainNav';
import styles from './SiteHeader.module.css';
import { SkipLink } from './SkipLink';
import { Starfield } from './Starfield';

export async function SiteHeader() {
  const t = await getT();
  return (
    <header className={styles.header}>
      <SkipLink label={t('nav.skip-to-content')} />
      <Starfield />
      <div className={styles.inner}>
        <div className={styles.bar}>
          <Link className={styles.logo} href="/">
            <span className={styles.logoMark} aria-hidden="true">
              ✦
            </span>
            <span>{t('site.name')}</span>
          </Link>
        </div>
        <div className={styles.menu}>
          <MainNav isAdmin={false} />
        </div>
      </div>
    </header>
  );
}
