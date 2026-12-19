// トップの画面（070 の design.md「app/page.tsx（トップ）」、6.1, 6.10, 6.11, 6.12）。題名（h1。モック集どおり
// 画面には出さない）と、「今日の暦」「新しい投稿」「今日と直近の天文現象」の 3 つの節を、この順に DOM に置く。
// 暦と天文現象の節は、見出しと準備中の文だけ（中身は後続の spec）。新しい投稿は、サーバの描画で読んだ結果を
// RecentPosts に渡す。960px 以上の 2 列（左に暦と天文現象、右に投稿）は、CSS の格子の領域で並べ替え、DOM の順
// （狭い幅の 1 列の順）は変えない
import { RecentPosts } from '../features/posts-comments/RecentPosts';
import { loadRecentPosts } from '../features/posts-comments/load';
import { getT } from '../platform/i18n-server';
import styles from './page.module.css';

const TODAY_HEADING_ID = 'top-today';
const EVENTS_HEADING_ID = 'top-events';

export default async function TopPage() {
  const [t, recent] = await Promise.all([getT(), loadRecentPosts()]);
  return (
    <div className={styles.top}>
      <h1 className="visually-hidden">{t('screen.top.title')}</h1>
      <section className={`l-stack ${styles.today}`} aria-labelledby={TODAY_HEADING_ID}>
        <h2 id={TODAY_HEADING_ID}>{t('screen.top.today')}</h2>
        <p className="text-muted">{t('screen.top.section-pending')}</p>
      </section>
      <RecentPosts result={recent} className={styles.posts} />
      <section className={`l-stack ${styles.events}`} aria-labelledby={EVENTS_HEADING_ID}>
        <h2 id={EVENTS_HEADING_ID}>{t('screen.top.events')}</h2>
        <p className="text-muted">{t('screen.top.section-pending')}</p>
      </section>
    </div>
  );
}
