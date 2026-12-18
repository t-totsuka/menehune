// 会員の読み取り（design.md「MemberSeam」、2.6、5.1–5.4、5.7）。サーバの描画で、受けた要求の Cookie を付けて
// API の /api/me を読む。getServerApiClient が next/headers と環境変数を読むので、Server の部品と
// Server Action からだけ使う（Client の部品から読むと、Next.js の build が止める）
import { SESSION_COOKIE_NAMES } from '@menehune/shared';
import type { InferResponseType } from 'hono/client';
import { cookies } from 'next/headers';
import { cache } from 'react';
import type { ApiClient } from './api-client';
import { getServerApiClient } from './api-client-server';

/** GET /api/me の会員（API と同じ形が型で保証される） */
export type MeView = NonNullable<InferResponseType<ApiClient['api']['me']['$get'], 200>['member']>;

/** API の呼び出しを打ち切るまでの時間。API が応答しなくても、ページの描画はこれだけ待って進む（9.8） */
export const MEMBER_TIMEOUT_MS = 2000;

async function hasSessionCookie(): Promise<boolean> {
  const jar = await cookies();
  return SESSION_COOKIE_NAMES.some((name) => jar.get(name) !== undefined);
}

/**
 * 要求ごとに 1 回だけ API を呼ぶ（React の cache）。セッションの Cookie がなければ API を呼ばずに null
 * （未ログインの利用者の描画では API を呼ばない）。呼び出しは 2 秒で打ち切る。
 * 失敗と打ち切りは例外のまま投げる（差し込み口の getViewer は未ログインにし、設定の画面はエラーの画面にする）
 */
export const getMember = cache(async (): Promise<MeView | null> => {
  if (!(await hasSessionCookie())) return null;
  const client = await getServerApiClient();
  const res = await client.api.me.$get(undefined, { init: { signal: AbortSignal.timeout(MEMBER_TIMEOUT_MS) } });
  if (!res.ok) throw new Error(`GET /api/me failed with status ${res.status}`);
  const body = await res.json();
  return body.member;
});
