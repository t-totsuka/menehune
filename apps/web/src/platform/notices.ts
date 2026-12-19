// 差し込み口：お知らせの未読の件数（design.md の「ViewerSeam」、7.7）。型と関数の名前は platform-foundation の
// 契約で、readUnreadCount の中身は posts-comments が作る（070 の design.md「NoticesSeam」、10.6、10.7、10.19）。
// getServerApiClient が next/headers を読むので、Server の部品からだけ使う
import { getMember } from './member';
import { getServerApiClient } from './api-client-server';
import { withFallback } from './seam';
import type { Viewer } from './viewer';

/** 件数の窓口の呼び出しを打ち切るまでの時間。ヘッダーの描画はこれだけ待って進む */
export const NOTICES_TIMEOUT_MS = 1500;

/** GET /api/me/notices/unread を読む。受け取りがオフなら null。失敗と打ち切りは例外を投げる */
async function fetchUnreadCount(): Promise<number | null> {
  const client = await getServerApiClient();
  const res = await client.api.me.notices.unread.$get(undefined, {
    init: { signal: AbortSignal.timeout(NOTICES_TIMEOUT_MS) },
  });
  if (!res.ok) throw new Error(`GET /api/me/notices/unread failed with status ${res.status}`);
  const { count } = (await res.json()) as { count: unknown };
  if (count === null) return null;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
    throw new Error('GET /api/me/notices/unread returned an unexpected count');
  }
  return count;
}

/**
 * null はお知らせのリンクを出さないこと（未ログイン、受け取りがオフ）(10.7)。
 * 会員の設定は getMember（同じ要求の cache）から読む。件数を読めなければ 0 にし、件数のない「お知らせ」を出す (10.19)
 */
async function readUnreadCount(viewer: Viewer): Promise<number | null> {
  if (viewer.kind === 'guest') return null;
  const member = await getMember();
  if (member === null || !member.settings.replyNotices) return null;
  try {
    return await fetchUnreadCount();
  } catch (err) {
    console.error('[seam] getUnreadNoticeCount could not read the count; showing the link without it', err);
    return 0;
  }
}

/** null はお知らせのリンクを出さないこと。例外を投げず、会員の読み取りに失敗したら null を返す */
export function getUnreadNoticeCount(viewer: Viewer): Promise<number | null> {
  return withFallback('getUnreadNoticeCount', () => readUnreadCount(viewer), null);
}
