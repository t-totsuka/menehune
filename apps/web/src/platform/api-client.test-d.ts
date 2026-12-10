// 型テスト (2.4)：API の応答の形と Web での使い方が合わないと、型検査（pnpm typecheck）が失敗する。
// このファイルは実行しない。tsc が検査する
import type { ApiClient } from './api-client';

export async function readHealth(client: ApiClient): Promise<string> {
  const res = await client.api.health.$get();
  if (res.status === 200) {
    const body = await res.json();
    // @ts-expect-error 稼働の確認の応答に uptime はない
    void body.uptime;
    return `${body.status}/${body.db}`;
  }
  const body = await res.json();
  // @ts-expect-error エラーの応答は共通の形で、status はない
  void body.status;
  return body.error.messageKey;
}

export async function readMissingRoute(client: ApiClient): Promise<void> {
  // @ts-expect-error API にない窓口は呼べない
  await client.api.nothing.$get();
}
