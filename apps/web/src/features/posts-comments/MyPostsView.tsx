'use client';
// 自分の投稿の画面の 2 列（design.md の「MyPostsView」、9.1）。投稿の一覧の節（先）と、お知らせの節（id="notices"。
// ヘッダーの「お知らせ」の導線の行き先）を DOM のこの順に置く。狭い幅は 1 列、960px 以上は 5:2 の 2 列にする。
// お知らせの節は、見出し（ページ送りのあとにフォーカスを受けられる）と説明の 1 行を持ち、中身は notices で受け取る
// （お知らせの一覧は NoticeSection）。投稿の一覧の失敗は投稿の節の中だけに出るので、お知らせの節はそのまま出る (9.11)
import { useId, type ReactNode } from 'react';
import { useT } from '../../platform/i18n-client';
import styles from './MyPostsView.module.css';

export interface MyPostsViewProps {
  /** 投稿の一覧の節（MyPostList） */
  posts: ReactNode;
  /** お知らせの節の中身 */
  notices?: ReactNode;
}

/** お知らせの節の id（ヘッダーの導線は /my-posts#notices） */
export const NOTICES_SECTION_ID = 'notices';

export function MyPostsView({ posts, notices }: MyPostsViewProps) {
  const t = useT();
  const noticesHeadingId = useId();
  return (
    <div className={styles.layout}>
      {posts}
      <section className="l-stack" id={NOTICES_SECTION_ID} aria-labelledby={noticesHeadingId}>
        <h2 id={noticesHeadingId} tabIndex={-1}>
          {t('notice.label')}
        </h2>
        <p className={styles.hint}>{t('screen.my-posts.notices-hint')}</p>
        {notices}
      </section>
    </div>
  );
}
