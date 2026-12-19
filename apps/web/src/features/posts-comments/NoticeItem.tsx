'use client';
// お知らせの 1 件（design.md の「NoticeItem」、10.8–10.10）。未読か既読かの文字、コメントの日時（日本時間）、
// コメントした人、自分のコメントの冒頭（返信のとき）、コメントの冒頭、どの投稿か（投稿者と対象日）、「返信を見る」を出す。
// 未読と既読は文字で示し、枠の太さと太字は補いにする（色だけに頼らない）。
// 「返信を見る」は投稿の詳細のコメントの位置（/posts/{postId}#comment-{commentId}）への導線。押したら既読の呼び出しを
// 最長 2 秒待ってから（失敗しても、返らなくても）移る (10.9, 10.10)。修飾キー付きのクリック（新しいタブ）は
// ブラウザに任せ、既読の呼び出しだけを送る。形はモックアップの mk-notice に合わせる
import { useRouter } from 'next/navigation';
import { useRef, type MouseEvent } from 'react';
import { useFormatDate, useT } from '../../platform/i18n-client';
import { markNoticeRead, type NoticeView } from './client-api';
import { commentAnchorId } from './CommentFocus';
import styles from './NoticeSection.module.css';
import { postDetailPath } from './PostCard';

/** 既読の呼び出しを待つ最長の時間（ミリ秒） */
export const MARK_READ_WAIT_MS = 2000;

/** お知らせのコメントの位置（投稿の詳細の #comment-{id}） */
export function noticeDestination(notice: Pick<NoticeView, 'postId' | 'commentId'>): string {
  return `${postDetailPath(notice.postId)}#${commentAnchorId(notice.commentId)}`;
}

/** 既読の呼び出しを送り、返るか、失敗するか、最長の時間が過ぎるまで待つ。投げない */
async function markReadWithin(id: string, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  const call = markNoticeRead(id).then(
    () => undefined,
    () => undefined,
  );
  try {
    await Promise.race([call, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function NoticeItem({ notice }: { notice: NoticeView }) {
  const t = useT();
  const formatDate = useFormatDate();
  const router = useRouter();
  const opening = useRef(false);
  const at = formatDate(notice.createdAt, 'datetime');
  const date = formatDate(notice.postTargetDate, 'date-long');
  const href = noticeDestination(notice);
  const reply = notice.kind === 'reply';

  const onOpen = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      // 新しいタブなどで開く：移動はブラウザに任せ、既読だけを送る
      void markReadWithin(notice.id, MARK_READ_WAIT_MS);
      return;
    }
    event.preventDefault();
    if (opening.current) return;
    opening.current = true;
    void markReadWithin(notice.id, MARK_READ_WAIT_MS).then(() => {
      router.push(href);
    });
  };

  return (
    <li className={styles.item} data-read={String(notice.read)}>
      <p className={styles.head}>
        <span className={styles.state}>{t(notice.read ? 'notice.read' : 'notice.unread')}</span>
        <time className={styles.at} dateTime={notice.createdAt}>
          {at}
        </time>
      </p>
      <p className={styles.summary}>{t(reply ? 'notice.summary' : 'notice.summary-comment', { name: notice.actorName })}</p>
      {notice.myCommentExcerpt !== null && (
        <p className={styles.quote}>
          <span className={styles.label}>{t('notice.my-comment')}</span>
          <q>{notice.myCommentExcerpt}</q>
        </p>
      )}
      <p className={styles.quote}>
        <span className={styles.label}>{t(reply ? 'notice.reply' : 'notice.comment')}</span>
        <q>{notice.commentExcerpt}</q>
      </p>
      <p className={styles.quote}>
        <span className={styles.label}>{t('notice.post')}</span>
        {t('notice.post-title', { name: notice.postAuthorName, date })}
      </p>
      <p>
        <a href={href} aria-label={t('notice.open-label', { name: notice.actorName, datetime: at })} onClick={onOpen}>
          {t('notice.open')}
        </a>
      </p>
    </li>
  );
}
