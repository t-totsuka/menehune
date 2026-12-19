'use client';
// 自分の投稿の画面の 2 列（design.md の「MyPostsView」、9.1）。投稿の一覧の節（先）と、お知らせの節（NoticeSection。
// id="notices" で、ヘッダーの「お知らせ」の導線の行き先）を DOM のこの順に置く。狭い幅は 1 列、960px 以上は 5:2 の
// 2 列にする。投稿の一覧の失敗は投稿の節の中だけに、お知らせの失敗はお知らせの節の中だけに出るので、
// 片方が失敗してももう片方はそのまま出る (9.11, 10.18)
import type { ReactNode } from 'react';
import styles from './MyPostsView.module.css';

export interface MyPostsViewProps {
  /** 投稿の一覧の節（MyPostList） */
  posts: ReactNode;
  /** お知らせの節（NoticeSection） */
  notices: ReactNode;
}

export function MyPostsView({ posts, notices }: MyPostsViewProps) {
  return (
    <div className={styles.layout}>
      {posts}
      {notices}
    </div>
  );
}
