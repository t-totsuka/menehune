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
// 080 の位置（080 design.md「PostsCommentsRoute（変更）」）：posts/ は locations/ を知らないので、つなぎはこの窓口が持つ
//   - 作成と編集の本文の location：作成で省略と null は位置なし、編集で省略は変えない（差し込み口を渡さない）、null は外す（1.10、1.12）
//   - 位置の確かめ（prepare）は 070 の検査より先に行い、誤りは fields.location の 400 にして投稿を作らない（1.13、1.14）
//   - 区域のデータがなければ、位置つきの作成と編集は 503（位置なしはそのまま）。位置を書いたら、待たずに天気の処理を起こす（7.6）
//   - 詳細は visible のときだけ location を足し、地点は本人にだけ返す（4.1、4.2、5.8）。
//     新しい投稿、日の投稿、自分の投稿の一覧の各項目に place を足し、自分の投稿の削除済みは null（9.1〜9.3、10.1）
import { zValidator } from '@hono/zod-validator';
import type { DbHandle } from '@menehune/db';
import type { MessageKey } from '@menehune/i18n';
import type { LocationInput, PlaceName } from '@menehune/shared';
import { Hono, type Context } from 'hono';
import type { AuthService } from '../auth/better-auth';
import type { Member, MemberStore } from '../auth/members';
import { ApiError, validationHook } from '../http/errors';
import type { Logger } from '../http/logger';
import { memberMiddleware, requireMember, sameOriginGuard, type MemberEnv } from '../http/member';
import type { PostLocationService } from '../locations/post-location-service';
import type { WeatherJob } from '../locations/weather-job';
import { createNoticeStore } from '../posts/notice-store';
import { createPostStore, type FieldErrors, type PostWriteHook, type WriteResult } from '../posts/post-store';
import type { Viewer } from '../posts/visibility';
import { locationFieldError, locationIssueKey, unavailableIfGeoMissing } from './post-location-weather';
import { commentInputSchema, postInputSchema, postsByDateQuerySchema, postsPageQuerySchema } from './posts-comments-schemas';

export interface PostsCommentsRouteDeps {
  db: DbHandle;
  logger: Logger;
  auth: AuthService;
  members: MemberStore;
  /** 変更の要求で許す origin（WEB_ORIGIN を含む） */
  trustedOrigins: readonly string[];
  /** 投稿の位置のサービス（080）。位置の確かめ、保存の差し込み口、詳細と一覧のための読み出しに使う */
  locations: PostLocationService;
  /** 天気の取得の処理（080）。位置を書いたあとに kick する */
  weatherJob: WeatherJob;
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

interface ValidationResult {
  success: boolean;
  error?: { issues: readonly { path: readonly PropertyKey[] }[] };
}

/**
 * 投稿の本文の zValidator に渡す hook。location の中の形の誤りは fields.location の文言のキー（080 の 1.13）にし、
 * ほかの欄は validationHook と同じく欄の道ごとに error.validation にする
 */
function postValidationHook(result: ValidationResult): void {
  if (result.success) return;
  const issues = result.error?.issues ?? [];
  const locationIssues = issues.filter((issue) => issue.path[0] === 'location').map((issue) => ({ path: issue.path.slice(1) }));
  const fields: Record<string, MessageKey> = {};
  for (const issue of issues) {
    if (issue.path[0] !== 'location') fields[issue.path.map(String).join('.') || '_'] = 'error.validation';
  }
  if (locationIssues.length > 0) fields.location = locationIssueKey(locationIssues);
  throw new ApiError('bad_request', 'error.validation', { fields });
}

/** 一覧の項目に地名（place）を足す。位置のない投稿は null（080 の 9.1〜9.3） */
function withPlaces<T extends { id: string }>(items: readonly T[], places: ReadonlyMap<string, PlaceName>): (T & { place: PlaceName | null })[] {
  return items.map((item) => ({ ...item, place: places.get(item.id) ?? null }));
}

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
  const geoUnavailable = unavailableIfGeoMissing(deps.logger);

  /**
   * 本文の location から、保存の差し込み口を作る（080 の 1.10、1.12〜1.14）。undefined は位置を変えない（差し込み口を渡さない）。
   * 位置の誤りは 070 の検査より先に fields.location の 400、区域のデータがなければ 503 を投げる。
   * saves は位置を書くか（天気の処理を起こすか）
   */
  async function locationHook(
    member: Member,
    location: LocationInput | null | undefined,
    mode: 'create' | 'update',
  ): Promise<{ hook: PostWriteHook | undefined; saves: boolean }> {
    if (location === undefined) return { hook: undefined, saves: false };
    const prepared = await deps.locations.prepare(location).catch(geoUnavailable);
    if (!prepared.ok) throw locationFieldError(`location.error.${prepared.reason}`);
    return { hook: deps.locations.hookFor(member.id, prepared.prepared, mode), saves: prepared.prepared !== null };
  }

  /** 位置を書いたあとに、待たずに天気の処理を起こす（080 の 7.6）。kick は待たず、失敗は天気の処理がログに出す */
  function kickWeather(saves: boolean): void {
    if (saves) deps.weatherJob.kick();
  }

  return (
    new Hono<MemberEnv>()
      // 新しい投稿（6.1）。見られる投稿だけ（4.1、4.2）
      .get('/posts/recent', readMember, async (c) => {
        const posts = await store.recent(viewerOf(c));
        const places = await deps.locations.placesFor(posts.map((post) => post.id));
        noStore(c);
        return c.json({ posts: withPlaces(posts, places) }, 200);
      })
      // 対象日ごとの一覧（6.2、6.3）
      .get('/posts', readMember, zValidator('query', postsByDateQuerySchema, validationHook), async (c) => {
        const { date, page } = c.req.valid('query');
        const result = await store.byTargetDate(date, page, viewerOf(c));
        const places = await deps.locations.placesFor(result.items.map((item) => item.id));
        noStore(c);
        return c.json({ ...result, items: withPlaces(result.items, places) }, 200);
      })
      // 詳細（4.1、4.2）。見られなければ状態だけ（4.5）、存在しないか id が uuid でなければ 404（4.8）。
      // 080：visible のときだけ位置を足す（地点は本人にだけ。080 の 4.1、4.2、5.8）。ほかの状態には足さない
      .get('/posts/:id', readMember, async (c) => {
        const detail = await store.readDetail(c.req.param('id'), viewerOf(c));
        if (detail === null) throw notFound();
        noStore(c);
        if (detail.status !== 'visible') return c.json(detail, 200);
        const location = await deps.locations.forPost(detail.post.id, detail.isAuthor);
        return c.json({ ...detail, location }, 200);
      })
      // 作成（1.4、1.6〜1.8、11.3）
      // 080：location の省略と null は位置なし（1.10）
      .post('/posts', guard, readMember, requireMember, zValidator('json', postInputSchema, postValidationHook), async (c) => {
        const member = sessionMember(c);
        const { location, ...input } = c.req.valid('json');
        const { hook, saves } = await locationHook(member, location ?? null, 'create');
        const result = await store.create(member, input, now(), hook);
        if (!result.ok) throwPostFailure(c, result);
        kickWeather(saves);
        return c.json({ id: result.value.id }, 201);
      })
      // 編集（2.2、2.3、2.7）
      // 080：location の省略は位置を変えず、null は外す（1.10、1.12）
      .put('/posts/:id', guard, readMember, requireMember, zValidator('json', postInputSchema, postValidationHook), async (c) => {
        const member = sessionMember(c);
        const { location, ...input } = c.req.valid('json');
        const { hook, saves } = await locationHook(member, location, 'update');
        const result = await store.update(member, c.req.param('id'), input, now(), hook);
        if (!result.ok) throwPostFailure(c, result);
        kickWeather(saves);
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
        // 080：削除済みでない項目だけ地名を読み、削除済みは null（10.1）
        const places = await deps.locations.placesFor(result.items.filter((item) => item.status !== 'deleted').map((item) => item.id));
        noStore(c);
        return c.json({ ...result, items: withPlaces(result.items, places) }, 200);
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
