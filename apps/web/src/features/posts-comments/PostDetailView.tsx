'use client';
// 投稿の詳細の本体（design.md の「PostDetailView」、3.4、4.3、4.4、5.1、5.2、5.5、5.6、5.8、13.1、13.2）。
// サーバの描画で読んだ結果（loadPostDetail）を、状態ごとに描く。
// - visible：投稿者、対象日（日の詳細への導線）、投稿の日時と編集した日時（日本時間、言語の書式）、公開範囲の文字、
//   本文（PostBody）。投稿者には編集と削除（PostOwnerActions）を、自分の一時非表示の投稿にはほかの人には
//   表示されていないことを出す。投稿の後にコメントの節を置く（中身は comments で受け取る）
// - members-only：本文と投稿者の代わりに、理由とログインへの導線（戻り先はこの詳細）
// - hidden、deleted：その旨と、トップへの導線
// - visible のときだけ、2 つの列の下（全幅）に afterColumns を描く。080 の「場所と空のようす」をページが渡す
//   （080 の 5.1。見られない状態では描かない、5.8）
// 構造はモック集の screens/post-detail.html に合わせる。960px 以上は投稿 2：コメント 1 の 2 列にする
import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import type { Loaded } from '../../components/pager/types';
import { useFormatDate, useT } from '../../platform/i18n-client';
import { LoginRequiredNotice } from '../auth-users';
import type { PostDetail } from './client-api';
import { PostBody } from './PostBody';
import { postDetailPath } from './PostCard';
import styles from './PostDetailView.module.css';
import { PostOwnerActions } from './PostOwnerActions';

type VisibleDetail = Extract<PostDetail, { status: 'visible' }>;

export interface PostDetailViewProps {
  /** URL の投稿の id（ログインのあとの戻り先に使う） */
  postId: string;
  /** 投稿の詳細の読み取りの結果 */
  result: Loaded<PostDetail>;
  /** コメントの節の中身（見られる投稿のときだけ、「コメント」の見出しの下に描く） */
  comments?: ReactNode;
  /** 投稿とコメントの 2 つの列の下に全幅で描く中身（見られる投稿のときだけ。080 の「場所と空のようす」） */
  afterColumns?: ReactNode;
}

export function PostDetailView({ postId, result, comments, afterColumns }: PostDetailViewProps) {
  const t = useT();
  if (!result.ok) {
    return (
      <>
        <h1>{t('screen.post-detail.title')}</h1>
        <p className={styles.error} role="alert">
          {t(result.messageKey)}
        </p>
      </>
    );
  }
  const detail = result.data;
  switch (detail.status) {
    case 'visible':
      return <VisiblePost detail={detail} comments={comments} afterColumns={afterColumns} />;
    case 'members-only':
      return (
        <LoginRequiredNotice
          titleKey="screen.post-detail.title"
          reasonKey="guest-notice.private-post"
          returnTo={postDetailPath(postId)}
        />
      );
    case 'hidden':
    case 'deleted':
      return (
        <>
          <h1>{t('screen.post-detail.title')}</h1>
          <div className={`l-stack ${styles.notice}`} role="note">
            <p>{t(detail.status === 'hidden' ? 'screen.post-detail.hidden' : 'screen.post-detail.deleted')}</p>
            <p>
              <Link href="/">{t('screen.post-detail.back-to-top')}</Link>
            </p>
          </div>
        </>
      );
  }
}

/** 日の詳細の画面の path */
function dayDetailPath(date: string): string {
  return `/calendar/${encodeURIComponent(date)}`;
}

function VisiblePost({ detail, comments, afterColumns }: { detail: VisibleDetail; comments: ReactNode; afterColumns: ReactNode }) {
  const t = useT();
  const formatDate = useFormatDate();
  const postHeadingId = useId();
  const commentsHeadingId = useId();
  const { post } = detail;
  return (
    <>
      <h1>{t('screen.post-detail.title')}</h1>
      <div className={styles.columns}>
        <article className={`l-stack ${styles.post}`} aria-labelledby={postHeadingId}>
          <h2 id={postHeadingId}>{t('screen.post-detail.post')}</h2>
          <dl className={styles.meta}>
            <div>
              <dt>{t('screen.post-detail.author')}</dt>
              <dd>{post.authorName}</dd>
            </div>
            <div>
              <dt>{t('screen.post-detail.target-date')}</dt>
              <dd>
                <Link href={dayDetailPath(post.targetDate)}>
                  <time dateTime={post.targetDate}>{formatDate(post.targetDate, 'date-long')}</time>
                </Link>
              </dd>
            </div>
            <div>
              <dt>{t('screen.post-detail.posted-at')}</dt>
              <dd>
                <time dateTime={post.createdAt}>{formatDate(post.createdAt, 'datetime')}</time>
              </dd>
            </div>
            {post.editedAt !== null && (
              <div>
                <dt>{t('screen.post-detail.edited-at')}</dt>
                <dd>
                  <time dateTime={post.editedAt}>{formatDate(post.editedAt, 'datetime')}</time>
                </dd>
              </div>
            )}
          </dl>
          <p className={styles.visibility}>
            {post.guestVisible ? t('post-card.visibility.guests') : t('post-card.visibility.members')}
          </p>
          {detail.hiddenForOthers && (
            <div className={`l-stack ${styles.notice}`} role="note">
              <p>{t('screen.post-detail.own-hidden')}</p>
            </div>
          )}
          <div className={styles.body}>
            <PostBody body={post.body} />
          </div>
          {detail.isAuthor && <PostOwnerActions postId={post.id} />}
        </article>
        <section className={`l-stack ${styles.comments}`} aria-labelledby={commentsHeadingId}>
          <h2 id={commentsHeadingId}>{t('screen.post-detail.comments')}</h2>
          {comments}
        </section>
      </div>
      {afterColumns}
    </>
  );
}
