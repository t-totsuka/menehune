// MemberHttp（design.md「MemberHttp」）：会員の読み取り、会員と管理者の制限、他のサイトからの変更の拒否
// （3.5、3.6、8.8、9.5、9.6）
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import type { AuthService, SessionRead } from '../auth/better-auth';
import type { Member, MemberStore } from '../auth/members';
import { memberMiddleware, requireAdmin, requireMember, sameOriginGuard, type MemberEnv } from './member';

const WEB = 'https://menehune.example';
const TRUSTED = [WEB, 'http://localhost:3000'];

const general: Member = {
  id: '11111111-1111-4111-8111-111111111111',
  displayName: '星の会員',
  isAdmin: false,
  locale: 'ja',
  settings: { defaultGuestVisible: false, defaultLocationPrecision: 'prefecture', replyNotices: false },
};
const admin: Member = { ...general, id: '22222222-2222-4222-8222-222222222222', displayName: '運営', isAdmin: true };

/** 偽の AuthService と MemberStore。Cookie の値 `s=<userId>` を有効なセッションとして読む */
function fakes(members: readonly Member[]) {
  const readSession = vi.fn(async (headers: Headers): Promise<SessionRead> => {
    const userId = /(?:^|;\s*)s=([^;]+)/.exec(headers.get('cookie') ?? '')?.[1];
    return userId === undefined ? { kind: 'none' } : { kind: 'active', userId, setCookie: [] };
  });
  const auth: AuthService = {
    handle: async () => new Response(null, { status: 404 }),
    readSession,
    clearSessionCookie: () => '',
    testLoginEnabled: false,
  };
  const find = vi.fn(async (userId: string) => members.find((m) => m.id === userId) ?? null);
  const store: MemberStore = {
    find,
    saveSettings: async () => null,
    saveLocale: async () => false,
    withdraw: async () => {},
  };
  return { auth, store, readSession, find };
}

/** 会員の文脈を返す窓口と、会員向け、管理者向けの変更の窓口を持つ小さなアプリ */
function app(members: readonly Member[] = [general, admin]) {
  const f = fakes(members);
  const changed: string[] = [];
  const instance = new Hono<MemberEnv>()
    .use(memberMiddleware({ auth: f.auth, members: f.store }))
    .get('/me', (c) => c.json({ member: c.var.member }))
    .post('/settings', sameOriginGuard(TRUSTED), requireMember, (c) => {
      changed.push(`settings:${c.var.member?.id}`);
      return c.json({ ok: true });
    })
    .delete('/admin/thing', sameOriginGuard(TRUSTED), requireAdmin, (c) => {
      changed.push(`admin:${c.var.member?.id}`);
      return c.json({ ok: true });
    });
  return { instance, changed, ...f };
}

const cookie = (member: Member) => ({ Cookie: `s=${member.id}` });
const json = { 'Content-Type': 'application/json' };
const post = (headers: Record<string, string>) => ({ method: 'POST', headers, body: JSON.stringify({ displayName: 'x' }) });

describe('memberMiddleware', () => {
  it('セッションの会員を文脈に置き、設定の値も読める（8.8）', async () => {
    const { instance, readSession } = app();
    const res = await instance.request('/me', { headers: cookie(general) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ member: general });
    const again = (await (await instance.request('/me', { headers: cookie(general) })).json()) as { member: Member };
    expect(again.member.settings).toEqual({ defaultGuestVisible: false, defaultLocationPrecision: 'prefecture', replyNotices: false });
    // 期限は延ばさない
    expect(readSession).toHaveBeenCalledWith(expect.any(Headers), { refresh: false });
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('セッションがなければ null（未ログイン）', async () => {
    const { instance, find } = app();
    expect(await (await instance.request('/me')).json()).toEqual({ member: null });
    expect(find).not.toHaveBeenCalled();
  });

  it('セッションはあるが会員の行がない（終わった、偽のセッション）なら null（3.6）', async () => {
    const { instance } = app([]);
    expect(await (await instance.request('/me', { headers: cookie(general) })).json()).toEqual({ member: null });
  });

  it('セッションの読み取りが投げたら、そのまま投げる（500 にするのは errorHandler）', async () => {
    const { instance, readSession } = app();
    readSession.mockRejectedValueOnce(new Error('db down'));
    instance.onError((err, c) => c.json({ message: err.message }, 500));
    const res = await instance.request('/me', { headers: cookie(general) });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ message: 'db down' });
  });
});

describe('requireMember', () => {
  it('未ログインの変更の要求は 401 unauthorized で、窓口を呼ばない（9.5）', async () => {
    const { instance, changed } = app();
    const res = await instance.request('/settings', post({ ...json, Origin: WEB }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: 'unauthorized', messageKey: 'error.login-required' } });
    expect(changed).toEqual([]);
  });

  it('無効なセッションの変更の要求も 401（3.6）', async () => {
    const { instance, changed } = app([]);
    const res = await instance.request('/settings', post({ ...json, Origin: WEB, ...cookie(general) }));
    expect(res.status).toBe(401);
    expect(changed).toEqual([]);
  });

  it('会員の要求は通る', async () => {
    const { instance, changed } = app();
    const res = await instance.request('/settings', post({ ...json, Origin: WEB, ...cookie(general) }));
    expect(res.status).toBe(200);
    expect(changed).toEqual([`settings:${general.id}`]);
  });

  it('memberMiddleware を通っていなくても未ログインとして 401', async () => {
    const res = await new Hono<MemberEnv>().post('/x', requireMember, (c) => c.text('ok')).request('/x', { method: 'POST' });
    expect(res.status).toBe(401);
  });
});

describe('requireAdmin', () => {
  it('一般の会員の管理者向けの要求は 403 forbidden で、窓口を呼ばない（9.6）', async () => {
    const { instance, changed } = app();
    const res = await instance.request('/admin/thing', { method: 'DELETE', headers: { Origin: WEB, ...cookie(general) } });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: { code: 'forbidden', messageKey: 'error.no-permission' } });
    expect(changed).toEqual([]);
  });

  it('未ログインは 401', async () => {
    const { instance, changed } = app();
    const res = await instance.request('/admin/thing', { method: 'DELETE', headers: { Origin: WEB } });
    expect(res.status).toBe(401);
    expect(changed).toEqual([]);
  });

  it('管理者は通る', async () => {
    const { instance, changed } = app();
    const res = await instance.request('/admin/thing', { method: 'DELETE', headers: { Origin: WEB, ...cookie(admin) } });
    expect(res.status).toBe(200);
    expect(changed).toEqual([`admin:${admin.id}`]);
  });
});

describe('sameOriginGuard', () => {
  it('Origin のない JSON の要求は、ログインしていても 403 forbidden で、窓口を呼ばない（3.5）', async () => {
    const { instance, changed } = app();
    const res = await instance.request('/settings', post({ ...json, ...cookie(general) }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: { code: 'forbidden', messageKey: 'error.no-permission' } });
    expect(changed).toEqual([]);
  });

  it('他の origin の要求は、Content-Type によらず 403（3.5）', async () => {
    const { instance, changed } = app();
    for (const contentType of ['application/json', 'application/x-www-form-urlencoded', 'text/plain', 'multipart/form-data; boundary=x']) {
      for (const origin of ['https://evil.example', 'null', 'https://menehune.example.evil.example', 'http://menehune.example', 'https://menehune.example:8443', 'not an origin']) {
        const res = await instance.request('/settings', post({ 'Content-Type': contentType, Origin: origin, ...cookie(general) }));
        expect(res.status, `${contentType} ${origin}`).toBe(403);
      }
    }
    expect(changed).toEqual([]);
  });

  it('許す origin は、大文字、既定のポート、末尾の / の違いがあっても通る', async () => {
    const { instance, changed } = app();
    for (const origin of [WEB, 'HTTPS://Menehune.Example', 'https://menehune.example:443', 'https://menehune.example/', 'http://localhost:3000']) {
      const res = await instance.request('/settings', post({ ...json, Origin: origin, ...cookie(general) }));
      expect(res.status, origin).toBe(200);
    }
    expect(changed).toHaveLength(5);
  });

  it('GET、HEAD、OPTIONS は Origin を問わない', async () => {
    const guarded = new Hono().on(['GET', 'HEAD', 'OPTIONS'], '/x', sameOriginGuard(TRUSTED), (c) => c.text('ok'));
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect((await guarded.request('/x', { method, headers: { Origin: 'https://evil.example' } })).status, method).toBe(200);
      expect((await guarded.request('/x', { method })).status, method).toBe(200);
    }
  });

  it('PUT、PATCH、DELETE も検査する', async () => {
    const guarded = new Hono().on(['PUT', 'PATCH', 'DELETE'], '/x', sameOriginGuard(TRUSTED), (c) => c.text('ok'));
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      expect((await guarded.request('/x', { method })).status, method).toBe(403);
      expect((await guarded.request('/x', { method, headers: { Origin: WEB } })).status, method).toBe(200);
    }
  });

  it('どの道にも掛けられる（2.6 で /api/auth/* にも掛ける）', async () => {
    const guarded = new Hono().use('/api/auth/*', sameOriginGuard(TRUSTED)).post('/api/auth/sign-in/social', (c) => c.text('ok'));
    expect((await guarded.request('/api/auth/sign-in/social', { method: 'POST' })).status).toBe(403);
    expect((await guarded.request('/api/auth/sign-in/social', { method: 'POST', headers: { Origin: WEB } })).status).toBe(200);
  });

  it('許す origin の一覧に origin でない値があれば、作るときに投げる', () => {
    expect(() => sameOriginGuard(['https://menehune.example/path'])).toThrow();
  });
});
