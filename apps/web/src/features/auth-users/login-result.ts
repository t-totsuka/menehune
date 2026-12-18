// ログインの結果の表示（design.md の「LoginView」の LoginResult、1.6、1.7）。サーバの部品（app/login/page.tsx）が
// クエリから決めるので、'use client' の部品とは別のファイルに置く（Client の関数はサーバから呼べない）

/** error=access_denied は取り消し（1.6）、ほかの error は失敗（1.7） */
export type LoginResult = 'canceled' | 'failed' | null;

/** クエリの error を結果の表示にする。同じ名前が複数あれば最初の値で決める */
export function loginResultFromError(error: string | string[] | undefined): LoginResult {
  const value = Array.isArray(error) ? error[0] : error;
  if (value === undefined) return null;
  return value === 'access_denied' ? 'canceled' : 'failed';
}
