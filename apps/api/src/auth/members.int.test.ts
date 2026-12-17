// MemberStore（design.md「MemberStore」）を一時の DB で確かめる。
// 管理者の一覧で isAdmin が要求のたびに決まること（9.1、9.2、9.3）、読み取りに sub を含めないこと（2.6）、
// 設定と言語の保存、退会でアカウントとすべてのセッションが消えること（10.3、10.6）、
// 失敗する退会の処理で何も消えないこと（10.4、10.5 の接点、10.9）
import { fileURLToPath } from 'node:url';
import { accounts, createDb, eq, runMigrations, sessions, users, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger } from '../http/logger';
import { createMemberStore, type WithdrawalStep } from './members';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

let serial = 0;

/** 会員、Google のアカウント、セッションを sessionCount 個作る（ログインのあとと同じ形） */
async function createMember(options: { sub?: string; name?: string; sessionCount?: number } = {}) {
  serial += 1;
  const sub = options.sub ?? `google-sub-member-${serial}`;
  const [user] = await handle.db
    .insert(users)
    .values({ name: options.name ?? `会員${serial}`, email: `${crypto.randomUUID()}@member.invalid` })
    .returning();
  if (!user) throw new Error('user not created');
  await handle.db.insert(accounts).values({ accountId: sub, providerId: 'google', userId: user.id });
  for (let i = 0; i < (options.sessionCount ?? 1); i += 1) {
    await handle.db.insert(sessions).values({ token: crypto.randomUUID(), expiresAt: new Date(Date.now() + 86_400_000), userId: user.id });
  }
  return { id: user.id, sub };
}

async function rowsOf(userId: string) {
  const [u, a, s] = await Promise.all([
    handle.db.select().from(users).where(eq(users.id, userId)),
    handle.db.select().from(accounts).where(eq(accounts.userId, userId)),
    handle.db.select().from(sessions).where(eq(sessions.userId, userId)),
  ]);
  return { users: u.length, accounts: a.length, sessions: s.length };
}

function silentLogger(lines: string[] = []) {
  return createLogger((line) => lines.push(line));
}

describe('find', () => {
  it('reads the member with defaults and without the Google sub (2.6, 9.1)', async () => {
    const { id, sub } = await createMember({ name: '星を見る人' });
    const store = createMemberStore(handle.db, { adminSubs: new Set(), withdrawalSteps: [], logger: silentLogger() });

    const member = await store.find(id);
    expect(member).toEqual({
      id,
      displayName: '星を見る人',
      isAdmin: false,
      locale: 'ja',
      settings: { defaultGuestVisible: true, defaultLocationPrecision: 'municipality', replyNotices: true },
    });
    expect(JSON.stringify(member)).not.toContain(sub);
  });

  it('decides isAdmin from the admin list on every read (9.2, 9.3)', async () => {
    const { id, sub } = await createMember();
    const adminSubs = new Set<string>([sub]);
    const store = createMemberStore(handle.db, { adminSubs, withdrawalSteps: [], logger: silentLogger() });

    const admin = await store.find(id);
    expect(admin?.isAdmin).toBe(true);
    expect(JSON.stringify(admin)).not.toContain(sub);

    // 一覧から外すと、次の読み取りで一般の会員になる
    adminSubs.delete(sub);
    expect((await store.find(id))?.isAdmin).toBe(false);
  });

  it('does not treat a sub of another provider as admin', async () => {
    const { id } = await createMember({ sub: 'google-sub-real-admin-check' });
    await handle.db.insert(accounts).values({ accountId: 'other-provider-sub', providerId: 'github', userId: id });
    const store = createMemberStore(handle.db, { adminSubs: new Set(['other-provider-sub']), withdrawalSteps: [], logger: silentLogger() });
    expect((await store.find(id))?.isAdmin).toBe(false);
  });

  it('returns null when there is no member row', async () => {
    const store = createMemberStore(handle.db, { adminSubs: new Set(), withdrawalSteps: [], logger: silentLogger() });
    expect(await store.find(crypto.randomUUID())).toBeNull();
  });
});

describe('saveSettings and saveLocale', () => {
  it('saves the display name and the three defaults of the member only', async () => {
    const { id } = await createMember({ name: '前の名前' });
    const other = await createMember({ name: '別の会員' });
    const store = createMemberStore(handle.db, { adminSubs: new Set(), withdrawalSteps: [], logger: silentLogger() });

    const saved = await store.saveSettings(id, {
      displayName: '新しい名前',
      defaultGuestVisible: false,
      defaultLocationPrecision: 'prefecture',
      replyNotices: false,
    });
    expect(saved).toEqual({
      id,
      displayName: '新しい名前',
      isAdmin: false,
      locale: 'ja',
      settings: { defaultGuestVisible: false, defaultLocationPrecision: 'prefecture', replyNotices: false },
    });
    expect(await store.find(id)).toEqual(saved);
    expect((await store.find(other.id))?.displayName).toBe('別の会員');
  });

  it('saves the locale', async () => {
    const { id } = await createMember();
    const store = createMemberStore(handle.db, { adminSubs: new Set(), withdrawalSteps: [], logger: silentLogger() });
    expect(await store.saveLocale(id, 'en')).toBe(true);
    expect((await store.find(id))?.locale).toBe('en');
  });

  it('returns none when there is no member row', async () => {
    const store = createMemberStore(handle.db, { adminSubs: new Set(), withdrawalSteps: [], logger: silentLogger() });
    const missing = crypto.randomUUID();
    expect(
      await store.saveSettings(missing, { displayName: 'x', defaultGuestVisible: true, defaultLocationPrecision: 'exact', replyNotices: true }),
    ).toBeNull();
    expect(await store.saveLocale(missing, 'en')).toBe(false);
  });
});

describe('withdraw', () => {
  it('deletes the member, the account and every session, and logs the member id only (10.3, 10.6)', async () => {
    const { id, sub } = await createMember({ name: '退会する会員', sessionCount: 3 });
    const other = await createMember({ sessionCount: 2 });
    const calls: string[] = [];
    const step: WithdrawalStep = async (tx, memberId) => {
      // トランザクションの中で、まだ会員の行が見える
      const rows = await tx.select().from(users).where(eq(users.id, memberId));
      calls.push(`${memberId}:${rows.length}`);
    };
    const lines: string[] = [];
    const store = createMemberStore(handle.db, { adminSubs: new Set(), withdrawalSteps: [step, step], logger: silentLogger(lines) });

    expect(await rowsOf(id)).toEqual({ users: 1, accounts: 1, sessions: 3 });
    await store.withdraw(id);

    expect(calls).toEqual([`${id}:1`, `${id}:1`]);
    expect(await rowsOf(id)).toEqual({ users: 0, accounts: 0, sessions: 0 });
    expect(await store.find(id)).toBeNull();
    // ほかの会員は残る
    expect(await rowsOf(other.id)).toEqual({ users: 1, accounts: 1, sessions: 2 });

    const log = lines.join('\n');
    expect(log).toContain(id);
    expect(log).not.toContain(sub);
    expect(log).not.toContain('退会する会員');
  });

  it('deletes nothing when a withdrawal step fails (10.9)', async () => {
    const { id } = await createMember({ sessionCount: 2 });
    const order: string[] = [];
    const first: WithdrawalStep = async (tx, memberId) => {
      order.push('first');
      // 先の処理の変更も戻ることを確かめるため、会員の行を変える
      await tx.update(users).set({ name: '途中で変えた名前' }).where(eq(users.id, memberId));
      await tx.delete(sessions).where(eq(sessions.userId, memberId));
    };
    const failing: WithdrawalStep = async () => {
      order.push('failing');
      throw new Error('step failed');
    };
    const never: WithdrawalStep = async () => {
      order.push('never');
    };
    const store = createMemberStore(handle.db, { adminSubs: new Set(), withdrawalSteps: [first, failing, never], logger: silentLogger() });

    await expect(store.withdraw(id)).rejects.toThrow('step failed');
    expect(order).toEqual(['first', 'failing']);
    expect(await rowsOf(id)).toEqual({ users: 1, accounts: 1, sessions: 2 });
    expect((await store.find(id))?.displayName).not.toBe('途中で変えた名前');
  });
});
