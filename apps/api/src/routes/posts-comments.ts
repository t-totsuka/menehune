// PostsCommentsRoute（design.md「PostsCommentsRoute」）：投稿の窓口。
// いまあるのは、新しい投稿、日ごとの一覧、詳細、作成、編集、削除
// （1.4、1.6〜1.8、2.2、2.3、2.7、3.3、3.8、4.1、4.2、4.5、4.8、6.1〜6.3、11.3）。
// 窓口の規則：
//   - すべての窓口で memberMiddleware を使い、見る人（ゲストか会員か）で表示の判定を変える
//   - 変更の窓口には sameOriginGuard と requireMember を付け、他のサイトからと未ログインの要求を、入力を見る前に拒む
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
import { postInputSchema, postsByDateQuerySchema } from './posts-comments-schemas';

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
  );
}
