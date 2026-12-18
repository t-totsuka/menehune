// 投稿のストア（design.md「PostStore」）：投稿とコメントの読み書き。
// いまあるのは、投稿の作成、編集、削除（1.4、1.6、1.8、2.2〜2.7、3.3、3.6、3.8、11.1、11.3、13.6）。
// 読み取り（readDetail、recent、byTargetDate、mine）とコメント（addComment、removeComment）は、
// 同じ PostStore と createPostStore に、メソッドとして足していく（design.md の Service Interface の形にそろえる）。
// 書き込みの規則：
//   - 本人であることは、書き込みの SQL の条件に author_id を入れて確かめる（確かめてから書くまでの間の競合を避ける）
//   - 削除済みの投稿は、編集も削除もできない（「見つからない」）。一時非表示の自分の投稿は、編集と削除ができる（13.6）
//   - 結果は WriteResult で返し、HTTP の誤りへの写しは窓口が行う
//   - ログには操作の種類と id だけを出し、本文と表示名は出さない（design.md「Monitoring」）
import { and, eq, isNull, posts, type Db } from '@menehune/db';
import { checkPostBody, isAllowedTargetDate, todayInJst } from '@menehune/shared';
import type { Member } from '../auth/members';
import type { Logger } from '../http/logger';
import type { NoticeStore } from './notice-store';
import { checkQuota } from './quota';

export interface PostInput {
  targetDate: string;
  body: string;
  guestVisible: boolean;
}

export type FieldErrors = Partial<Record<'targetDate' | 'body', 'out-of-range' | 'empty' | 'too-long'>>;

export type WriteResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: 'invalid'; fields: FieldErrors }
  | { ok: false; error: 'quota'; retryAfterSeconds: number }
  | { ok: false; error: 'not-found' | 'forbidden' }
  | { ok: false; error: 'unavailable' | 'comment-limit' };

export interface PostStore {
  /** 本文と対象日を確かめ、回数を確かめてから、前後の空白を除いた本文で作る（1.4、1.6、1.8、11.1、11.3） */
  create(member: Member, input: PostInput, now: Date): Promise<WriteResult<{ id: string }>>;
  /** 本人の削除済みでない投稿を編集し、edited_at = now にする。対象日は変えたときだけ確かめる（2.2〜2.7、13.6） */
  update(member: Member, postId: string, input: PostInput, now: Date): Promise<WriteResult<{ id: string }>>;
  /** 本人の削除済みでない投稿に、削除の日時と理由 author を付ける。元に戻す操作は持たない（3.3、3.6、3.8、13.6） */
  remove(member: Member, postId: string, now: Date): Promise<WriteResult<null>>;
}

export interface PostStoreDeps {
  /** コメントの作成で使う（addComment） */
  notices: NoticeStore;
  logger: Logger;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  return {
    async create(member, input, now) {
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
          .returning({ id: posts.id });
        if (!row) throw new Error('post not created');
        return { ok: true, value: { id: row.id } };
      });
      if (result.ok) logger.info('post created', { postId: result.value.id, memberId: member.id });
      return result;
    },

    async update(member, postId, input, now) {
      // uuid でない id は、存在しないのと同じに扱う（DB に渡すと型の誤りになるため）
      if (!UUID_PATTERN.test(postId)) return { ok: false, error: 'not-found' };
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

      // 読んでから書くまでに削除された場合に備えて、書き込みの条件にも本人と削除済みでないことを入れる
      const updated = await db
        .update(posts)
        .set({ targetDate: input.targetDate, body, guestVisible: input.guestVisible, editedAt: now })
        .where(ownWritableCondition(member, postId))
        .returning({ id: posts.id });
      if (updated.length === 0) return { ok: false, error: await refusal(member, postId) };
      logger.info('post updated', { postId, memberId: member.id });
      return { ok: true, value: { id: postId } };
    },

    async remove(member, postId, now) {
      if (!UUID_PATTERN.test(postId)) return { ok: false, error: 'not-found' };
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
  };
}
