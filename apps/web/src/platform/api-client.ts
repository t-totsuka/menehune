// API を呼ぶ型付きのクライアント（design.md の「ApiClient」）。API のアプリの型（AppType）だけを
// import type で読み、応答の形が合わなければ型検査が失敗する (2.4)。
// このファイルは Client の部品からも読むので、サーバでしか使えないもの（next/headers、環境変数の検査）を
// 読み込まない。サーバ用のクライアントは api-client-server.ts
import type { AppType } from '@menehune/api/app';
import { hc } from 'hono/client';

export type ApiClient = ReturnType<typeof hc<AppType>>;

/** ブラウザ用：同じ origin の /api へ送る（Next.js の rewrites が API に転送する） */
export function getBrowserApiClient(): ApiClient {
  return hc<AppType>(globalThis.location.origin);
}
