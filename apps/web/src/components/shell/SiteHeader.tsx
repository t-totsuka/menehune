// サイトのヘッダー（design.md の「SiteHeader」、7.1、7.3、8.8）。構成と順はモック集の
// mk-site-header と同じ：スキップリンク、背景の星、バー（ロゴ、お知らせ）、メニュー（メインメニュー、
// 道具（アカウント））。ログイン状態とお知らせの件数は差し込み口から読む (7.4–7.7)。
// メニューの開閉（4.5）、言語とテーマの切り替え（4.6）は後のタスクで足す
import Link from 'next/link';
import { getT } from '../../platform/i18n-server';
import { getUnreadNoticeCount } from '../../platform/notices';
import { getViewer } from '../../platform/viewer';
import { HeaderAccount } from './HeaderAccount';
import { HeaderNotices } from './HeaderNotices';
import { MainNav } from './MainNav';
import styles from './SiteHeader.module.css';
import { SkipLink } from './SkipLink';
import { Starfield } from './Starfield';

export async function SiteHeader() {
  const [t, viewer] = await Promise.all([getT(), getViewer()]);
  // お知らせはログイン中だけ（未ログインには機能があっても出さない）
  const unread = viewer.kind === 'member' ? await getUnreadNoticeCount(viewer) : null;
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
          <HeaderNotices unread={unread} t={t} />
        </div>
        <div className={styles.menu}>
          <MainNav isAdmin={viewer.kind === 'member' && viewer.isAdmin} />
          <div className={styles.tools}>
            <HeaderAccount viewer={viewer} />
          </div>
        </div>
      </div>
    </header>
  );
}
