'use client';
// トップの「新しい投稿」の節（design.md の「RecentPosts」、6.1, 6.7, 6.8, 6.9）。サーバの描画で読んだ結果
// （loadRecentPosts）を受け取り、新しい順に 10 件までの PostCard を出す。0 件なら投稿がないことを、
// 取得の失敗なら Loaded の文言のキーの警告を、この節の中だけに出す（ほかの節はそのまま出す）
import { useId } from 'react';
import type { Loaded } from '../../components/pager/types';
import { useT } from '../../platform/i18n-client';
import type { PostSummary } from './client-api';
import { PostCard } from './PostCard';
import styles from './RecentPosts.module.css';

/** トップに出す件数の上限 (6.1) */
export const RECENT_POSTS_LIMIT = 10;

export interface RecentPostsProps {
  result: Loaded<readonly PostSummary[]>;
  /** 配置のためのクラス（トップの格子の領域） */
  className?: string | undefined;
}

export function RecentPosts({ result, className }: RecentPostsProps) {
  const t = useT();
  const headingId = useId();
  return (
    <section className={className === undefined ? 'l-stack' : `l-stack ${className}`} aria-labelledby={headingId}>
      <h2 id={headingId}>{t('screen.top.posts')}</h2>
      {!result.ok ? (
        <p className={styles.error} role="alert">
          {t(result.messageKey)}
        </p>
      ) : result.data.length === 0 ? (
        <p>{t('empty.posts')}</p>
      ) : (
        <ul className={styles.list}>
          {result.data.slice(0, RECENT_POSTS_LIMIT).map((post) => (
            <li key={post.id}>
              <PostCard post={post} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
