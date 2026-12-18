// 会員、セッション、アカウント、検証の表（design.md「AuthSchema」「Physical Data Model」）。
// 一時の DB に本物の変更を適用し、既定値（8.2, 8.4, 8.6）、検査の制約、表示名を一意にしないこと（6.6）、
// (provider_id, account_id) の一意（1.3）、会員の削除でセッションとアカウントが消えること（10.6）を確かめる
import { fileURLToPath } from 'node:url';
import { DEFAULT_LOCATION_PRECISION, LOCATION_PRECISIONS } from '@menehune/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle, type DbTransaction } from '../client';
import { runMigrations } from '../migrator';
import { createTempDatabase } from '../test-support';
import { accounts, sessions, users, verifications } from './auth-users';

const MIGRATIONS = fileURLToPath(new URL('../../migrations/', import.meta.url));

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

/** Better Auth が作るのと同じ形の会員を、必須の列だけで作る（残りは DB の既定値） */
async function insertUser(name = 'ユーザ'): Promise<string> {
  const id = crypto.randomUUID();
  await handle.db.insert(users).values({ id, name, email: `${id}@member.invalid` });
  return id;
}

async function insertAccount(userId: string, accountId: string): Promise<void> {
  await handle.db.insert(accounts).values({ id: crypto.randomUUID(), userId, providerId: 'google', accountId });
}

async function insertSession(userId: string): Promise<void> {
  const expiresAt = new Date(Date.now() + 60_000);
  await handle.db.insert(sessions).values({ id: crypto.randomUUID(), userId, token: crypto.randomUUID(), expiresAt });
}

/** 失敗した問い合わせの、PostgreSQL のエラーの原因（Drizzle は cause に包む） */
async function dbError(promise: Promise<unknown>): Promise<{ code?: string; constraint_name?: string }> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).not.toBeNull();
  const cause = (error as { cause?: unknown }).cause ?? error;
  return cause as { code?: string; constraint_name?: string };
}

describe('users', () => {
  it('fills the defaults: ja, guest visible, municipality, reply notices on (8.2, 8.4, 8.6)', async () => {
    const id = await insertUser();
    const [row] = await handle.db.select().from(users).where(eq(users.id, id));
    expect(row).toMatchObject({
      locale: 'ja',
      defaultGuestVisible: true,
      defaultLocationPrecision: 'municipality',
      replyNotices: true,
      emailVerified: false,
      image: null,
    });
    expect(row?.defaultLocationPrecision).toBe(DEFAULT_LOCATION_PRECISION);
    expect(row?.createdAt).toBeInstanceOf(Date);
    expect(row?.updatedAt).toBeInstanceOf(Date);
  });

  it('accepts every location precision and both locales', async () => {
    for (const precision of LOCATION_PRECISIONS) {
      const id = crypto.randomUUID();
      await handle.db.insert(users).values({ id, name: 'n', email: `${id}@member.invalid`, defaultLocationPrecision: precision, locale: 'en' });
    }
  });

  it('rejects an unknown locale with the check constraint', async () => {
    const id = crypto.randomUUID();
    const sql = handle.db.insert(users).values({ id, name: 'n', email: `${id}@member.invalid`, locale: 'fr' as 'ja' });
    expect(await dbError(sql)).toMatchObject({ code: '23514', constraint_name: 'users_locale_check' });
  });

  it('rejects an unknown location precision with the check constraint', async () => {
    const id = crypto.randomUUID();
    const sql = handle.db.insert(users).values({ id, name: 'n', email: `${id}@member.invalid`, defaultLocationPrecision: 'city' as 'exact' });
    expect(await dbError(sql)).toMatchObject({ code: '23514', constraint_name: 'users_default_location_precision_check' });
  });

  it('allows two members with the same display name (6.6)', async () => {
    await insertUser('同じ名前');
    await insertUser('同じ名前');
    const rows = await handle.db.select().from(users).where(eq(users.name, '同じ名前'));
    expect(rows).toHaveLength(2);
  });

  it('keeps the email unique', async () => {
    const id = await insertUser();
    const sql = handle.db.insert(users).values({ id: crypto.randomUUID(), name: 'n', email: `${id}@member.invalid` });
    expect(await dbError(sql)).toMatchObject({ code: '23505' });
  });
});

describe('accounts', () => {
  it('refuses a second account with the same (provider_id, account_id) (1.3)', async () => {
    const first = await insertUser();
    const second = await insertUser();
    await insertAccount(first, 'google-sub-1');
    expect(await dbError(insertAccount(second, 'google-sub-1'))).toMatchObject({ code: '23505' });
    // 別の識別子なら作れる
    await insertAccount(second, 'google-sub-2');
  });
});

describe('sessions', () => {
  it('keeps the token unique', async () => {
    const userId = await insertUser();
    const token = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 60_000);
    await handle.db.insert(sessions).values({ id: crypto.randomUUID(), userId, token, expiresAt });
    const sql = handle.db.insert(sessions).values({ id: crypto.randomUUID(), userId, token, expiresAt });
    expect(await dbError(sql)).toMatchObject({ code: '23505' });
  });

  it('stores null IP address and User-Agent (2.1)', async () => {
    const userId = await insertUser();
    await insertSession(userId);
    const [row] = await handle.db.select().from(sessions).where(eq(sessions.userId, userId));
    expect(row).toMatchObject({ ipAddress: null, userAgent: null });
  });
});

describe('deleting a member (10.6)', () => {
  it('deletes the member’s sessions and accounts in a transaction, and leaves other members alone', async () => {
    const leaving = await insertUser();
    const staying = await insertUser();
    await insertAccount(leaving, 'google-leaving');
    await insertSession(leaving);
    await insertSession(leaving);
    await insertAccount(staying, 'google-staying');
    await insertSession(staying);

    // 退会の処理が使うトランザクションの型（WithdrawalStep）で消す
    const remove = async (tx: DbTransaction, memberId: string): Promise<void> => {
      await tx.delete(users).where(eq(users.id, memberId));
    };
    await handle.db.transaction((tx) => remove(tx, leaving));

    expect(await handle.db.select().from(users).where(eq(users.id, leaving))).toHaveLength(0);
    expect(await handle.db.select().from(accounts).where(eq(accounts.userId, leaving))).toHaveLength(0);
    expect(await handle.db.select().from(sessions).where(eq(sessions.userId, leaving))).toHaveLength(0);
    expect(await handle.db.select().from(accounts).where(eq(accounts.userId, staying))).toHaveLength(1);
    expect(await handle.db.select().from(sessions).where(eq(sessions.userId, staying))).toHaveLength(1);
  });
});

describe('verifications', () => {
  it('stores a temporary value with its expiry', async () => {
    const id = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 60_000);
    await handle.db.insert(verifications).values({ id, identifier: 'state', value: '{}', expiresAt });
    const [row] = await handle.db.select().from(verifications).where(eq(verifications.id, id));
    expect(row).toMatchObject({ identifier: 'state', value: '{}' });
    expect(row?.expiresAt.getTime()).toBe(expiresAt.getTime());
  });
});

describe('ids', () => {
  // Better Auth は generateId: 'uuid' と pg のアダプタでは id を渡さず、DB の既定値に任せる
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  it('generates a uuid for every table when the insert has no id', async () => {
    const [user] = await handle.db
      .insert(users)
      .values({ name: 'n', email: `${crypto.randomUUID()}@member.invalid` })
      .returning({ id: users.id });
    expect(user?.id).toMatch(UUID);
    const userId = user?.id ?? '';
    const expiresAt = new Date(Date.now() + 60_000);
    const [session] = await handle.db.insert(sessions).values({ userId, token: crypto.randomUUID(), expiresAt }).returning({ id: sessions.id });
    expect(session?.id).toMatch(UUID);
    const [account] = await handle.db.insert(accounts).values({ userId, providerId: 'google', accountId: crypto.randomUUID() }).returning({ id: accounts.id });
    expect(account?.id).toMatch(UUID);
    const [verification] = await handle.db.insert(verifications).values({ identifier: 'state', value: '{}', expiresAt }).returning({ id: verifications.id });
    expect(verification?.id).toMatch(UUID);
  });
});
