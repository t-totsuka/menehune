// API を呼ぶ型付きのクライアント（design.md の「ApiClient」）。API のアプリの型（AppType）だけを
// import type で読み、応答の形が合わなければ型検査が失敗する (2.4)
import type { AppType } from '@menehune/api/app';
import { hc } from 'hono/client';
import { loadWebEnv } from '../env';

export type ApiClient = ReturnType<typeof hc<AppType>>;

/**
 * サーバ用：API_INTERNAL_URL へ直接送る。受けた要求の X-Forwarded-For（Next.js が、なければ
 * 接続元のアドレスを入れる）をそのまま渡し、API が信頼する転送元の規則で利用者の IP を決める
 */
export async function getServerApiClient(): Promise<ApiClient> {
  // next/headers はサーバでしか読めない。ブラウザ用のクライアントと同じファイルに置くため、
  // 呼ぶときに読み込む
  const { headers } = await import('next/headers');
  const forwardedFor = (await headers()).get('x-forwarded-for');
  return hc<AppType>(loadWebEnv().API_INTERNAL_URL, forwardedFor ? { headers: { 'x-forwarded-for': forwardedFor } } : {});
}

/** ブラウザ用：同じ origin の /api へ送る（Next.js の rewrites が API に転送する） */
export function getBrowserApiClient(): ApiClient {
  return hc<AppType>(globalThis.location.origin);
}
