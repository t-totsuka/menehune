// 会員ごとの作成の回数の制限（design.md「MemberQuota」。11.1、11.2、11.3、11.5）。
// 作成のトランザクションの中で呼び、受け付けたときだけ、呼んだ側が同じトランザクションで行を作る
import { and, comments, desc, eq, gt, posts, sql, type DbTransaction } from '@menehune/db';
import { COMMENTS_PER_HOUR, POSTS_PER_HOUR } from '@menehune/shared';

export type QuotaKind = 'post' | 'comment';
export type QuotaResult = { ok: true } | { ok: false; retryAfterSeconds: number };

const WINDOW_MS = 60 * 60 * 1000;

const LIMITS: Record<QuotaKind, number> = { post: POSTS_PER_HOUR, comment: COMMENTS_PER_HOUR };

// advisory lock の鍵の決め方：
// 2 つの int4 の形（pg_advisory_xact_lock(int4, int4)）を使い、1 つ目を種類ごとの定数、
// 2 つ目を会員の id の hashtext にする。
// - 2 つの int4 の鍵は、bigint 1 つの鍵（migrator.ts の実行の直列化）とは別の空間なので、ぶつからない
// - 1 つ目の定数を種類で分けるので、同じ会員の投稿とコメントは、互いに待たない
// - hashtext がちがう会員で同じ値になっても、余分に待つだけで、数え方はまちがえない
// ほかの所で 2 つの int4 の形の advisory lock を足すときは、ここの定数と同じ値を 1 つ目に使わない
const LOCK_CLASS: Record<QuotaKind, number> = { post: 70_001, comment: 70_002 };

/** トランザクションの中で呼ぶ。会員と種類ごとの advisory lock を取り、直近 1 時間の行（削除済みを含む）を数える */
export async function checkQuota(tx: DbTransaction, memberId: string, kind: QuotaKind, now: Date): Promise<QuotaResult> {
  // ロックはトランザクションの終わりまで持つ。同じ会員の同じ種類の作成は、数えてから行を作るまでを 1 つずつ行う
  await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_CLASS[kind]}::int4, hashtext(${memberId}))`);

  const limit = LIMITS[kind];
  const table = kind === 'post' ? posts : comments;
  const windowStart = new Date(now.getTime() - WINDOW_MS);
  // 窓は (now - 1 時間, now]。作成の時刻だけで数えるので、編集と削除（deleted_at）は数に関係しない
  const rows = await tx
    .select({ createdAt: table.createdAt })
    .from(table)
    .where(and(eq(table.authorId, memberId), gt(table.createdAt, windowStart), sql`${table.createdAt} <= ${now.toISOString()}`))
    .orderBy(desc(table.createdAt))
    .limit(limit);
  if (rows.length < limit) return { ok: true };

  // 新しい方から数えて limit 件目の行が窓から出れば、また作れる。ふつうは、窓の中でいちばん古い行
  const blocking = rows[limit - 1];
  if (!blocking) return { ok: true };
  const waitMs = blocking.createdAt.getTime() + WINDOW_MS - now.getTime();
  return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)) };
}
