'use client';
// 投稿の一覧の 1 件（design.md の「PostCard」、6.7）。トップ（RecentPosts）と日の詳細（DayPosts）で使う。
// 投稿者の表示名、対象日（その言語の日付の書き方）、本文の冒頭、公開範囲の文字、詳細の画面への導線を出す。
// 導線の見える文字は対象日で、読み上げ用の名前は「{name} さんの投稿（{date}）」にする。同じ日の投稿が並ぶ
// 日の詳細でも、導線どうしを名前で区別できる（見える文字は名前に含まれる）。本文の冒頭は React の文字として描く。
// 位置のある投稿は、本文の冒頭の後に地名を 1 行で出す（080 の PlaceLine。位置がなければ行を出さない。080 の 9.1、9.2）
import { useId } from 'react';
import { useFormatDate, useT } from '../../platform/i18n-client';
import { PlaceLine } from '../post-location-weather';
import type { PostSummary } from './client-api';
import styles from './PostCard.module.css';

export interface PostCardProps {
  post: PostSummary;
}

/** 投稿の詳細の画面の path */
export function postDetailPath(id: string): string {
  return `/posts/${encodeURIComponent(id)}`;
}

export function PostCard({ post }: PostCardProps) {
  const t = useT();
  const formatDate = useFormatDate();
  const linkId = useId();
  const date = formatDate(post.targetDate, 'date-long');
  const title = t('screen.post-detail.page-title', { name: post.authorName, date });
  return (
    <article className={styles.card} aria-labelledby={linkId}>
      <p className={styles.date}>
        <span className={styles.label}>{t('post-card.target-date')}</span>
        <a id={linkId} className={styles.link} href={postDetailPath(post.id)} aria-label={title}>
          <time dateTime={post.targetDate}>{date}</time>
        </a>
      </p>
      <p className={styles.meta}>{t('post-card.author', { name: post.authorName })}</p>
      <p className={styles.excerpt}>{post.excerpt}</p>
      <PlaceLine place={post.place} />
      <p className={styles.meta}>
        {post.guestVisible ? t('post-card.visibility.guests') : t('post-card.visibility.members')}
      </p>
    </article>
  );
}
