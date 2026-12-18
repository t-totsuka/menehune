// 一時非表示の印を書く入口（design.md「ModerationFlags」）。090（moderation-reports）が、自分のトランザクションの中で呼ぶ。
// 本 spec の中では、だれも呼ばない。印の意味（だれに何を見せるか）は visibility.ts と comment-tree.ts が決める（13.1〜13.5）
//   - hidden = true なら hidden_at = now。すでに印があっても now で書き直す（最後に付けた日時になる）
//   - hidden = false なら hidden_at = null。外すと、もとの公開範囲のとおりに見える（13.5）
//   - 印は削除と独立に付け外しする。削除済みの行にも書け、ok を返す（削除の状態は変えない）
//   - 行がないか、id が uuid でなければ not-found
import { comments, eq, posts, type DbTransaction } from '@menehune/db';
import { isUuid } from './ids';

export interface ModerationFlags {
  setPostHidden(tx: DbTransaction, postId: string, hidden: boolean, now: Date): Promise<'ok' | 'not-found'>;
  setCommentHidden(tx: DbTransaction, commentId: string, hidden: boolean, now: Date): Promise<'ok' | 'not-found'>;
}

export const moderationFlags: ModerationFlags = {
  async setPostHidden(tx, postId, hidden, now) {
    if (!isUuid(postId)) return 'not-found';
    const rows = await tx
      .update(posts)
      .set({ hiddenAt: hidden ? now : null })
      .where(eq(posts.id, postId))
      .returning({ id: posts.id });
    return rows.length > 0 ? 'ok' : 'not-found';
  },

  async setCommentHidden(tx, commentId, hidden, now) {
    if (!isUuid(commentId)) return 'not-found';
    const rows = await tx
      .update(comments)
      .set({ hiddenAt: hidden ? now : null })
      .where(eq(comments.id, commentId))
      .returning({ id: comments.id });
    return rows.length > 0 ? 'ok' : 'not-found';
  },
};
