import { afterEach, describe, expect, it, vi } from 'vitest';

// getMember を差し替えて、ログイン状態の差し込み口の中身を確かめる（5.1–5.4、5.7）
const seam = vi.hoisted(() => ({ read: async (): Promise<unknown> => null }));
vi.mock('./member', () => ({ getMember: () => seam.read() }));

const { getUnreadNoticeCount } = await import('./notices');
const { getViewer } = await import('./viewer');

const MEMBER = {
  displayName: 'ほくと',
  isAdmin: true,
  locale: 'ja',
  settings: { defaultGuestVisible: true, defaultLocationPrecision: 'municipality', replyNotices: true },
};

afterEach(() => {
  seam.read = async () => null;
  vi.restoreAllMocks();
});

describe('getViewer', () => {
  it('会員がいなければ未ログイン', async () => {
    expect(await getViewer()).toEqual({ kind: 'guest' });
  });

  it('会員なら表示名と管理者かどうかだけを渡す', async () => {
    seam.read = async () => MEMBER;
    expect(await getViewer()).toEqual({ kind: 'member', displayName: 'ほくと', isAdmin: true });
  });

  it('読み取りの失敗と打ち切りは、未ログインにする (5.7)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    seam.read = async () => Promise.reject(new DOMException('timed out', 'TimeoutError'));
    expect(await getViewer()).toEqual({ kind: 'guest' });
  });
});

describe('お知らせの差し込み口', () => {
  it('getUnreadNoticeCount は、会員を読めなければ（セッションが終わった）リンクを出さない null（件数は notices.test.ts）', async () => {
    expect(await getUnreadNoticeCount({ kind: 'member', displayName: 'Hoku', isAdmin: false })).toBeNull();
  });
});
