// サーバ用の API のクライアント（design.md の「ApiClient」）。next/headers と環境変数を読むので、
// Server の部品と Server Action からだけ使う（Client の部品から読むと、Next.js の build が止める）
import { hc } from 'hono/client';
import { headers } from 'next/headers';
import { loadWebEnv } from '../env';
import type { ApiClient } from './api-client';
import type { AppType } from '@menehune/api/app';

/**
 * API_INTERNAL_URL へ直接送る。受けた要求の X-Forwarded-For（Next.js が、なければ接続元のアドレスを
 * 入れる）をそのまま渡し、API が信頼する転送元の規則で利用者の IP を決める
 */
export async function getServerApiClient(): Promise<ApiClient> {
  const forwardedFor = (await headers()).get('x-forwarded-for');
  return hc<AppType>(loadWebEnv().API_INTERNAL_URL, forwardedFor ? { headers: { 'x-forwarded-for': forwardedFor } } : {});
}
