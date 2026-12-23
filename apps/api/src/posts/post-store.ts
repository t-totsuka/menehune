// 投稿のストア（design.md「PostStore」）：投稿とコメントの読み書き。
// いまあるのは、投稿の作成、編集、削除（1.4、1.6、1.8、2.2〜2.7、3.3、3.6、3.8、11.1、11.3、13.6）と、
// 読み取り（詳細、新しい投稿、日ごと、自分の投稿。3.3〜3.5、4.*、6.1〜6.4、7.10、7.11、9.2、9.5、9.8、9.9、13.1、13.2）。
// コメントの作成と削除（7.2、7.3、7.5、7.11、7.13、8.2、8.4、8.8、10.1、10.2、11.2、11.3、11.5、13.3）。
// コメントの編集の操作は持たない（8.2）。
// 080 の差し込み口（PostWriteHook）：作成と編集は、投稿の行を書いたのと同じトランザクションで差し込み口を呼ぶ。
// 差し込み口が投げれば投稿の行も保存されず、誤りはそのまま呼び出し元に投げる（080 の 1.10）。
// このファイルは locations/ を import しない（差し込み口の型だけを持ち、中身は窓口が渡す）
// 書き込みの規則：
//   - 本人であることは、書き込みの SQL の条件に author_id を入れて確かめる（確かめてから書くまでの間の競合を避ける）
//   - 削除済みの投稿は、編集も削除もできない（「見つからない」）。一時非表示の自分の投稿は、編集と削除ができる（13.6）
//   - 結果は WriteResult で返し、HTTP の誤りへの写しは窓口が行う
//   - ログには操作の種類と id だけを出し、本文と表示名は出さない（design.md「Monitoring」）
// コメントの作成の規則（design.md「コメントを送る」）：
//   - トランザクションの中で投稿の行を FOR UPDATE で取り、回数 → 投稿の状態 → 返信先 → 件数の順に確かめる
//   - どれかに当たれば書き込まずに戻す。お知らせは同じトランザクションで作り、失敗すればコメントも保存しない
// 読み取りの規則：
//   - 見せてよいかは visibility.ts で決める。詳細は classifyPost、一覧と件数は visiblePostsCondition
//   - 自分の投稿は表示の判定を通さずに本人の行をすべて返し、状態を postStatus で付ける（9.2）
//   - 時刻は UTC の ISO 8601 で返す。本文の冒頭は 120 コードポイント（page.ts）
import { and, asc, comments, count, desc, eq, inArray, isNull, posts, users, type Db, type SQL } from '@menehune/db';
import { checkCommentBody, checkPostBody, isAllowedTargetDate, LIST_PAGE_SIZE, MAX_COMMENTS_PER_POST, RECENT_POSTS_LIMIT, todayInJst } from '@menehune/shared';
import type { Member } from '../auth/members';
import type { Logger } from '../http/logger';
import { buildCommentTree, type CommentNode } from './comment-tree';
import { isUuid } from './ids';
import type { NoticeStore } from './notice-store';
import { excerpt, pageNumber, type Page } from './page';
import { checkQuota } from './quota';
import { classifyPost, isCommentShown, postStatus, shownCommentsCondition, visiblePostsCondition, type PostStatus, type Viewer } from './visibility';

export interface PostInput {
  targetDate: string;
  body: string;
  guestVisible: boolean;
}

/** 投稿の行を書いたのと同じトランザクションで呼ぶ。投げれば投稿の行も保存されない（080 の 1.10） */
export type PostWriteHook = (tx: Db, post: { readonly id: string; readonly createdAt: Date }, now: Date) => Promise<void>;

export type FieldErrors = Partial<Record<'targetDate' | 'body', 'out-of-range' | 'empty' | 'too-long'>>;

export type WriteResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: 'invalid'; fields: FieldErrors }
  | { ok: false; error: 'quota'; retryAfterSeconds: number }
  | { ok: false; error: 'not-found' | 'forbidden' }
  | { ok: false; error: 'unavailable' | 'comment-limit' };

export interface PostView {
  id: string;
  authorName: string;
  targetDate: string;
  body: string;
  guestVisible: boolean;
  createdAt: string; // UTC の ISO 8601
  editedAt: string | null;
}

export interface PostSummary {
  id: string;
  authorName: string;
  targetDate: string;
  excerpt: string; // 本文の冒頭 120 コードポイント
  guestVisible: boolean;
  createdAt: string;
}

export interface MyPostSummary {
  id: string;
  targetDate: string;
  excerpt: string | null; // 削除済みは null（3.3）
  guestVisible: boolean;
  status: PostStatus;
  commentCount: number | null; // 削除済みは null（9.9）
  createdAt: string;
}

export type PostDetail =
  | {
      status: 'visible';
      post: PostView;
      isAuthor: boolean;
      hiddenForOthers: boolean; // 13.2
      comments: CommentNode[];
      canComment: boolean; // 会員で、一時非表示でなく、上限未満
      commentLimitReached: boolean; // 7.11
    }
  | { status: 'members-only' | 'hidden' | 'deleted' };

export interface PostStore {
  /**
   * 本文と対象日を確かめ、回数を確かめてから、前後の空白を除いた本文で作る（1.4、1.6、1.8、11.1、11.3）。
   * hook は投稿の行を作ったのと同じトランザクションで呼ぶ（入力の誤りと回数の上限では呼ばない）
   */
  create(member: Member, input: PostInput, now: Date, hook?: PostWriteHook): Promise<WriteResult<{ id: string }>>;
  /**
   * 本人の削除済みでない投稿を編集し、edited_at = now にする。対象日は変えたときだけ確かめる（2.2〜2.7、13.6）。
   * hook は投稿の行の書き込みと同じトランザクションで呼ぶ。post.createdAt は投稿の行の作った日時
   */
  update(member: Member, postId: string, input: PostInput, now: Date, hook?: PostWriteHook): Promise<WriteResult<{ id: string }>>;
  /** 本人の削除済みでない投稿に、削除の日時と理由 author を付ける。元に戻す操作は持たない（3.3、3.6、3.8、13.6） */
  remove(member: Member, postId: string, now: Date): Promise<WriteResult<null>>;
  /** 存在しないか、id が uuid でなければ null（4.8）。見られなければ状態だけを返す（3.4、4.5、13.1） */
  readDetail(postId: string, viewer: Viewer): Promise<PostDetail | null>;
  /** 見られる投稿を、作った日時の新しい順に 10 件まで（6.1） */
  recent(viewer: Viewer): Promise<PostSummary[]>;
  /** 対象日がその日で見られる投稿を、作った日時の新しい順に 30 件ごと（6.2、6.3、6.4）。date は YYYY-MM-DD（窓口が確かめる） */
  byTargetDate(date: string, page: number, viewer: Viewer): Promise<Page<PostSummary>>;
  /** 本人の投稿をすべて、対象日の新しい順、作った日時の新しい順に 30 件ごと（9.2、9.3、9.5、9.8、9.9） */
  mine(member: Member, page: number): Promise<Page<MyPostSummary>>;
  /**
   * 投稿か、同じ投稿の見せる状態のコメントに、前後の空白を除いた本文でコメントを作り、同じトランザクションでお知らせを作る。
   * 本文の誤りは invalid、投稿が存在しなければ not-found、回数の上限は quota、
   * 投稿が見られないか削除済みか一時非表示（投稿者本人でも）、返信先が合わなければ unavailable、500 件に達していれば comment-limit
   * （7.2、7.3、7.5、7.11、7.13、10.1、10.2、11.2、11.3、13.3）
   */
  addComment(member: Member, postId: string, input: { body: string; parentId: string | null }, now: Date): Promise<WriteResult<{ id: string }>>;
  /** 本人の削除済みでないコメントに、削除の日時と理由 author を付け、投稿の id を返す（8.4、8.8、11.5） */
  removeComment(member: Member, commentId: string, now: Date): Promise<WriteResult<{ postId: string }>>;
}

export interface PostStoreDeps {
  /** コメントの作成で使う（addComment） */
  notices: NoticeStore;
  logger: Logger;
}

/** 本文の検査の結果を、欄ごとの誤りに足す。通れば前後の空白を除いた本文を返す */
function checkBodyInto(fields: FieldErrors, body: string): string | null {
  const checked = checkPostBody(body);
  if (checked.ok) return checked.value;
  fields.body = checked.reason;
  return null;
}

function hasErrors(fields: FieldErrors): boolean {
  return Object.keys(fields).length > 0;
}

export function createPostStore(db: Db, deps: PostStoreDeps): PostStore {
  const { logger } = deps;

  /**
   * 書き込めなかった投稿を、「見つからない」か「権限なし」に分ける。
   * 存在しないか削除済みなら not-found、ほかの会員の投稿なら forbidden。
   * 削除済みは、だれの投稿でも not-found にする（削除済みの投稿の投稿者を明かさない）
   */
  async function refusal(member: Member, postId: string): Promise<'not-found' | 'forbidden'> {
    const [row] = await db.select({ authorId: posts.authorId, deletedAt: posts.deletedAt }).from(posts).where(eq(posts.id, postId));
    if (!row || row.deletedAt !== null) return 'not-found';
    return row.authorId === member.id ? 'not-found' : 'forbidden';
  }

  /** 本人の削除済みでない投稿だけを選ぶ、書き込みの条件。一時非表示は除かない（13.6） */
  function ownWritableCondition(member: Member, postId: string) {
    return and(eq(posts.id, postId), eq(posts.authorId, member.id), isNull(posts.deletedAt));
  }

  /** 一覧の 1 ページ：見られる投稿を、作った日時の新しい順に読み、同じ条件の件数を数える */
  async function summaries(condition: SQL, limit: number, offset: number): Promise<PostSummary[]> {
    const rows = await db
      .select({
        id: posts.id,
        authorName: users.name,
        targetDate: posts.targetDate,
        body: posts.body,
        guestVisible: posts.guestVisible,
        createdAt: posts.createdAt,
      })
      .from(posts)
      // 見られる投稿の投稿者はふつういる（退会すると投稿は削除済みになる）。念のため、いなくても行を落とさない
      .leftJoin(users, eq(users.id, posts.authorId))
      .where(condition)
      .orderBy(desc(posts.createdAt), desc(posts.id))
      .limit(limit)
      .offset(offset);
    return rows.map((row) => ({
      id: row.id,
      authorName: row.authorName ?? '',
      targetDate: row.targetDate,
      excerpt: excerpt(row.body ?? ''),
      guestVisible: row.guestVisible,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async function countPosts(condition: SQL | undefined): Promise<number> {
    const [row] = await db.select({ total: count() }).from(posts).where(condition);
    return row?.total ?? 0;
  }

  /** 投稿ごとの見せるコメントの数。そのページの投稿の id だけで集計する（9.8、design.md「Performance & Scalability」） */
  async function shownCommentCounts(postIds: string[]): Promise<Map<string, number>> {
    if (postIds.length === 0) return new Map();
    // countShownComments と同じ数え方：見せるコメントの行を数え、削除済みや一時非表示のコメントの下の返信も数える
    const rows = await db
      .select({ postId: comments.postId, total: count() })
      .from(comments)
      .where(and(inArray(comments.postId, postIds), shownCommentsCondition()))
      .groupBy(comments.postId);
    return new Map(rows.map((row) => [row.postId, row.total]));
  }

  return {
    async create(member, input, now, hook) {
      const fields: FieldErrors = {};
      if (!isAllowedTargetDate(input.targetDate, todayInJst(now))) fields.targetDate = 'out-of-range';
      const body = checkBodyInto(fields, input.body);
      if (body === null || hasErrors(fields)) return { ok: false, error: 'invalid', fields };

      const result = await db.transaction(async (tx): Promise<WriteResult<{ id: string }>> => {
        // 回数を数えてから行を作るまでを、同じトランザクションで行う（MemberQuota）
        const quota = await checkQuota(tx, member.id, 'post', now);
        if (!quota.ok) return { ok: false, error: 'quota', retryAfterSeconds: quota.retryAfterSeconds };
        // 作った日時は、回数を数えた now にそろえる（DB の now() とずれて、少なく数えないため）
        const [row] = await tx
          .insert(posts)
          .values({ authorId: member.id, targetDate: input.targetDate, body, guestVisible: input.guestVisible, createdAt: now })
          .returning({ id: posts.id, createdAt: posts.createdAt });
        if (!row) throw new Error('post not created');
        if (hook) await hook(tx, { id: row.id, createdAt: row.createdAt }, now);
        return { ok: true, value: { id: row.id } };
      });
      if (result.ok) logger.info('post created', { postId: result.value.id, memberId: member.id });
      return result;
    },

    async update(member, postId, input, now, hook) {
      // uuid でない id は、存在しないのと同じに扱う（DB に渡すと型の誤りになるため）
      if (!isUuid(postId)) return { ok: false, error: 'not-found' };
      const [current] = await db
        .select({ authorId: posts.authorId, targetDate: posts.targetDate, deletedAt: posts.deletedAt })
        .from(posts)
        .where(eq(posts.id, postId));
      // 権限と状態を、入力の誤りより先に返す（ほかの会員に入力の検査の結果を見せない）
      if (!current || current.deletedAt !== null) return { ok: false, error: 'not-found' };
      if (current.authorId !== member.id) return { ok: false, error: 'forbidden' };

      const fields: FieldErrors = {};
      // 対象日は、変えたときだけ範囲を確かめる。変えなければ、過去の日のままでよい（2.3、2.4）
      if (input.targetDate !== current.targetDate && !isAllowedTargetDate(input.targetDate, todayInJst(now))) {
        fields.targetDate = 'out-of-range';
      }
      const body = checkBodyInto(fields, input.body);
      if (body === null || hasErrors(fields)) return { ok: false, error: 'invalid', fields };

      // 読んでから書くまでに削除された場合に備えて、書き込みの条件にも本人と削除済みでないことを入れる。
      // 書き込みと差し込み口を 1 つのトランザクションにする（差し込み口が投げれば編集も戻す。080 の 1.10）
      const written = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(posts)
          .set({ targetDate: input.targetDate, body, guestVisible: input.guestVisible, editedAt: now })
          .where(ownWritableCondition(member, postId))
          .returning({ id: posts.id, createdAt: posts.createdAt });
        if (!row) return false;
        if (hook) await hook(tx, { id: row.id, createdAt: row.createdAt }, now);
        return true;
      });
      if (!written) return { ok: false, error: await refusal(member, postId) };
      logger.info('post updated', { postId, memberId: member.id });
      return { ok: true, value: { id: postId } };
    },

    async remove(member, postId, now) {
      if (!isUuid(postId)) return { ok: false, error: 'not-found' };
      // 本文は消さずに残す。保持の期間を過ぎたら、定期的な処理が消す（3.7）。
      // すでに削除済みなら書き換えず not-found にする（最初の削除の日時と理由を保つ）
      const removed = await db
        .update(posts)
        .set({ deletedAt: now, deletionReason: 'author' })
        .where(ownWritableCondition(member, postId))
        .returning({ id: posts.id });
      if (removed.length === 0) return { ok: false, error: await refusal(member, postId) };
      logger.info('post removed', { postId, memberId: member.id });
      return { ok: true, value: null };
    },

    async readDetail(postId, viewer) {
      if (!isUuid(postId)) return null;
      // 問い合わせは、投稿 1 行とコメントの行の 2 回（design.md「Performance & Scalability」）
      const [row] = await db
        .select({
          id: posts.id,
          authorId: posts.authorId,
          authorName: users.name,
          targetDate: posts.targetDate,
          body: posts.body,
          guestVisible: posts.guestVisible,
          createdAt: posts.createdAt,
          editedAt: posts.editedAt,
          deletedAt: posts.deletedAt,
          hiddenAt: posts.hiddenAt,
        })
        .from(posts)
        .leftJoin(users, eq(users.id, posts.authorId))
        .where(eq(posts.id, postId));
      if (!row) return null;
      const access = classifyPost(row, viewer);
      // 見られなければ、本文、投稿者、対象日、コメントを含めない（4.5）
      if (access !== 'visible') return { status: access };

      const commentRows = await db
        .select({
          id: comments.id,
          parentId: comments.parentId,
          authorId: comments.authorId,
          authorName: users.name,
          body: comments.body,
          createdAt: comments.createdAt,
          deletedAt: comments.deletedAt,
          hiddenAt: comments.hiddenAt,
        })
        .from(comments)
        .leftJoin(users, eq(users.id, comments.authorId))
        .where(eq(comments.postId, postId))
        .orderBy(asc(comments.createdAt), asc(comments.id));
      const viewerId = viewer.kind === 'member' ? viewer.memberId : null;
      // 上限は、削除済みと一時非表示を含めた行の数で決める（7.11）
      const commentLimitReached = commentRows.length >= MAX_COMMENTS_PER_POST;
      const hiddenForOthers = postStatus(row) === 'hidden';
      return {
        status: 'visible',
        post: {
          id: row.id,
          authorName: row.authorName ?? '',
          targetDate: row.targetDate,
          body: row.body ?? '',
          guestVisible: row.guestVisible,
          createdAt: row.createdAt.toISOString(),
          editedAt: row.editedAt?.toISOString() ?? null,
        },
        isAuthor: viewerId !== null && row.authorId === viewerId,
        hiddenForOthers,
        comments: buildCommentTree(commentRows, viewerId),
        // 一時非表示の投稿には、投稿者本人もコメントできない（13.3）
        canComment: viewerId !== null && !hiddenForOthers && !commentLimitReached,
        commentLimitReached,
      };
    },

    async recent(viewer) {
      return summaries(visiblePostsCondition(viewer), RECENT_POSTS_LIMIT, 0);
    },

    async byTargetDate(date, page, viewer) {
      const current = pageNumber(page);
      const condition = and(eq(posts.targetDate, date), visiblePostsCondition(viewer)) ?? visiblePostsCondition(viewer);
      // 範囲を超えたページは、空の一覧と正しい総数を返す
      const items = await summaries(condition, LIST_PAGE_SIZE, (current - 1) * LIST_PAGE_SIZE);
      const total = await countPosts(condition);
      return { items, total, page: current, pageSize: LIST_PAGE_SIZE };
    },

    async mine(member, page) {
      const current = pageNumber(page);
      // 表示の判定を通さず、削除済みと一時非表示を含めて本人の行をすべて返す（9.2）
      const own = eq(posts.authorId, member.id);
      const rows = await db
        .select({
          id: posts.id,
          authorId: posts.authorId,
          targetDate: posts.targetDate,
          body: posts.body,
          guestVisible: posts.guestVisible,
          createdAt: posts.createdAt,
          deletedAt: posts.deletedAt,
          hiddenAt: posts.hiddenAt,
        })
        .from(posts)
        .where(own)
        .orderBy(desc(posts.targetDate), desc(posts.createdAt), desc(posts.id))
        .limit(LIST_PAGE_SIZE)
        .offset((current - 1) * LIST_PAGE_SIZE);
      const total = await countPosts(own);
      const counts = await shownCommentCounts(rows.filter((row) => postStatus(row) !== 'deleted').map((row) => row.id));

      const items = rows.map((row): MyPostSummary => {
        const status = postStatus(row);
        const deleted = status === 'deleted';
        return {
          id: row.id,
          targetDate: row.targetDate,
          // 削除済みは、本文の冒頭とコメントの件数を出さない（3.3、9.9）
          excerpt: deleted || row.body === null ? null : excerpt(row.body),
          guestVisible: row.guestVisible,
          status,
          commentCount: deleted ? null : (counts.get(row.id) ?? 0),
          createdAt: row.createdAt.toISOString(),
        };
      });
      return { items, total, page: current, pageSize: LIST_PAGE_SIZE };
    },

    async addComment(member, postId, input, now) {
      const checked = checkCommentBody(input.body);
      if (!checked.ok) return { ok: false, error: 'invalid', fields: { body: checked.reason } };
      if (!isUuid(postId)) return { ok: false, error: 'not-found' };
      const { parentId } = input;

      // お知らせの作成で投げたら、トランザクションごと戻り、コメントも残らない
      const result = await db.transaction(async (tx): Promise<WriteResult<{ id: string }>> => {
        // 投稿の行を取って、状態の確かめから保存までの間に、削除や一時非表示や件数が変わらないようにする
        const [post] = await tx
          .select({ authorId: posts.authorId, guestVisible: posts.guestVisible, deletedAt: posts.deletedAt, hiddenAt: posts.hiddenAt })
          .from(posts)
          .where(eq(posts.id, postId))
          .for('update');
        if (!post) return { ok: false, error: 'not-found' };

        // 1. 回数（11.2、11.3）
        const quota = await checkQuota(tx, member.id, 'comment', now);
        if (!quota.ok) return { ok: false, error: 'quota', retryAfterSeconds: quota.retryAfterSeconds };

        // 2. 投稿の状態：見られて、削除済みでも一時非表示でもないこと。一時非表示は投稿者本人でも受け付けない（7.13、13.3）
        const viewer: Viewer = { kind: 'member', memberId: member.id };
        if (classifyPost(post, viewer) !== 'visible' || postStatus(post) === 'hidden') return { ok: false, error: 'unavailable' };

        // 3. 返信先：同じ投稿のコメントで、見せる状態であること（7.5、7.13）。
        //    返信先の行を FOR SHARE で読み、確かめてから保存するまでの間に、返信先が削除されないようにする
        if (parentId !== null) {
          if (!isUuid(parentId)) return { ok: false, error: 'unavailable' };
          const [parent] = await tx
            .select({ postId: comments.postId, deletedAt: comments.deletedAt, hiddenAt: comments.hiddenAt })
            .from(comments)
            .where(eq(comments.id, parentId))
            .for('share');
          if (!parent || parent.postId !== postId || !isCommentShown(parent)) return { ok: false, error: 'unavailable' };
        }

        // 4. 件数：削除済みと一時非表示を含めた行の数が 500 件未満であること（7.11）
        const [counted] = await tx.select({ total: count() }).from(comments).where(eq(comments.postId, postId));
        if ((counted?.total ?? 0) >= MAX_COMMENTS_PER_POST) return { ok: false, error: 'comment-limit' };

        // 作った日時は、回数を数えた now にそろえる（DB の now() とずれて、少なく数えないため）
        const [row] = await tx
          .insert(comments)
          .values({ postId, parentId, authorId: member.id, body: checked.value, createdAt: now })
          .returning({ id: comments.id });
        if (!row) throw new Error('comment not created');
        // createFor はコメントの行を読むので、INSERT のあとで呼ぶ（10.1〜10.5）
        await deps.notices.createFor(tx, { id: row.id, postId, parentId, authorId: member.id });
        return { ok: true, value: { id: row.id } };
      });
      if (result.ok) logger.info('comment created', { commentId: result.value.id, postId, memberId: member.id });
      return result;
    },

    async removeComment(member, commentId, now) {
      if (!isUuid(commentId)) return { ok: false, error: 'not-found' };
      // 本文は消さずに残す。すでに削除済みなら書き換えず not-found にする（最初の削除の日時と理由を保つ）。
      // 本人であることは、書き込みの条件に author_id を入れて確かめる（8.8）
      const [removed] = await db
        .update(comments)
        .set({ deletedAt: now, deletionReason: 'author' })
        .where(and(eq(comments.id, commentId), eq(comments.authorId, member.id), isNull(comments.deletedAt)))
        .returning({ postId: comments.postId });
      if (!removed) {
        const [row] = await db
          .select({ authorId: comments.authorId, deletedAt: comments.deletedAt })
          .from(comments)
          .where(eq(comments.id, commentId));
        // 存在しないか削除済みなら not-found、ほかの会員のコメントなら forbidden
        if (!row || row.deletedAt !== null) return { ok: false, error: 'not-found' };
        return { ok: false, error: row.authorId === member.id ? 'not-found' : 'forbidden' };
      }
      logger.info('comment removed', { commentId, postId: removed.postId, memberId: member.id });
      return { ok: true, value: { postId: removed.postId } };
    },
  };
}
