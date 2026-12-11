// 差し込み口：ログイン状態（design.md の「ViewerSeam」、7.4–7.6）。型と関数の名前は platform-foundation の
// 契約で、readViewer の中身は auth-users が引き継ぐ。getViewer は例外を投げず、失敗したら未ログインを返す
import { withFallback } from './seam';

export type Viewer = { kind: 'guest' } | { kind: 'member'; displayName: string; isAdmin: boolean };

const GUEST: Viewer = { kind: 'guest' };

/** 本 spec の実装は常に未ログイン */
async function readViewer(): Promise<Viewer> {
  return GUEST;
}

export function getViewer(): Promise<Viewer> {
  return withFallback('getViewer', readViewer, GUEST);
}
