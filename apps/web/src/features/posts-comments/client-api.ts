// PostsClient（design.md「PostsClient」）：ブラウザからの変更の呼び出しと、結果をフォームが使う形に写すこと
// (1.7, 1.10, 2.8, 3.9, 7.4, 7.14, 10.10, 10.12, 11.4)。
// あわせて、ページ送り（usePagedList の load）が使う 2 ページ目からの読み取りと、応答の型を持つ。
// Client の部品から読むので、サーバでしか使えないもの（next/headers、api-client-server）を読み込まない。
// 'use client' は付けない（サーバの読み取り load.ts も、ここの型と toLoaded を使う）
import type { MessageKey } from '@menehune/i18n';
import { isApiErrorBody } from '@menehune/shared';
import type { ClientResponse, InferRequestType, InferResponseType } from 'hono/client';
import type { Loaded, Page } from '../../components/pager/types';
import { getBrowserApiClient, type ApiClient } from '../../platform/api-client';
import { apiErrorMessageKey } from '../../platform/api-error';

type PostsApi = ApiClient['api']['posts'];
type MeApi = ApiClient['api']['me'];

/** GET /api/posts/{id} の 200 の応答（見られる詳細か、見られない状態） */
export type PostDetail = InferResponseType<PostsApi[':id']['$get'], 200>;
/** 投稿の一覧の 1 件（新しい投稿、日ごと） */
export type PostSummary = InferResponseType<PostsApi['recent']['$get'], 200>['posts'][number];
/** 自分の投稿の一覧の 1 件 */
export type MyPostSummary = InferResponseType<MeApi['posts']['$get'], 200>['items'][number];
/** お知らせの 1 件 */
export type NoticeView = InferResponseType<MeApi['notices']['$get'], 200>['items'][number];
/** お知らせの一覧（未読の件数と受け取りの設定を含む） */
export type NoticesPage = Page<NoticeView> & { readonly unread: number; readonly receiving: boolean };
/** 投稿の作成と編集の入力 */
export type PostInput = InferRequestType<PostsApi['$post']>['json'];

/** フォームの欄（location は 080 の位置の欄） */
type FormField = 'targetDate' | 'body' | 'location';

export type MutationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly kind: 'fields'; readonly fields: Partial<Record<FormField, MessageKey>> }
  | { readonly ok: false; readonly kind: 'message'; readonly messageKey: MessageKey };

type JsonResponse<T> = ClientResponse<T, number, 'json'>;

/**
 * 読み取りを送り、成功ならデータ、失敗（エラーの応答、通信の失敗）は failKey にする。
 * 失敗の理由（5xx、429、ネットワーク）によらず、その節の取得の失敗として出す (6.9, 9.11, 10.18)
 */
export async function toLoaded<T>(send: () => Promise<JsonResponse<T>>, failKey: MessageKey): Promise<Loaded<T>> {
  try {
    const res = await send();
    if (!res.ok) return { ok: false, messageKey: failKey };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, messageKey: failKey };
  }
}

const pageQuery = (page: number) => ({ page: String(page) });

/** 日ごとの投稿の一覧の page ページ目（2 ページ目から。1 ページ目はサーバの描画が読む） */
export function loadDayPostsPage(date: string, page: number): Promise<Loaded<Page<PostSummary>>> {
  return toLoaded(() => getBrowserApiClient().api.posts.$get({ query: { date, ...pageQuery(page) } }), 'post.error.list-fetch');
}

/** 自分の投稿の一覧の page ページ目 */
export function loadMyPostsPage(page: number): Promise<Loaded<Page<MyPostSummary>>> {
  return toLoaded(() => getBrowserApiClient().api.me.posts.$get({ query: pageQuery(page) }), 'post.error.list-fetch');
}

/** お知らせの一覧の page ページ目。投稿の一覧の失敗と区別したキーにする (10.18) */
export function loadNoticesPage(page: number): Promise<Loaded<NoticesPage>> {
  return toLoaded(() => getBrowserApiClient().api.me.notices.$get({ query: pageQuery(page) }), 'error.notices');
}

/** 変更の種類ごとの写し方 */
interface MutationKeys {
  /** 5xx、通信の失敗、共通の形でない応答のキー */
  readonly failed: MessageKey;
  /** 429 で使ってよい、回数の上限のキー。ほかの 429（IP ごとの制限）は 'error.rate-limited' */
  readonly quota?: MessageKey;
  /** 400 の欄ごとの誤りのうち、応答のまま使ってよいキー。それ以外（入力の形の検査の誤り）は fallback */
  readonly fields?: FieldRules;
}

/** 欄ごとの、応答のまま使ってよいキーと、それ以外のときのキー */
type FieldRules = { readonly [F in FormField]?: { readonly allowed: readonly MessageKey[]; readonly fallback: MessageKey } };

const POST_FIELDS: FieldRules = {
  targetDate: { allowed: ['post.error.target-date'], fallback: 'post.error.target-date' },
  body: { allowed: ['post.error.body-empty', 'post.error.body-too-long'], fallback: 'post.error.body-too-long' },
  // 080 の位置の入力の誤り（陸から遠い、範囲の外、精度）。精度の誤りは位置の欄が公開精度の折りたたみに出す
  location: {
    allowed: ['location.error.far-from-land', 'location.error.out-of-range', 'location.error.precision-invalid'],
    fallback: 'location.error.out-of-range',
  },
};

const COMMENT_FIELDS: FieldRules = {
  body: { allowed: ['comment.error.body-empty', 'comment.error.body-too-long'], fallback: 'comment.error.body-too-long' },
};

const message = (messageKey: MessageKey) => ({ ok: false, kind: 'message', messageKey }) as const;

/** エラーの応答を、欄ごとのキーか 1 つの文言のキーに写す */
async function mapFailure(res: Response, keys: MutationKeys): Promise<Exclude<MutationResult<never>, { ok: true }>> {
  if (res.status >= 500) return message(keys.failed);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return message(keys.failed);
  }
  if (!isApiErrorBody(body)) return message(keys.failed);
  const { code, messageKey: rawKey, fields } = body.error;

  // 回数の上限 (11.4)。この変更の上限のキーだけをそのまま使う
  if (code === 'rate_limited') return message(keys.quota !== undefined && rawKey === keys.quota ? keys.quota : 'error.rate-limited');

  // 入力の誤り (1.7, 7.4)。フォームの欄の誤りがあれば、欄ごとのキーにする
  if (code === 'bad_request' && fields !== undefined && keys.fields !== undefined) {
    const mapped: Partial<Record<FormField, MessageKey>> = {};
    for (const field of ['targetDate', 'body', 'location'] as const) {
      const rule = keys.fields[field];
      const value = fields[field];
      if (rule === undefined || value === undefined) continue;
      mapped[field] = rule.allowed.find((key) => key === value) ?? rule.fallback;
    }
    if (Object.keys(mapped).length > 0) return { ok: false, kind: 'fields', fields: mapped };
  }

  // 権限、存在しない、状態（409）など。辞書にないキーは、この変更の失敗のキーにする
  const key = apiErrorMessageKey(body);
  return message(key === 'error.fetch' ? keys.failed : key);
}

/** 変更を送り、成功なら read の値、失敗は写したキーにする。通信の失敗は例外にしない */
async function mutate<R extends Response, T>(send: () => Promise<R>, read: (res: R) => Promise<T>, keys: MutationKeys): Promise<MutationResult<T>> {
  try {
    const res = await send();
    if (!res.ok) return await mapFailure(res, keys);
    return { ok: true, value: await read(res) };
  } catch {
    return message(keys.failed);
  }
}

const readId = async (res: JsonResponse<{ id: string }>) => {
  const { id } = await res.json();
  return { id };
};
const readNothing = async () => null;

/** 投稿を作る (1.7, 1.10, 11.4) */
export function createPost(input: PostInput): Promise<MutationResult<{ id: string }>> {
  return mutate(() => getBrowserApiClient().api.posts.$post({ json: input }), readId, {
    failed: 'post.error.save-failed',
    quota: 'post.error.quota',
    fields: POST_FIELDS,
  });
}

/** 投稿を編集する (2.8) */
export function updatePost(id: string, input: PostInput): Promise<MutationResult<{ id: string }>> {
  return mutate(() => getBrowserApiClient().api.posts[':id'].$put({ param: { id }, json: input }), readId, {
    failed: 'post.error.update-failed',
    quota: 'post.error.quota',
    fields: POST_FIELDS,
  });
}

/** 投稿を削除する (3.9) */
export function deletePost(id: string): Promise<MutationResult<null>> {
  return mutate(() => getBrowserApiClient().api.posts[':id'].$delete({ param: { id } }), readNothing, { failed: 'post.error.delete-failed' });
}

/** コメントを書く。返信なら parentId に返信先のコメントの id (7.4, 7.14, 11.4) */
export function addComment(postId: string, body: string, parentId: string | null): Promise<MutationResult<{ id: string }>> {
  return mutate(() => getBrowserApiClient().api.posts[':id'].comments.$post({ param: { id: postId }, json: { body, parentId } }), readId, {
    failed: 'comment.error.save-failed',
    quota: 'comment.error.quota',
    fields: COMMENT_FIELDS,
  });
}

/** 自分のコメントを削除する */
export function deleteComment(id: string): Promise<MutationResult<null>> {
  return mutate(() => getBrowserApiClient().api.comments[':id'].$delete({ param: { id } }), readNothing, {
    failed: 'comment.error.delete-failed',
  });
}

/** お知らせ 1 件を既読にする (10.10) */
export function markNoticeRead(id: string): Promise<MutationResult<null>> {
  return mutate(() => getBrowserApiClient().api.me.notices[':id'].read.$post({ param: { id } }), readNothing, {
    failed: 'notice.mark-all-read-failed',
  });
}

/** 自分のお知らせをすべて既読にする (10.12) */
export function markAllNoticesRead(): Promise<MutationResult<null>> {
  return mutate(() => getBrowserApiClient().api.me.notices['read-all'].$post(), readNothing, { failed: 'notice.mark-all-read-failed' });
}
