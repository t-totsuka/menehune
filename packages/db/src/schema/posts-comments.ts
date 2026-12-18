// 投稿、コメント、お知らせの表（design.md「PostsSchema」「Physical Data Model」）。
// 投稿とコメントは論理削除（deleted_at と deletion_reason）で、行は残してツリーの形を保つ。
// 会員の行が消えたら、投稿とコメントの投稿者は null になり（SET NULL）、その会員あてのお知らせは消える（CASCADE。12.5）。
// 返信先は、同じ投稿のコメントに限る（(post_id, parent_id) から comments(post_id, id) への複合の FK）。
// コメントの本文には検査の制約を置かない。投稿の削除の状態は別の表にあり、制約では表せないため（Domain Model）
import { sql } from 'drizzle-orm';
import { boolean, check, date, foreignKey, index, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { users } from './auth-users';

/** 削除の理由：投稿者が消したか、退会で消えたか */
const DELETION_REASONS = ['author', 'withdrawal'] as const;

/** お知らせの種類：自分のコメントへの返信か、自分の投稿への直接のコメントか */
const NOTICE_KINDS = ['reply', 'comment'] as const;

/** 検査の制約の `in (...)` の並び。値は定数で、利用者の入力ではない */
const sqlList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const posts = pgTable(
  'posts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    // JST の日付（YYYY-MM-DD）。範囲の検査は API（1.4、2.3）
    targetDate: date('target_date', { mode: 'string' }).notNull(),
    // 削除済みで、保持の期間を過ぎたら null（3.7）
    body: text('body'),
    guestVisible: boolean('guest_visible').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    editedAt: timestamptz('edited_at'), // 2.6
    deletedAt: timestamptz('deleted_at'),
    deletionReason: text('deletion_reason', { enum: DELETION_REASONS }),
    // 一時非表示の印（090 が書く。13.1）
    hiddenAt: timestamptz('hidden_at'),
  },
  (t) => [
    check('posts_deletion_check', sql`(${t.deletedAt} is null) = (${t.deletionReason} is null)`),
    check('posts_body_check', sql`${t.body} is not null or ${t.deletedAt} is not null`),
    check('posts_deletion_reason_check', sql`${t.deletionReason} in (${sqlList(DELETION_REASONS)})`),
    // 日の詳細
    index('posts_target_date_created_at_idx').on(t.targetDate, t.createdAt.desc()).where(sql`${t.deletedAt} is null`),
    // トップの新しい投稿
    index('posts_created_at_idx').on(t.createdAt.desc()).where(sql`${t.deletedAt} is null`),
    // 自分の投稿
    index('posts_author_id_target_date_created_at_idx').on(t.authorId, t.targetDate.desc(), t.createdAt.desc()),
    // 作成の回数
    index('posts_author_id_created_at_idx').on(t.authorId, t.createdAt),
  ],
);

export const comments = pgTable(
  'comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // 投稿は物理削除しないので、CASCADE は実際には動かない
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    // 返信先。直接のコメントは null
    parentId: uuid('parent_id'),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    // コメントか、その投稿が削除済みのときだけ null にする。書き込みの処理で守る（Domain Model）
    body: text('body'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    deletedAt: timestamptz('deleted_at'),
    deletionReason: text('deletion_reason', { enum: DELETION_REASONS }),
    hiddenAt: timestamptz('hidden_at'),
  },
  (t) => [
    // 複合の FK の参照先
    unique('comments_post_id_id_unique').on(t.postId, t.id),
    // 返信先は同じ投稿のコメントに限る（7.5）。parent_id が null の行は検査しない（MATCH SIMPLE）
    foreignKey({ name: 'comments_parent_fk', columns: [t.postId, t.parentId], foreignColumns: [t.postId, t.id] }),
    check('comments_deletion_check', sql`(${t.deletedAt} is null) = (${t.deletionReason} is null)`),
    check('comments_deletion_reason_check', sql`${t.deletionReason} in (${sqlList(DELETION_REASONS)})`),
    index('comments_post_id_created_at_idx').on(t.postId, t.createdAt),
    index('comments_author_id_created_at_idx').on(t.authorId, t.createdAt),
  ],
);

export const notices = pgTable(
  'notices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    commentId: uuid('comment_id')
      .notNull()
      .references(() => comments.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: NOTICE_KINDS }).notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    readAt: timestamptz('read_at'),
  },
  (t) => [
    // 1 つのコメントにつき、多くても 1 つ（10.4）
    unique('notices_recipient_id_comment_id_unique').on(t.recipientId, t.commentId),
    check('notices_kind_check', sql`${t.kind} in (${sqlList(NOTICE_KINDS)})`),
    index('notices_recipient_id_created_at_idx').on(t.recipientId, t.createdAt.desc()),
    // 未読の件数
    index('notices_unread_idx').on(t.recipientId).where(sql`${t.readAt} is null`),
  ],
);
