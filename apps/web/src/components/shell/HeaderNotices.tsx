// ヘッダーのお知らせのリンク（7.7）。件数を文字で出し（色だけに頼らない）、0 件は件数なしのリンクにする。
// 件数がない（機能がない）ときと未ログインのときは何も出さない
import Link from 'next/link';
import type { Translator } from '@menehune/i18n';
import styles from './SiteHeader.module.css';

export function HeaderNotices({ unread, t }: { unread: number | null; t: Translator }) {
  if (unread === null) return null;
  return (
    <Link className={styles.notices} href="/my-posts#notices" data-unread={unread}>
      {unread > 0 ? t('notice.header-unread', { count: unread }) : t('notice.label')}
    </Link>
  );
}
