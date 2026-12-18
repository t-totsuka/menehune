// 退会の手順（design.md「postsWithdrawalStep」）。060 の退会（MemberStore.withdraw）が、1 つのトランザクションの中で、
// users の行を消す前に呼ぶ（12.1〜12.3、12.5、12.6）
//   1. 会員の削除済みでない投稿とコメントに、削除の日時（DB の now()）と理由 withdrawal を付ける。本文は保存の期間まで残す（12.1、12.4）
//   2. 会員のコメントについてのお知らせを消す（12.3）
//   3. 会員あてのお知らせは、users の行の削除の CASCADE で消える（12.3）
// そのあと users の行が消え、author_id は ON DELETE SET NULL で null になる（12.5）。投げたら、060 が退会の全体を戻す（12.6）。
// ログは 060 の withdraw が会員の ID だけで出すので、ここでは出さない（WithdrawalStep はロガーを受け取らない）
import { and, comments, eq, inArray, isNull, notices, posts, sql } from '@menehune/db';
import type { WithdrawalStep } from '../auth/members';

export const postsWithdrawalStep: WithdrawalStep = async (tx, memberId) => {
  const deletedAt = sql`now()`;
  await tx
    .update(posts)
    .set({ deletedAt, deletionReason: 'withdrawal' })
    .where(and(eq(posts.authorId, memberId), isNull(posts.deletedAt)));
  await tx
    .update(comments)
    .set({ deletedAt, deletionReason: 'withdrawal' })
    .where(and(eq(comments.authorId, memberId), isNull(comments.deletedAt)));
  // 自分で削除済みのコメントについてのお知らせも、会員のコメントについてのものなので消す
  await tx.delete(notices).where(inArray(notices.commentId, tx.select({ id: comments.id }).from(comments).where(eq(comments.authorId, memberId))));
};
