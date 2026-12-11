// 差し込み口：お知らせの未読の件数（design.md の「ViewerSeam」、7.7）。型と関数の名前は platform-foundation の
// 契約で、readUnreadCount の中身は posts-comments が引き継ぐ。viewer.ts の型だけを読む
import { withFallback } from './seam';
import type { Viewer } from './viewer';

/** 本 spec の実装は常に null（お知らせの機能がない） */
async function readUnreadCount(viewer: Viewer): Promise<number | null> {
  void viewer; // 既定の実装では使わない。posts-comments が、この利用者の未読の件数を数えるのに使う
  return null;
}

/** null はお知らせの機能がないこと（リンクを出さない）。例外を投げず、失敗したら null を返す */
export function getUnreadNoticeCount(viewer: Viewer): Promise<number | null> {
  return withFallback('getUnreadNoticeCount', () => readUnreadCount(viewer), null);
}
