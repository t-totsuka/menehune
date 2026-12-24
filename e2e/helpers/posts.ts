// 投稿とコメントの E2E の下ごしらえ（070 の 6.1）。会員のブラウザのコンテキストの Cookie で、投稿とコメントの
// 窓口を直接呼ぶ（画面の操作を確かめないところで、件数の多い準備を速くするため）。変更の窓口は Origin の検査
// （sameOriginGuard）を通すため、E2E のベースの URL の origin を Origin に付けて送る（helpers/auth.ts と同じ）
import { expect, type BrowserContext } from '@playwright/test';

function origin(): string {
  const value = process.env['E2E_BASE_URL'];
  if (!value) throw new Error('E2E_BASE_URL is required');
  return new URL(value).origin;
}

/**
 * 区域の fixture（packages/db/geo/fixtures。Compose の migrate が GEO_FIXTURE=enabled で入れる）の中の、E2E で使う地点。
 * minamimaki：長野県南牧村（20305）の形の中ほど（packages/db/scripts/geo-fixture.ts の GEO_FIXTURE_POINTS.minamimaki の近く）。
 * 実データの区域でも南牧村に入る
 */
export const E2E_GEO_POINTS = {
  minamimaki: { latitude: 35.95, longitude: 138.51 },
} as const;

/** 投稿の位置の入力（POST /api/posts の location）。precision は公開精度の段階 */
export interface PostLocationInput {
  readonly latitude: number;
  readonly longitude: number;
  readonly precision: 'exact' | 'fuzzed-1km' | 'municipality' | 'prefecture' | 'country';
}

/** 投稿を作り、id を返す（POST /api/posts）。location を渡すと位置つきの投稿にする（080） */
export async function createPostViaApi(
  context: BrowserContext,
  input: { targetDate: string; body: string; guestVisible: boolean; location?: PostLocationInput },
): Promise<string> {
  const response = await context.request.post('/api/posts', { headers: { origin: origin() }, data: input });
  expect(response.status(), `create post failed: ${await response.text()}`).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** コメント（parentId を渡すと返信）を作り、id を返す（POST /api/posts/:id/comments） */
export async function createCommentViaApi(
  context: BrowserContext,
  postId: string,
  body: string,
  parentId: string | null = null,
): Promise<string> {
  const response = await context.request.post(`/api/posts/${postId}/comments`, {
    headers: { origin: origin() },
    data: { body, parentId },
  });
  expect(response.status(), `create comment failed: ${await response.text()}`).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** その日付の投稿の件数（GET /api/posts?date=。このコンテキストの利用者に見える投稿だけ） */
async function countPostsOn(context: BrowserContext, date: string): Promise<number> {
  const response = await context.request.get(`/api/posts?date=${date}`);
  expect(response.status()).toBe(200);
  return ((await response.json()) as { total: number }).total;
}

/** 日本時間の今日の年 */
function jstYear(): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tokyo', year: 'numeric' }).format(new Date()));
}

/**
 * 翌年の日付を 1 つ選ぶ。実行ごとに別の日付になるよう乱数で選び、前の実行やほかのテストの投稿がない日付にする
 * （件数を確かめるテストが、ほかの投稿に影響されないため）。会員のコンテキストで数える（会員だけの投稿も数える）
 */
export async function pickEmptyDateNextYear(context: BrowserContext): Promise<string> {
  const year = jstYear() + 1;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const start = Date.UTC(year, 0, 1);
    const days = (Date.UTC(year + 1, 0, 1) - start) / 86_400_000;
    const date = new Date(start + Math.floor(Math.random() * days) * 86_400_000).toISOString().slice(0, 10);
    if ((await countPostsOn(context, date)) === 0) return date;
  }
  throw new Error(`no empty date found in ${year}`);
}
