'use client';
// 日の詳細の「投稿」の列（design.md の「DayPosts」、6.2–6.9）。サーバの描画で読んだ 1 ページ目（loadDayPosts）を
// 受け取り、読み上げ用の見出し「投稿」、PostCard の一覧、ページ送り（30 件ごと。2 ページ目からはブラウザで読む）を出す。
// 「投稿する」（その日付を初期値にする）は、会員で、日付が今日から翌年の 12 月 31 日までのときだけ出す (6.5, 6.6)。
// 今日より前の日でも一覧は出す (6.4)。取得の失敗はこの列の中だけに出し、暦と日月の出没はそのまま出す (6.9)
import { isAllowedTargetDate } from '@menehune/shared';
import Link from 'next/link';
import { useCallback, useId, useRef, type RefObject } from 'react';
import { Pager } from '../../components/pager/Pager';
import type { Loaded, Page } from '../../components/pager/types';
import { usePagedList } from '../../components/pager/use-paged-list';
import { useT } from '../../platform/i18n-client';
import { loadDayPostsPage, type PostSummary } from './client-api';
import styles from './DayPosts.module.css';
import { PostCard } from './PostCard';

export interface DayPostsProps {
  /** 日の詳細の日付（YYYY-MM-DD） */
  date: string;
  /** 日本時間の今日（YYYY-MM-DD） */
  today: string;
  /** ログインしている会員か */
  isMember: boolean;
  /** 1 ページ目の読み取りの結果 */
  result: Loaded<Page<PostSummary>>;
  /** 配置のためのクラス（日の詳細の格子の列） */
  className?: string | undefined;
}

/** 投稿の作成の画面の path（対象日の初期値を付ける） */
function newPostPath(date: string): string {
  return `/posts/new?date=${encodeURIComponent(date)}`;
}

export function DayPosts({ date, today, isMember, result, className }: DayPostsProps) {
  const t = useT();
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const canPost = isMember && isAllowedTargetDate(date, today);
  return (
    <section className={className === undefined ? 'l-stack' : `l-stack ${className}`} aria-labelledby={headingId}>
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className="visually-hidden">
        {t('screen.day-detail.posts')}
      </h2>
      {canPost && (
        <p>
          <Link className="button" href={newPostPath(date)}>
            {t('screen.day-detail.new-post')}
          </Link>
        </p>
      )}
      {!result.ok ? (
        <p className={styles.error} role="alert">
          {t(result.messageKey)}
        </p>
      ) : (
        <DayPostList date={date} initial={result.data} headingRef={headingRef} />
      )}
    </section>
  );
}

interface DayPostListProps {
  date: string;
  initial: Page<PostSummary>;
  headingRef: RefObject<HTMLHeadingElement | null>;
}

/** 一覧とページ送り。2 ページ目からは、その日付の page ページ目をブラウザで読む (6.3) */
function DayPostList({ date, initial, headingRef }: DayPostListProps) {
  const t = useT();
  const load = useCallback((page: number) => loadDayPostsPage(date, page), [date]);
  const list = usePagedList({ initial, load, headingRef });
  if (list.total === 0) return <p className="text-muted">{t('empty.posts')}</p>;
  return (
    <>
      {list.status === 'error' && (
        <p className={styles.error} role="alert">
          {t('post.error.list-fetch')}
        </p>
      )}
      <ul className={styles.list} aria-busy={list.status === 'loading' ? true : undefined}>
        {list.items.map((post) => (
          <li key={post.id}>
            <PostCard post={post} />
          </li>
        ))}
      </ul>
      <Pager page={list.page} total={list.total} pageSize={initial.pageSize} onChange={list.goTo} label={t('pager.posts-label')} />
    </>
  );
}
