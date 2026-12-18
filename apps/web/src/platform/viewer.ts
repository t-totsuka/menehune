// 差し込み口：ログイン状態（design.md の「ViewerSeam」、7.4–7.6）。型と関数の名前は platform-foundation の
// 契約で、readViewer の中身は auth-users が作る（design.md「MemberSeam」）。getViewer は例外を投げず、
// 失敗と打ち切りは未ログインを返す (5.7)
import { getMember } from './member';
import { withFallback } from './seam';

export type Viewer = { kind: 'guest' } | { kind: 'member'; displayName: string; isAdmin: boolean };

const GUEST: Viewer = { kind: 'guest' };

/** 会員なら表示名と管理者かどうかだけを渡す。セッションがない・終わった・偽なら未ログイン (5.1–5.4) */
async function readViewer(): Promise<Viewer> {
  const member = await getMember();
  return member === null ? GUEST : { kind: 'member', displayName: member.displayName, isAdmin: member.isAdmin };
}

export function getViewer(): Promise<Viewer> {
  return withFallback('getViewer', readViewer, GUEST);
}
