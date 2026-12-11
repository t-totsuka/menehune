import { describe, expect, it } from 'vitest';
import { getUnreadNoticeCount } from './notices';
import { getViewer } from './viewer';

describe('差し込み口の既定の実装', () => {
  it('getViewer は常に未ログイン（auth-users が引き継ぐ）', async () => {
    expect(await getViewer()).toEqual({ kind: 'guest' });
  });

  it('getUnreadNoticeCount は常に「機能なし」の null（posts-comments が引き継ぐ）', async () => {
    expect(await getUnreadNoticeCount({ kind: 'member', displayName: 'Hoku', isAdmin: false })).toBeNull();
  });
});
