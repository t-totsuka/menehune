// PostsLoaders（design.md「PostsLoaders」）：サーバの描画での読み取り (4.5, 5.7, 6.9, 9.11, 10.18)。
// getServerApiClient が受けた要求の Cookie を API に渡す。next/headers と環境変数を読むので、
// Server の部品からだけ使う（Client の部品は、型だけを import type で読むか、client-api.ts を使う）
import type { Loaded, Page } from '../../components/pager/types';
import { getServerApiClient } from '../../platform/api-client-server';
import { readApiErrorMessageKey } from '../../platform/api-error';
import { cache } from 'react';
import { toLoaded, type MyPostSummary, type NoticesPage, type PostDetail, type PostSummary } from './client-api';

export type { Loaded, Page } from '../../components/pager/types';
export type { MyPostSummary, NoticeView, NoticesPage, PostDetail, PostSummary } from './client-api';

/**
 * 投稿の詳細。generateMetadata とページの本体で同じ結果を使う（React の cache で、要求ごとに 1 回だけ読む）(5.7)。
 * null は存在しない投稿（404）。会員だけに公開の投稿は、未ログインなら状態だけのデータになる (4.5)。
 * ほかの失敗は readApiErrorMessageKey のキー（5xx は 'error.server'、429 は 'error.rate-limited'、
 * 通信の失敗と共通の形でない応答は 'error.fetch'）
 */
export const loadPostDetail = cache(async (id: string): Promise<Loaded<PostDetail> | null> => {
  try {
    const client = await getServerApiClient();
    const res = await client.api.posts[':id'].$get({ param: { id } });
    // エラーの応答は型に現れない（ApiError を投げて返す）ので、数として比べる
    const status: number = res.status;
    if (status === 404) return null;
    if (!res.ok) return { ok: false, messageKey: await readApiErrorMessageKey(res) };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, messageKey: 'error.fetch' };
  }
});

/** 新しい投稿（トップ）。失敗は投稿の一覧の取得の失敗 (6.9) */
export async function loadRecentPosts(): Promise<Loaded<readonly PostSummary[]>> {
  const result = await toLoaded(async () => (await getServerApiClient()).api.posts.recent.$get(), 'post.error.list-fetch');
  return result.ok ? { ok: true, data: result.data.posts } : result;
}

/** 対象日の投稿の 1 ページ目（日の詳細）。失敗は投稿の一覧の取得の失敗 (6.9) */
export function loadDayPosts(date: string): Promise<Loaded<Page<PostSummary>>> {
  return toLoaded(async () => (await getServerApiClient()).api.posts.$get({ query: { date } }), 'post.error.list-fetch');
}

/** 自分の投稿の 1 ページ目。失敗は投稿の一覧の取得の失敗で、お知らせの節は続ける (9.11) */
export function loadMyPosts(): Promise<Loaded<Page<MyPostSummary>>> {
  return toLoaded(async () => (await getServerApiClient()).api.me.posts.$get({ query: {} }), 'post.error.list-fetch');
}

/** お知らせの 1 ページ目。失敗は投稿の一覧と区別したキー (10.18) */
export function loadNotices(): Promise<Loaded<NoticesPage>> {
  return toLoaded(async () => (await getServerApiClient()).api.me.notices.$get({ query: {} }), 'error.notices');
}
