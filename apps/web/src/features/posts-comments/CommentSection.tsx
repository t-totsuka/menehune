'use client';
// コメントの節（design.md の「CommentSection」、7.1、7.10、7.11、7.12、13.3）。投稿の詳細の「コメント」の見出しの下に置く。
// - 先頭：会員でコメントできるとき（canComment）は入力欄。上限に達したとき（commentLimitReached）は、入力欄の位置に
//   上限の文言。自分の一時非表示の投稿には、コメントを書けないことを出す。未ログインには何も出さない（ツリーだけ）
// - ツリー：すべてのコメント（CommentTreeView）。なければ、まだないことを出す
// - 位置への移動：URL の #comment-{id} へ移る（CommentFocus）。送れたら、hash を新しいコメントにして、
//   router.refresh() のあとのツリーでその位置へ移る（7.6）
import type { ReactNode } from 'react';
import { useT } from '../../platform/i18n-client';
import { moveToComment, useCommentTarget } from './CommentFocus';
import { CommentForm } from './CommentForm';
import styles from './CommentSection.module.css';
import { CommentTreeView, type CommentNode } from './CommentTreeView';

export interface CommentSectionProps {
  /** 投稿の id */
  postId: string;
  /** サーバが組み立てたコメントの木 */
  comments: readonly CommentNode[];
  /** ログインしている会員か */
  isMember: boolean;
  /** コメントを書けるか（会員で、一時非表示でなく、上限未満） */
  canComment: boolean;
  /** 投稿のコメントが上限（500 件）に達したか (7.11) */
  commentLimitReached: boolean;
  /** 投稿者の、一時非表示の投稿か (13.2, 13.3) */
  hiddenForOthers: boolean;
}

export function CommentSection({ postId, comments, isMember, canComment, commentLimitReached, hiddenForOthers }: CommentSectionProps) {
  const t = useT();
  const targetedId = useCommentTarget(comments);

  let entry: ReactNode = null;
  if (isMember) {
    if (canComment) {
      entry = <CommentForm postId={postId} parentId={null} label={t('screen.post-detail.comment-label')} onPosted={moveToComment} />;
    } else if (hiddenForOthers) {
      entry = <Notice>{t('comment.unavailable-hidden')}</Notice>;
    } else if (commentLimitReached) {
      entry = <Notice>{t('comment.error.limit-reached')}</Notice>;
    }
  }

  return (
    <div className="l-stack">
      {entry}
      {comments.length === 0 ? (
        <p className={styles.empty}>{t('empty.comments')}</p>
      ) : (
        <CommentTreeView postId={postId} nodes={comments} canReply={canComment} targetedId={targetedId} onPosted={moveToComment} />
      )}
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className={styles.notice} role="note">
      <p>{children}</p>
    </div>
  );
}
