// お知らせのストア（design.md「NoticeStore」）：お知らせの作成、一覧、未読の件数、既読。
// 作成：1 つのコメントについて、受け取る人を多くても 1 人に決める（10.1〜10.5）
//   - 返信：返信先のコメントが削除済みでなく、筆者が書いた本人でなければ、返信先の筆者に reply を届ける
//   - 直接のコメント：投稿者が書いた本人でなければ、投稿者に comment を届ける
//   - 受け取る人の users.reply_notices が false なら作らない。(recipient_id, comment_id) の一意の制約で重複を作らない
// 一覧と件数から除くもの（10.14、10.15）：作ってから 90 日を過ぎたもの、コメントが見せない状態のもの、
// 投稿が削除済みか一時非表示のもの。見せるかの判定は visibility.ts の条件を使う。お知らせの受け取り手は会員なので、会員だけに公開の投稿は除かない
import {
  and,
  comments,
  count,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  notices,
  posts,
  sql,
  users,
  type Db,
  type DbTransaction,
  type SQL,
} from '@menehune/db';
import { LIST_PAGE_SIZE, NOTICE_RETENTION_DAYS } from '@menehune/shared';
import type { Member } from '../auth/members';
import { excerpt, type Page } from './page';
import { isCommentShown, noticeablePostsCondition, shownCommentsCondition } from './visibility';

export type NoticeKind = 'reply' | 'comment';

export interface NoticeView {
  id: string;
  kind: NoticeKind;
  read: boolean;
  createdAt: string; // コメントの日時（UTC の ISO 8601）
  actorName: string; // コメントした人の表示名
  myCommentExcerpt: string | null; // reply のときの自分のコメントの冒頭。comment と、自分のコメントが見せない状態なら null
  commentExcerpt: string;
  postId: string;
  commentId: string;
  postAuthorName: string;
  postTargetDate: string;
}

export interface NoticeStore {
  /** コメントを作ったトランザクションの中で呼ぶ。投げたら、呼んだ側がコメントごと戻す */
  createFor(tx: DbTransaction, comment: { id: string; postId: string; parentId: string | null; authorId: string }): Promise<void>;
  list(member: Member, page: number, now: Date): Promise<Page<NoticeView> & { unread: number; receiving: boolean }>;
  /** 受け取りがオフなら null（10.7） */
  unreadCount(member: Member, now: Date): Promise<number | null>;
  markRead(member: Member, noticeId: string): Promise<'ok' | 'not-found'>;
  markAllRead(member: Member, now: Date): Promise<void>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** 副問い合わせで読んだ timestamptz（文字列で返る）を Date にする。null は null のまま */
function toDate(value: unknown): Date | null {
  return value === null || value === undefined ? null : new Date(value as string);
}
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 一覧と件数に出すお知らせの条件。notices、comments、posts を結合した問い合わせで使う */
function listedCondition(memberId: string, now: Date): SQL {
  // 作ってから 90 日を過ぎたもの（created_at <= now - 90 日）は出さない（10.14）
  const cutoff = new Date(now.getTime() - NOTICE_RETENTION_DAYS * DAY_MS);
  const condition = and(
    eq(notices.recipientId, memberId),
    gt(notices.createdAt, cutoff),
    // コメントが見せない状態（削除済み、一時非表示）のものを除く（10.15）
    shownCommentsCondition(),
    // 投稿が削除済みか一時非表示のものを除く（10.15）
    noticeablePostsCondition(),
    // 投稿者やコメントした人が null の行（退会）は、退会の手順で削除済みになり、上で除かれる。
    // 表示名を出せないので、念のため除く
    isNotNull(posts.authorId),
    isNotNull(comments.authorId),
  );
  if (!condition) throw new Error('unreachable');
  return condition;
}

export function createNoticeStore(db: Db): NoticeStore {
  /** 一覧に出すお知らせの総数と未読の数 */
  async function counts(memberId: string, now: Date): Promise<{ total: number; unread: number }> {
    const [row] = await db
      .select({
        total: count(),
        unread: sql<number>`count(*) filter (where ${notices.readAt} is null)`.mapWith(Number),
      })
      .from(notices)
      .innerJoin(comments, eq(comments.id, notices.commentId))
      .innerJoin(posts, eq(posts.id, comments.postId))
      .where(listedCondition(memberId, now));
    return { total: row?.total ?? 0, unread: row?.unread ?? 0 };
  }

  return {
    async createFor(tx, comment) {
      // お知らせの日時は、コメントの日時にする（NoticeView.createdAt）
      const [created] = await tx.select({ createdAt: comments.createdAt }).from(comments).where(eq(comments.id, comment.id));
      if (!created) throw new Error('comment not found');

      // 受け取る人を 1 人に決める。返信先や投稿者がいない（退会した）ときは、だれにも作らない
      const kind: NoticeKind = comment.parentId === null ? 'comment' : 'reply';
      const recipients =
        comment.parentId === null
          ? await tx
              .select({ id: users.id, replyNotices: users.replyNotices })
              .from(posts)
              .innerJoin(users, eq(users.id, posts.authorId))
              .where(eq(posts.id, comment.postId))
          : await tx
              .select({ id: users.id, replyNotices: users.replyNotices })
              .from(comments)
              .innerJoin(users, eq(users.id, comments.authorId))
              // 返信先が削除済みなら作らない（10.1）
              .where(and(eq(comments.id, comment.parentId), isNull(comments.deletedAt)));
      const recipient = recipients[0];
      if (!recipient) return;
      // 本人には作らない（10.3）。受け取りがオフなら作らない（10.5）
      if (recipient.id === comment.authorId || !recipient.replyNotices) return;

      // 同じお知らせは一意の制約で 1 つにする（10.4）
      await tx
        .insert(notices)
        .values({ recipientId: recipient.id, commentId: comment.id, kind, createdAt: created.createdAt })
        .onConflictDoNothing({ target: [notices.recipientId, notices.commentId] });
    },

    async list(member, page, now) {
      const current = Number.isInteger(page) && page >= 1 ? page : 1;
      const rows = await db
        .select({
          id: notices.id,
          kind: notices.kind,
          readAt: notices.readAt,
          createdAt: notices.createdAt,
          commentId: comments.id,
          commentBody: comments.body,
          postId: posts.id,
          postTargetDate: posts.targetDate,
          actorName: users.name,
          // 返信先の自分のコメント。見せる状態かは isCommentShown で決める
          parentBody: sql<string | null>`(select p.body from comments p where p.id = ${comments.parentId})`,
          parentDeletedAt: sql<Date | null>`(select p.deleted_at from comments p where p.id = ${comments.parentId})`.mapWith(toDate),
          parentHiddenAt: sql<Date | null>`(select p.hidden_at from comments p where p.id = ${comments.parentId})`.mapWith(toDate),
          postAuthorName: sql<string | null>`(select u.name from users u where u.id = ${posts.authorId})`,
        })
        .from(notices)
        .innerJoin(comments, eq(comments.id, notices.commentId))
        .innerJoin(posts, eq(posts.id, comments.postId))
        // コメントした人（退会した人のコメントは削除済みなので、条件で除かれる）
        .innerJoin(users, eq(users.id, comments.authorId))
        .where(listedCondition(member.id, now))
        .orderBy(desc(notices.createdAt), desc(notices.id))
        .limit(LIST_PAGE_SIZE)
        .offset((current - 1) * LIST_PAGE_SIZE);
      const { total, unread } = await counts(member.id, now);

      const items = rows.map((row): NoticeView => {
        const parentShown = row.parentBody !== null && isCommentShown({ deletedAt: row.parentDeletedAt, hiddenAt: row.parentHiddenAt });
        return {
          id: row.id,
          kind: row.kind,
          read: row.readAt !== null,
          createdAt: row.createdAt.toISOString(),
          actorName: row.actorName,
          myCommentExcerpt: row.kind === 'reply' && parentShown && row.parentBody !== null ? excerpt(row.parentBody) : null,
          commentExcerpt: excerpt(row.commentBody ?? ''),
          postId: row.postId,
          commentId: row.commentId,
          postAuthorName: row.postAuthorName ?? '',
          postTargetDate: row.postTargetDate,
        };
      });
      return { items, total, page: current, pageSize: LIST_PAGE_SIZE, unread, receiving: member.settings.replyNotices };
    },

    async unreadCount(member, now) {
      // 受け取りがオフなら、件数を数えない（ヘッダーに導線を出さない。10.7）
      if (!member.settings.replyNotices) return null;
      return (await counts(member.id, now)).unread;
    },

    async markRead(member, noticeId) {
      // uuid でない id は、存在しないのと同じに扱う（DB に渡すと型の誤りになるため）
      if (!UUID_PATTERN.test(noticeId)) return 'not-found';
      // 本人のお知らせだけ。既読のものは、最初に既読にした日時を保つ
      const updated = await db
        .update(notices)
        .set({ readAt: sql`coalesce(${notices.readAt}, now())` })
        .where(and(eq(notices.id, noticeId), eq(notices.recipientId, member.id)))
        .returning({ id: notices.id });
      return updated.length > 0 ? 'ok' : 'not-found';
    },

    async markAllRead(member, now) {
      // 本人の未読のお知らせをすべて既読にする（10.12）。一覧から除かれているものも含める
      await db
        .update(notices)
        .set({ readAt: now })
        .where(and(eq(notices.recipientId, member.id), isNull(notices.readAt)));
    },
  };
}
