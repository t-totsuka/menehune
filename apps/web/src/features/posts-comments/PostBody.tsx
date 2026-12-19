'use client';
// 本文の表示（design.md の「linkifyText と PostBody」、5.3、5.4、7.9）。投稿の詳細とコメントの本文に使う。
// 改行は white-space: pre-wrap で保ち、本文は React の文字として描く（dangerouslySetInnerHTML は使わない。
// <script> などの記号は文字のまま出る、5.4）。http と https の URL だけを外部のサイトへのリンクにし、
// 見える印（読み上げでは読ませない記号）と、読み上げ用の「（外部のサイト）」を添える（5.3）。
// リンクは同じタブで開く（target は付けない）。新しいタブで開くかは、利用者が選べるようにする
import { useT } from '../../platform/i18n-client';
import { linkifyText } from './linkify';
import styles from './PostBody.module.css';

/** 本文の中の外部のサイトへのリンクの rel。検索エンジンに評価を渡さず、利用者の投稿の印を付け、参照元を送らない */
export const EXTERNAL_LINK_REL = 'nofollow ugc noopener noreferrer';

export interface PostBodyProps {
  body: string;
}

export function PostBody({ body }: PostBodyProps) {
  const t = useT();
  return (
    <p className={styles.body}>
      {linkifyText(body).map((segment, index) =>
        segment.kind === 'text' ? (
          segment.text
        ) : (
          // 並びは本文から決まり、描くたびに変わらないので、順番を key にしてよい
          <a key={index} href={segment.url} rel={EXTERNAL_LINK_REL} className={styles.link}>
            {segment.url}
            <span className={styles.marker} aria-hidden="true">
              ↗
            </span>
            <span className="visually-hidden">{t('post.external-link')}</span>
          </a>
        ),
      )}
    </p>
  );
}
