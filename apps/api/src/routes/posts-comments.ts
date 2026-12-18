// PostsCommentsRoute（design.md「PostsCommentsRoute」）：投稿、コメント、自分の投稿、お知らせの窓口。
//   - 投稿：新しい投稿、日ごとの一覧、詳細、作成、編集、削除
//     （1.4、1.6〜1.8、2.2、2.3、2.7、3.3、3.8、4.1、4.2、4.5、4.8、6.1〜6.3、11.3）
//   - コメント：作成、削除（7.2、7.4、7.11、7.13、8.4、8.8、11.3）
//   - 自分の投稿とお知らせ：/me/posts、/me/notices、未読の件数、既読（9.2、9.3、10.6〜10.8、10.10、10.12）
// 窓口の規則：
//   - すべての窓口で memberMiddleware を使い、見る人（ゲストか会員か）で表示の判定を変える
//   - 変更の窓口には sameOriginGuard と requireMember を付け、他のサイトからと未ログインの要求を、入力を見る前に拒む
//   - /me/* の窓口は、GET にも requireMember を付ける（未ログインは 401）
//   - ストアの結果（WriteResult）を、設計の対応表のとおりに ApiError に写す（posts/ は ApiError を知らない）
//   - 現在時刻は deps.now（テストで差し替える）から取る。対象日の範囲は、その時刻の JST の今日で決まる
//   - 道の順：/posts/recent を /posts/:id より先に置く
import { zValidator } from '@hono/zod-validator';
import type { DbHandle } from '@menehune/db';
import type { MessageKey } from '@menehune/i18n';
import { Hono, type Context } from 'hono';
import type { AuthService } from '../auth/better-auth';
import type { Member, MemberStore } from '../auth/members';
import { ApiError, validationHook } from '../http/errors';
import type { Logger } from '../http/logger';
import { memberMiddleware, requireMember, sameOriginGuard, type MemberEnv } from '../http/member';
import { createNoticeStore } from '../posts/notice-store';
import { createPostStore, type FieldErrors, type WriteResult } from '../posts/post-store';
import type { Viewer } from '../posts/visibility';
import { commentInputSchema, postInputSchema, postsByDateQuerySchema, postsPageQuerySchema } from './posts-comments-schemas';

export interface PostsCommentsRouteDeps {
  db: DbHandle;
  logger: Logger;
  auth: AuthService;
  members: MemberStore;
  /** 変更の要求で許す origin（WEB_ORIGIN を含む） */
  trustedOrigins: readonly string[];
  /** 現在時刻。既定は実行時の時計。テストで差し替える */
  now?: () => Date;
}

type WriteFailure = Exclude<WriteResult<unknown>, { ok: true }>;

/** 欄ごとの誤り（ストアの理由）を、欄ごとの文言のキーにする */
function postFieldKeys(fields: FieldErrors): Record<string, MessageKey> {
  const keys: Record<string, MessageKey> = {};
  if (fields.targetDate !== undefined) keys.targetDate = 'post.error.target-date';
  if (fields.body === 'empty') keys.body = 'post.error.body-empty';
  if (fields.body === 'too-long') keys.body = 'post.error.body-too-long';
  return keys;
}

/**
 * 投稿の書き込みの失敗を、設計の対応表のとおりに ApiError にして投げる。
 * 回数の上限は、IP ごとの制限（http/rate-limit.ts）と同じく Retry-After も付ける
 */
function throwPostFailure(c: Context, failure: WriteFailure): never {
  switch (failure.error) {
    case 'invalid':
      throw new ApiError('bad_request', 'error.validation', { fields: postFieldKeys(failure.fields) });
    case 'quota':
      c.header('Retry-After', String(failure.retryAfterSeconds));
      throw new ApiError('rate_limited', 'post.error.quota', { retryAfterSeconds: failure.retryAfterSeconds });
    case 'forbidden':
      throw new ApiError('forbidden', 'error.no-permission');
    case 'not-found':
      throw new ApiError('not_found', 'error.not-found');
    // 投稿の書き込みは返さない（コメントの作成だけが返す）
    case 'unavailable':
    case 'comment-limit':
      throw new Error(`unexpected post write result: ${failure.error}`);
  }
}

/** コメントの欄ごとの誤り（本文だけ）を、欄ごとの文言のキーにする */
function commentFieldKeys(fields: FieldErrors): Record<string, MessageKey> {
  const keys: Record<string, MessageKey> = {};
  if (fields.body === 'empty') keys.body = 'comment.error.body-empty';
  if (fields.body === 'too-long') keys.body = 'comment.error.body-too-long';
  return keys;
}

/**
 * コメントの書き込みの失敗を、設計の対応表のとおりに ApiError にして投げる。
 * コメントできない状態と、投稿のコメントの上限は 409（7.11、7.13）、回数の上限は 429（11.3）
 */
function throwCommentFailure(c: Context, failure: WriteFailure): never {
  switch (failure.error) {
    case 'invalid':
      throw new ApiError('bad_request', 'error.validation', { fields: commentFieldKeys(failure.fields) });
    case 'quota':
      c.header('Retry-After', String(failure.retryAfterSeconds));
      throw new ApiError('rate_limited', 'comment.error.quota', { retryAfterSeconds: failure.retryAfterSeconds });
    case 'forbidden':
      throw new ApiError('forbidden', 'error.no-permission');
    case 'not-found':
      throw new ApiError('not_found', 'error.not-found');
    case 'unavailable':
      throw new ApiError('conflict', 'comment.error.unavailable');
    case 'comment-limit':
      throw new ApiError('conflict', 'comment.error.limit-reached');
  }
}

const notFound = () => new ApiError('not_found', 'error.not-found');

/** requireMember を通った要求の会員。窓口の処理の途中で会員の行が消えたときと同じく、なければ 401 */
function sessionMember(c: Context<MemberEnv>): Member {
  const member = c.var.member;
  if (member === null) throw new ApiError('unauthorized', 'error.login-required');
  return member;
}

function viewerOf(c: Context<MemberEnv>): Viewer {
  const member = c.var.member;
  return member === null ? { kind: 'guest' } : { kind: 'member', memberId: member.id };
}

/** 見る人で中身が変わる応答なので、途中で保存させない */
function noStore(c: Context): void {
  c.header('Cache-Control', 'no-store');
}

export function postsCommentsRoute(deps: PostsCommentsRouteDeps) {
  const notices = createNoticeStore(deps.db.db);
  const store = createPostStore(deps.db.db, { notices, logger: deps.logger });
  const now = () => deps.now?.() ?? new Date();
  const guard = sameOriginGuard(deps.trustedOrigins);
  const readMember = memberMiddleware({ auth: deps.auth, members: deps.members });

  return (
    new Hono<MemberEnv>()
      // 新しい投稿（6.1）。見られる投稿だけ（4.1、4.2）
      .get('/posts/recent', readMember, async (c) => {
        const posts = await store.recent(viewerOf(c));
        noStore(c);
        return c.json({ posts }, 200);
      })
      // 対象日ごとの一覧（6.2、6.3）
      .get('/posts', readMember, zValidator('query', postsByDateQuerySchema, validationHook), async (c) => {
        const { date, page } = c.req.valid('query');
        const result = await store.byTargetDate(date, page, viewerOf(c));
        noStore(c);
        return c.json(result, 200);
      })
      // 詳細（4.1、4.2）。見られなければ状態だけ（4.5）、存在しないか id が uuid でなければ 404（4.8）
      .get('/posts/:id', readMember, async (c) => {
        const detail = await store.readDetail(c.req.param('id'), viewerOf(c));
        if (detail === null) throw notFound();
        noStore(c);
        return c.json(detail, 200);
      })
      // 作成（1.4、1.6〜1.8、11.3）
      .post('/posts', guard, readMember, requireMember, zValidator('json', postInputSchema, validationHook), async (c) => {
        const result = await store.create(sessionMember(c), c.req.valid('json'), now());
        if (!result.ok) throwPostFailure(c, result);
        return c.json({ id: result.value.id }, 201);
      })
      // 編集（2.2、2.3、2.7）
      .put('/posts/:id', guard, readMember, requireMember, zValidator('json', postInputSchema, validationHook), async (c) => {
        const result = await store.update(sessionMember(c), c.req.param('id'), c.req.valid('json'), now());
        if (!result.ok) throwPostFailure(c, result);
        return c.json({ id: result.value.id }, 200);
      })
      // 削除（3.3、3.8）
      .delete('/posts/:id', guard, readMember, requireMember, async (c) => {
        const result = await store.remove(sessionMember(c), c.req.param('id'), now());
        if (!result.ok) throwPostFailure(c, result);
        return c.body(null, 204);
      })
      // コメントの作成（7.2、7.4、7.11、7.13、11.3）。返信は parentId に返信先のコメントの id
      .post(
        '/posts/:id/comments',
        guard,
        readMember,
        requireMember,
        zValidator('json', commentInputSchema, validationHook),
        async (c) => {
          const result = await store.addComment(sessionMember(c), c.req.param('id'), c.req.valid('json'), now());
          if (!result.ok) throwCommentFailure(c, result);
          return c.json({ id: result.value.id }, 201);
        },
      )
      // コメントの削除（8.4、8.8）
      .delete('/comments/:id', guard, readMember, requireMember, async (c) => {
        const result = await store.removeComment(sessionMember(c), c.req.param('id'), now());
        if (!result.ok) throwCommentFailure(c, result);
        return c.body(null, 204);
      })
      // 自分の投稿（9.2、9.3）。削除済みと一時非表示を含める
      .get('/me/posts', readMember, requireMember, zValidator('query', postsPageQuerySchema, validationHook), async (c) => {
        const result = await store.mine(sessionMember(c), c.req.valid('query').page);
        noStore(c);
        return c.json(result, 200);
      })
      // お知らせの一覧（10.8）。未読の件数と受け取りの設定も返す（10.16）
      .get('/me/notices', readMember, requireMember, zValidator('query', postsPageQuerySchema, validationHook), async (c) => {
        const result = await notices.list(sessionMember(c), c.req.valid('query').page, now());
        noStore(c);
        return c.json(result, 200);
      })
      // ヘッダーの未読の件数（10.6）。受け取りがオフなら null（10.7）
      .get('/me/notices/unread', readMember, requireMember, async (c) => {
        const count = await notices.unreadCount(sessionMember(c), now());
        noStore(c);
        return c.json({ count }, 200);
      })
      // すべて既読（10.12）。一覧から除かれているものも含めて、本人の未読をすべて既読にする
      .post('/me/notices/read-all', guard, readMember, requireMember, async (c) => {
        await notices.markAllRead(sessionMember(c), now());
        return c.body(null, 204);
      })
      // お知らせ 1 件の既読（10.10）。ほかの人のお知らせ、存在しない id、uuid でない id は 404
      .post('/me/notices/:id/read', guard, readMember, requireMember, async (c) => {
        const result = await notices.markRead(sessionMember(c), c.req.param('id'));
        if (result === 'not-found') throw notFound();
        return c.body(null, 204);
      })
  );
}
