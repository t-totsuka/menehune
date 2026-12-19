'use client';
// コメントの木を描く（design.md の「CommentTreeView」、7.7、7.8、7.9、8.1、8.3、8.5、8.6、8.7、12.2、13.4）。
// 木の形と並び、見せない節の扱い、返信先（replyTo）は、サーバの CommentTree が決めたものをそのまま描く。
// - shown：表示名、日時（日本時間、言語の書式）、本文（投稿と同じ PostBody）、返信の導線（返信できるときだけ）、
//   自分のものなら削除（ConfirmDialog で確かめる）
// - removed：「削除されたコメント」だけ。返信と削除の導線は出さない。返信の木の形は保つ
// - 返信の一覧は、COMMENT_INDENT_MAX_DEPTH（6）段目までは字下げし、7 段目から先は字下げしない。
//   字下げしない節と、削除されたコメントへの返信には、サーバが replyTo を付けている（7.8、8.7）
// - 返信の入力欄は、返信先のコメントの下（返信の一覧の前）に開く。一度に開くのは 1 つだけ。キャンセルで閉じたら返信の導線にフォーカスを戻す
// - 各コメントは #comment-{id} の id を持ち、フォーカスを受けられる。targetedId のコメントに data-targeted を付ける
// 構造はモック集の mk-comment-tree（ol と li の入れ子）に合わせる
import type { MessageKey } from '@menehune/i18n';
import { COMMENT_INDENT_MAX_DEPTH } from '@menehune/shared';
import { useRouter } from 'next/navigation';
import { useRef, useState, type RefObject } from 'react';
import { useFormatDate, useT } from '../../platform/i18n-client';
import { deleteComment, type PostDetail } from './client-api';
import { commentAnchorId } from './CommentFocus';
import { CommentForm } from './CommentForm';
import styles from './CommentTreeView.module.css';
import { ConfirmDialog } from './ConfirmDialog';
import { PostBody } from './PostBody';

/** サーバが組み立てたコメントの木の節（見せる節と「削除された」節） */
export type CommentNode = Extract<PostDetail, { status: 'visible' }>['comments'][number];
type ShownNode = Extract<CommentNode, { state: 'shown' }>;

export interface CommentTreeViewProps {
  /** 投稿の id（返信を送る先） */
  postId: string;
  /** 一番上のコメント（それぞれが返信の木を持つ） */
  nodes: readonly CommentNode[];
  /** 返信の導線を出すか（会員で、コメントできるときだけ。7.12） */
  canReply: boolean;
  /** 目立たせるコメントの id（URL の #comment-{id}） */
  targetedId: string | null;
  /** 返信を送れたときに、新しいコメントの id で呼ぶ */
  onPosted: (commentId: string) => void;
}

interface TreeContext {
  postId: string;
  canReply: boolean;
  targetedId: string | null;
  openReplyId: string | null;
  setOpenReplyId: (id: string | null) => void;
  onPosted: (commentId: string) => void;
}

export function CommentTreeView({ postId, nodes, canReply, targetedId, onPosted }: CommentTreeViewProps) {
  const t = useT();
  const [openReplyId, setOpenReplyId] = useState<string | null>(null);
  const context: TreeContext = {
    postId,
    canReply,
    targetedId,
    openReplyId,
    setOpenReplyId,
    onPosted: (commentId) => {
      setOpenReplyId(null);
      onPosted(commentId);
    },
  };
  return (
    <ol className={styles.tree} aria-label={t('comment.tree-label')}>
      {nodes.map((node) => (
        <CommentItem key={node.id} node={node} context={context} />
      ))}
    </ol>
  );
}

function CommentItem({ node, context }: { node: CommentNode; context: TreeContext }) {
  const t = useT();
  const childDepth = node.depth + 1;
  const replyOpen = node.state === 'shown' && context.canReply && context.openReplyId === node.id;
  // キャンセルで返信の入力欄を閉じたら、フォーカスを返信の導線に戻す（入力欄が消えて body に落ちないように）
  const replyButtonRef = useRef<HTMLButtonElement>(null);
  return (
    <li className={styles.item} data-comment-id={node.id} data-depth={node.depth}>
      <div
        id={commentAnchorId(node.id)}
        tabIndex={-1}
        className={styles.box}
        data-removed={node.state === 'removed' ? '' : undefined}
        data-targeted={context.targetedId === node.id ? '' : undefined}
      >
        {node.replyTo !== null && (
          <p className={styles.replyTo}>
            <span className={styles.replyMark} aria-hidden="true">
              ↳
            </span>
            <span>
              {node.replyTo.kind === 'member' ? t('comment.reply-to', { name: node.replyTo.displayName }) : t('comment.reply-to-deleted')}
            </span>
          </p>
        )}
        {node.state === 'shown' ? <ShownComment node={node} context={context} replyButtonRef={replyButtonRef} /> : <p className={styles.removed}>{t('comment.removed')}</p>}
      </div>
      {replyOpen && (
        <div className={styles.replyForm}>
          <CommentForm
            postId={context.postId}
            parentId={node.id}
            label={t('comment.reply-label', { name: node.authorName })}
            onPosted={context.onPosted}
            onCancel={() => {
              context.setOpenReplyId(null);
              replyButtonRef.current?.focus();
            }}
            autoFocus
          />
        </div>
      )}
      {node.children.length > 0 && (
        <ol className={styles.replies} data-indent={childDepth <= COMMENT_INDENT_MAX_DEPTH ? 'step' : 'flat'}>
          {node.children.map((child) => (
            <CommentItem key={child.id} node={child} context={context} />
          ))}
        </ol>
      )}
    </li>
  );
}

function ShownComment({
  node,
  context,
  replyButtonRef,
}: {
  node: ShownNode;
  context: TreeContext;
  replyButtonRef: RefObject<HTMLButtonElement | null>;
}) {
  const t = useT();
  const formatDate = useFormatDate();
  const router = useRouter();
  const [failure, setFailure] = useState<MessageKey | null>(null);
  const replyOpen = context.openReplyId === node.id;

  async function remove(): Promise<void> {
    const result = await deleteComment(node.id);
    if (result.ok) {
      setFailure(null);
      router.refresh();
      return;
    }
    // 削除の結果は欄の誤りにならないが、型の上では来うるので、削除の失敗の文言にする
    setFailure(result.kind === 'message' ? result.messageKey : 'comment.error.delete-failed');
  }

  return (
    <>
      <p className={styles.meta}>
        <span className={styles.author}>{node.authorName}</span>
        <time className={styles.at} dateTime={node.createdAt}>
          {formatDate(node.createdAt, 'datetime')}
        </time>
      </p>
      <PostBody body={node.body} />
      {(context.canReply || node.isOwn) && (
        // ConfirmDialog は <dialog> を描くので、<p> でなく <div> で包む
        <div className={`l-cluster ${styles.actions}`}>
          {context.canReply && (
            <button
              ref={replyButtonRef}
              type="button"
              data-variant="secondary"
              aria-label={t('comment.reply-open', { name: node.authorName })}
              aria-expanded={replyOpen}
              onClick={() => context.setOpenReplyId(replyOpen ? null : node.id)}
            >
              {t('button.reply')}
            </button>
          )}
          {node.isOwn && (
            <ConfirmDialog
              triggerLabel={t('button.delete')}
              title={t('comment.delete.confirm-title')}
              body={t('comment.delete.confirm-body')}
              confirmLabel={t('comment.delete.confirm')}
              onConfirm={remove}
            />
          )}
        </div>
      )}
      {failure !== null && (
        <p className={styles.error} role="alert">
          {t(failure)}
        </p>
      )}
    </>
  );
}
