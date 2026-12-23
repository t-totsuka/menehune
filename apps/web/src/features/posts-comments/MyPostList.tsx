'use client';
// 自分の投稿の一覧（design.md の「MyPostList」、9.2–9.11）。サーバの描画で読んだ 1 ページ目（loadMyPosts）を受け取り、
// 見出し「投稿の一覧」、新しく投稿する導線、アイコンの見方の凡例（閉じた details）、一覧、ページ送りを出す。
// 1 件ごとに、対象日（詳細への導線）、本文の冒頭、公開範囲のアイコン、状態、コメントの件数、編集の導線を出す。
// 状態は、公開中と会員だけを記号（説明と読み上げ用の文字を付ける）、一時非表示と削除済みを見える文字で示す (9.7)。
// 位置のある投稿は、本文の冒頭の後に地点ではなく地名を 1 行で出す（080 の PlaceLine。080 の 9.1–9.3）。
// 削除済みの投稿には、件数と編集の導線を出さない (9.9)。空のときはまだ投稿していないことを出し (9.10)、
// 取得の失敗はこの節の中だけに出す (9.11)。形はモックアップ（mockups/screens/my-posts.html）に合わせる
import Link from 'next/link';
import { useId, useRef, type RefObject } from 'react';
import { Pager } from '../../components/pager/Pager';
import type { Loaded, Page } from '../../components/pager/types';
import { usePagedList } from '../../components/pager/use-paged-list';
import { useFormatDate, useT } from '../../platform/i18n-client';
import { PlaceLine } from '../post-location-weather';
import { loadMyPostsPage, type MyPostSummary } from './client-api';
import styles from './MyPostList.module.css';
import { postDetailPath } from './PostCard';
import { postEditPath } from './PostOwnerActions';
import { VisibilityIcon } from './VisibilityIcon';

export interface MyPostListProps {
  /** 1 ページ目の読み取りの結果 */
  result: Loaded<Page<MyPostSummary>>;
  /** 配置のためのクラス（画面の 2 列の格子） */
  className?: string | undefined;
}

const NEW_POST_PATH = '/posts/new';

/** 記号で示す状態と、その記号（モックアップの mk-status-badge と同じ） */
const STATUS_SYMBOLS = { public: '●', 'members-only': '◆' } as const;
/** 文字で示す状態の、文字の前の飾りの記号 */
const TEXT_STATUS_SYMBOLS = { hidden: '▲', deleted: '×' } as const;

export function MyPostList({ result, className }: MyPostListProps) {
  const t = useT();
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  return (
    <section className={className === undefined ? 'l-stack' : `l-stack ${className}`} aria-labelledby={headingId}>
      <h2 id={headingId} ref={headingRef} tabIndex={-1}>
        {t('screen.my-posts.posts-heading')}
      </h2>
      {!result.ok ? (
        <p className={styles.error} role="alert">
          {t(result.messageKey)}
        </p>
      ) : (
        <>
          <p>
            <Link className="button" href={NEW_POST_PATH}>
              {t('screen.my-posts.new-post')}
            </Link>
          </p>
          <PagedList initial={result.data} headingRef={headingRef} />
        </>
      )}
    </section>
  );
}

interface PagedListProps {
  initial: Page<MyPostSummary>;
  headingRef: RefObject<HTMLHeadingElement | null>;
}

/** 凡例、一覧、ページ送り。2 ページ目からはブラウザで読む (9.3, 9.4) */
function PagedList({ initial, headingRef }: PagedListProps) {
  const t = useT();
  const list = usePagedList({ initial, load: loadMyPostsPage, headingRef });
  if (list.total === 0) return <p className="text-muted">{t('screen.my-posts.empty')}</p>;
  return (
    <>
      <Legend />
      {list.status === 'error' && (
        <p className={styles.error} role="alert">
          {t('post.error.list-fetch')}
        </p>
      )}
      <ul className={styles.list} aria-label={t('screen.my-posts.list-label')} aria-busy={list.status === 'loading' ? true : undefined}>
        {list.items.map((post) => (
          <li key={post.id}>
            <MyPostItem post={post} />
          </li>
        ))}
      </ul>
      <Pager page={list.page} total={list.total} pageSize={initial.pageSize} onChange={list.goTo} label={t('pager.posts-label')} />
    </>
  );
}

/** アイコンと記号の見方。マウスを載せたときの説明が出ない、キーボードとタッチの利用者のための説明 (9.6) */
function Legend() {
  const t = useT();
  return (
    <details>
      <summary>{t('screen.my-posts.icon-legend')}</summary>
      <ul className={styles.legendList}>
        <li>
          <VisibilityIcon guestVisible decorative />
          <span>{t('post-card.visibility.guests')}</span>
        </li>
        <li>
          <VisibilityIcon guestVisible={false} decorative />
          <span>{t('post-card.visibility.members')}</span>
        </li>
        <li>
          <span className={styles.legendSymbol} data-status="public" aria-hidden="true">
            {STATUS_SYMBOLS.public}
          </span>
          <span>{t('post.status.public')}</span>
        </li>
        <li>
          <span className={styles.legendSymbol} data-status="members-only" aria-hidden="true">
            {STATUS_SYMBOLS['members-only']}
          </span>
          <span>{t('post.status.members-only')}</span>
        </li>
      </ul>
      <p className={styles.legendNote}>{t('screen.my-posts.icon-legend-note')}</p>
    </details>
  );
}

/** 状態。公開中と会員だけは記号だけを見せ、一時非表示と削除済みは文字で見せる (9.5, 9.7) */
function StatusBadge({ status }: { status: MyPostSummary['status'] }) {
  const t = useT();
  const text = t(`post.status.${status}`);
  if (status === 'public' || status === 'members-only') {
    const label = t('post-card.status-label', { status: text });
    return (
      <span className={styles.status} data-status={status} data-icon="" title={label}>
        <span aria-hidden="true">{STATUS_SYMBOLS[status]}</span>
        <span className="visually-hidden">{label}</span>
      </span>
    );
  }
  return (
    <span className={styles.status} data-status={status}>
      <span aria-hidden="true">{TEXT_STATUS_SYMBOLS[status]}</span>
      <span>{text}</span>
    </span>
  );
}

function MyPostItem({ post }: { post: MyPostSummary }) {
  const t = useT();
  const formatDate = useFormatDate();
  const linkId = useId();
  const date = formatDate(post.targetDate, 'date-long');
  const deleted = post.status === 'deleted';
  return (
    <article className={styles.item} aria-labelledby={linkId} data-status={post.status}>
      <div className={styles.card}>
        <p className={styles.date}>
          <span className={styles.label}>{t('post-card.target-date')}</span>
          <a id={linkId} className={styles.link} href={postDetailPath(post.id)}>
            <time dateTime={post.targetDate}>{date}</time>
          </a>
        </p>
        {post.excerpt !== null && <p className={styles.excerpt}>{post.excerpt}</p>}
        <PlaceLine place={post.place} />
        <p className={styles.meta}>
          <VisibilityIcon guestVisible={post.guestVisible} />
          <StatusBadge status={post.status} />
          {!deleted && post.commentCount !== null && (
            <span className={styles.comments}>
              {t(post.commentCount === 1 ? 'post-card.comment-count-one' : 'post-card.comment-count', { count: post.commentCount })}
            </span>
          )}
        </p>
      </div>
      {!deleted && (
        <p className={styles.actions}>
          <Link href={postEditPath(post.id)} aria-label={t('screen.my-posts.edit-label', { date })}>
            {t('button.edit')}
          </Link>
        </p>
      )}
    </article>
  );
}
