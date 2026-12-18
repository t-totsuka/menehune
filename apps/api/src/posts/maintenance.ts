// 定期的な処理（design.md「MaintenanceJob」）：保持の期間を過ぎたものを消す（3.7、10.14、12.4）。
// server.ts が startMaintenance(db, logger) を呼び、終わるときの処理（SIGTERM）から stop() を呼ぶ。
// 起動の 1 分後に 1 回目が動き、その後 1 時間ごとに動く。1 回の実行で、1 つのトランザクションの中で次を行う
//   1. notices のうち、作ってから 90 日を過ぎた行を消す（10.14）
//   2. posts のうち、削除から 180 日を過ぎた行の本文を null にする（3.7、12.4）
//   3. comments のうち、削除から 180 日を過ぎた行と、削除から 180 日を過ぎた投稿の下の行の本文を null にする。
//      投稿の下のコメントは、コメント自身が削除済みでなくても null にする（comments には本文の検査の制約がない）
// どれも条件つきの DELETE と UPDATE なので、何度動いても同じ結果になる。
// ログには件数だけを出し、本文は出さない。失敗は logger.error に出し、投げずに次の回にやり直す（runOnce も投げない）。
// 前の回が終わっていなければ重ねて動かさない（runOnce は動いている回を待つ）。
// API は 1 台だけで動かす前提。2 台以上にするときは advisory lock を足す（design.md「Performance & Scalability」）
import { and, comments, inArray, isNotNull, lt, notices, or, posts, type Db } from '@menehune/db';
import { DELETED_CONTENT_RETENTION_DAYS, NOTICE_RETENTION_DAYS } from '@menehune/shared';
import type { Logger } from '../http/logger';

const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_DELAY_MS = 60 * 1000;
const INTERVAL_MS = 60 * 60 * 1000;

export interface MaintenanceJob {
  stop(): void;
  runOnce(): Promise<void>;
}

/** 1 回の実行で消した件数 */
interface MaintenanceCounts {
  notices: number;
  posts: number;
  comments: number;
}

async function purge(db: Db, now: Date): Promise<MaintenanceCounts> {
  const noticeCutoff = new Date(now.getTime() - NOTICE_RETENTION_DAYS * DAY_MS);
  const contentCutoff = new Date(now.getTime() - DELETED_CONTENT_RETENTION_DAYS * DAY_MS);
  return db.transaction(async (tx) => {
    const deletedNotices = await tx.delete(notices).where(lt(notices.createdAt, noticeCutoff)).returning({ id: notices.id });
    const expiredPosts = tx.select({ id: posts.id }).from(posts).where(lt(posts.deletedAt, contentCutoff));
    const clearedPosts = await tx
      .update(posts)
      .set({ body: null })
      .where(and(isNotNull(posts.body), lt(posts.deletedAt, contentCutoff)))
      .returning({ id: posts.id });
    const clearedComments = await tx
      .update(comments)
      .set({ body: null })
      .where(and(isNotNull(comments.body), or(lt(comments.deletedAt, contentCutoff), inArray(comments.postId, expiredPosts))))
      .returning({ id: comments.id });
    return { notices: deletedNotices.length, posts: clearedPosts.length, comments: clearedComments.length };
  });
}

export function startMaintenance(db: Db, logger: Logger, options: { now?: () => Date } = {}): MaintenanceJob {
  const now = options.now ?? (() => new Date());
  let running: Promise<void> | null = null;
  let interval: ReturnType<typeof setInterval> | null = null;

  const runOnce = (): Promise<void> => {
    if (running) return running;
    running = (async () => {
      try {
        const counts = await purge(db, now());
        logger.info('maintenance done', { ...counts });
      } catch (err) {
        logger.error('maintenance failed', { err });
      } finally {
        running = null;
      }
    })();
    return running;
  };

  // 処理の終わりを待たせないよう unref する（テストと、SIGTERM のあとの終了のため）
  const first = setTimeout(() => {
    void runOnce();
    interval = setInterval(() => void runOnce(), INTERVAL_MS);
    interval.unref?.();
  }, FIRST_DELAY_MS);
  first.unref?.();

  return {
    stop() {
      clearTimeout(first);
      if (interval) clearInterval(interval);
      interval = null;
    },
    runOnce,
  };
}
