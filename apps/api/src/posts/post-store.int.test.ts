// 投稿のストア（design.md「PostStore」）の作成、編集、削除を、一時の DB で確かめる。
// 対象日の範囲（1.4、2.3、2.4）、本文の検査と前後の空白の除去（1.6、1.8、2.5）、
// 回数の制限（11.1、11.3）、本人だけの編集と削除（2.7、3.8）、編集の日時（2.6）、
// 削除済みの投稿を編集できないこと（2.7）、一時非表示の自分の投稿を編集と削除できること（13.6）、
// ログに本文と表示名を出さないこと（design.md「Monitoring」）を確かめる。
// 080 の差し込み口（PostWriteHook）が投稿の行と同じトランザクションで呼ばれ、投げれば投稿の行も保存されないことも確かめる（080 の 1.10）
import { fileURLToPath } from 'node:url';
import { createDb, eq, posts, runMigrations, users, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { POST_BODY_MAX_LENGTH, POSTS_PER_HOUR } from '@menehune/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Member } from '../auth/members';
import { createLogger } from '../http/logger';
import { createNoticeStore } from './notice-store';
import { createPostStore, type PostInput, type PostStore, type PostWriteHook } from './post-store';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
// JST では 2026-12-18 21:00
const NOW = new Date('2026-12-18T12:00:00Z');
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let store: PostStore;
/** ストアが出したログの行 */
const logLines: string[] = [];

async function createMember(name = '星を見る人'): Promise<Member> {
  const [user] = await handle.db
    .insert(users)
    .values({ name, email: `${crypto.randomUUID()}@member.invalid` })
    .returning({ id: users.id });
  if (!user) throw new Error('user not created');
  return {
    id: user.id,
    displayName: name,
    isAdmin: false,
    locale: 'ja',
    settings: { defaultGuestVisible: true, defaultLocationPrecision: 'exact', replyNotices: true },
  };
}

function input(values: Partial<PostInput> = {}): PostInput {
  return { targetDate: '2026-12-24', body: '星がよく見えた', guestVisible: true, ...values };
}

/** ストアを通さずに投稿の行を入れる（過去の対象日や、削除済みと一時非表示の行を作るため） */
async function insertPost(authorId: string, values: Partial<typeof posts.$inferInsert> = {}): Promise<string> {
  const [row] = await handle.db
    .insert(posts)
    .values({ authorId, targetDate: '2026-12-24', body: 'もとの本文', guestVisible: true, createdAt: new Date(NOW.getTime() - DAY_MS), ...values })
    .returning({ id: posts.id });
  if (!row) throw new Error('post not created');
  return row.id;
}

async function readPost(id: string) {
  const [row] = await handle.db.select().from(posts).where(eq(posts.id, id));
  if (!row) throw new Error('post not found');
  return row;
}

async function postsOf(authorId: string) {
  return handle.db.select().from(posts).where(eq(posts.authorId, authorId));
}

async function createdId(member: Member, values: Partial<PostInput> = {}, now = NOW): Promise<string> {
  const result = await store.create(member, input(values), now);
  if (!result.ok) throw new Error(`not created: ${result.error}`);
  return result.value.id;
}

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  const logger = createLogger((line) => logLines.push(line));
  store = createPostStore(handle.db, { notices: createNoticeStore(handle.db), logger });
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

describe('create', () => {
  it('前後の空白を除いた本文、対象日、公開範囲、作った日時を、その会員の投稿として保存する (1.8)', async () => {
    const member = await createMember();
    const result = await store.create(member, input({ body: '  \n星がよく見えた\n  ', guestVisible: false }), NOW);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const row = await readPost(result.value.id);
    expect(row).toMatchObject({
      authorId: member.id,
      targetDate: '2026-12-24',
      body: '星がよく見えた',
      guestVisible: false,
      editedAt: null,
      deletedAt: null,
      deletionReason: null,
      hiddenAt: null,
    });
    // 作った日時は、回数を数えた now と同じにする
    expect(row.createdAt.toISOString()).toBe(NOW.toISOString());
  });

  it('対象日が今日と翌年の 12 月 31 日なら通り、その翌日と昨日は拒む (1.4)', async () => {
    const member = await createMember();
    expect((await store.create(member, input({ targetDate: '2026-12-18' }), NOW)).ok).toBe(true);
    expect((await store.create(member, input({ targetDate: '2027-12-31' }), NOW)).ok).toBe(true);

    for (const targetDate of ['2028-01-01', '2026-12-17', '2027-02-30', 'tomorrow']) {
      expect(await store.create(member, input({ targetDate }), NOW)).toEqual({ ok: false, error: 'invalid', fields: { targetDate: 'out-of-range' } });
    }
    expect(await postsOf(member.id)).toHaveLength(2);
  });

  it('今日は JST の日付で決める（UTC 15:00 で翌日になる）', async () => {
    const member = await createMember();
    // UTC 2026-12-18 15:00 は JST 2026-12-19 0:00。12 月 18 日はもう選べない
    const midnight = new Date('2026-12-18T15:00:00Z');
    expect(await store.create(member, input({ targetDate: '2026-12-18' }), midnight)).toEqual({
      ok: false,
      error: 'invalid',
      fields: { targetDate: 'out-of-range' },
    });
    expect((await store.create(member, input({ targetDate: '2026-12-19' }), midnight)).ok).toBe(true);
  });

  it('本文が空か長すぎれば、欄ごとの誤りを返し、保存しない (1.6)', async () => {
    const member = await createMember();
    expect(await store.create(member, input({ body: ' \n ' }), NOW)).toEqual({ ok: false, error: 'invalid', fields: { body: 'empty' } });
    expect(await store.create(member, input({ body: 'あ'.repeat(POST_BODY_MAX_LENGTH + 1) }), NOW)).toEqual({
      ok: false,
      error: 'invalid',
      fields: { body: 'too-long' },
    });
    // 対象日と本文の両方が誤りなら、両方を返す
    expect(await store.create(member, input({ targetDate: '2028-01-01', body: '' }), NOW)).toEqual({
      ok: false,
      error: 'invalid',
      fields: { targetDate: 'out-of-range', body: 'empty' },
    });
    expect((await store.create(member, input({ body: 'あ'.repeat(POST_BODY_MAX_LENGTH) }), NOW)).ok).toBe(true);
    expect(await postsOf(member.id)).toHaveLength(1);
  });

  it('直近 1 時間の 11 件目は回数の上限を返し、保存しない (11.1、11.3)', async () => {
    const member = await createMember();
    for (let i = 0; i < POSTS_PER_HOUR; i += 1) {
      await createdId(member, {}, new Date(NOW.getTime() - (POSTS_PER_HOUR - i) * MINUTE_MS));
    }

    const result = await store.create(member, input(), NOW);
    expect(result).toEqual({ ok: false, error: 'quota', retryAfterSeconds: 50 * 60 });
    expect(await postsOf(member.id)).toHaveLength(POSTS_PER_HOUR);

    // ほかの会員は数えない
    expect((await store.create(await createMember(), input(), NOW)).ok).toBe(true);
  });

  it('入力の誤りは、回数より先に返し、回数に数えない', async () => {
    const member = await createMember();
    for (let i = 0; i < POSTS_PER_HOUR; i += 1) {
      expect((await store.create(member, input({ body: '' }), NOW)).ok).toBe(false);
    }
    expect((await store.create(member, input(), NOW)).ok).toBe(true);
  });
});

describe('update', () => {
  it('本人の投稿の本文、対象日、公開範囲を保存し、編集の日時を付ける (2.2、2.6)', async () => {
    const member = await createMember();
    const id = await createdId(member);
    const later = new Date(NOW.getTime() + 5 * MINUTE_MS);

    const result = await store.update(member, id, input({ targetDate: '2027-01-01', body: '  直した本文  ', guestVisible: false }), later);

    expect(result).toEqual({ ok: true, value: { id } });
    const row = await readPost(id);
    expect(row).toMatchObject({ targetDate: '2027-01-01', body: '直した本文', guestVisible: false });
    expect(row.editedAt?.toISOString()).toBe(later.toISOString());
    // 作った日時は変えない
    expect(row.createdAt.toISOString()).toBe(NOW.toISOString());
  });

  it('対象日を変えなければ、過去の対象日のまま保存できる (2.4)', async () => {
    const member = await createMember();
    const id = await insertPost(member.id, { targetDate: '2026-11-01' });

    const result = await store.update(member, id, input({ targetDate: '2026-11-01', body: '過去の日の話' }), NOW);

    expect(result).toEqual({ ok: true, value: { id } });
    expect(await readPost(id)).toMatchObject({ targetDate: '2026-11-01', body: '過去の日の話' });
  });

  it('対象日を変えるときは、範囲を確かめる (2.3)', async () => {
    const member = await createMember();
    const id = await insertPost(member.id, { targetDate: '2026-11-01' });

    for (const targetDate of ['2026-11-02', '2028-01-01', '2026-12-17']) {
      expect(await store.update(member, id, input({ targetDate }), NOW)).toEqual({ ok: false, error: 'invalid', fields: { targetDate: 'out-of-range' } });
    }
    expect(await store.update(member, id, input({ targetDate: '2026-12-18' }), NOW)).toEqual({ ok: true, value: { id } });
    expect(await store.update(member, id, input({ targetDate: '2027-12-31' }), NOW)).toEqual({ ok: true, value: { id } });
    expect(await readPost(id)).toMatchObject({ targetDate: '2027-12-31' });
  });

  it('本文は作成と同じ条件で確かめ、誤りならデータを変えない (2.5)', async () => {
    const member = await createMember();
    const id = await insertPost(member.id);

    expect(await store.update(member, id, input({ body: '   ' }), NOW)).toEqual({ ok: false, error: 'invalid', fields: { body: 'empty' } });
    expect(await store.update(member, id, input({ body: 'あ'.repeat(POST_BODY_MAX_LENGTH + 1) }), NOW)).toEqual({
      ok: false,
      error: 'invalid',
      fields: { body: 'too-long' },
    });
    expect(await readPost(id)).toMatchObject({ body: 'もとの本文', editedAt: null });
  });

  it('他人の投稿は「権限なし」で、データを変えない (2.7)', async () => {
    const author = await createMember();
    const other = await createMember('ほかの人');
    const id = await insertPost(author.id);
    const before = await readPost(id);

    expect(await store.update(other, id, input({ body: '書き換え' }), NOW)).toEqual({ ok: false, error: 'forbidden' });
    // 入力に誤りがあっても、権限なしを先に返す
    expect(await store.update(other, id, input({ body: '' }), NOW)).toEqual({ ok: false, error: 'forbidden' });
    expect(await readPost(id)).toEqual(before);
  });

  it('削除済みの投稿は編集できず、データを変えない (2.7)', async () => {
    const member = await createMember();
    const id = await insertPost(member.id, { deletedAt: NOW, deletionReason: 'author' });
    const before = await readPost(id);

    expect(await store.update(member, id, input(), NOW)).toEqual({ ok: false, error: 'not-found' });
    expect(await readPost(id)).toEqual(before);
  });

  it('存在しない id と uuid でない id は「見つからない」', async () => {
    const member = await createMember();
    expect(await store.update(member, MISSING_ID, input(), NOW)).toEqual({ ok: false, error: 'not-found' });
    expect(await store.update(member, 'not-a-uuid', input(), NOW)).toEqual({ ok: false, error: 'not-found' });
  });

  it('一時非表示の自分の投稿を編集でき、一時非表示のままにする (13.6)', async () => {
    const member = await createMember();
    const hiddenAt = new Date(NOW.getTime() - MINUTE_MS);
    const id = await insertPost(member.id, { hiddenAt });

    expect(await store.update(member, id, input({ body: '直した' }), NOW)).toEqual({ ok: true, value: { id } });
    const row = await readPost(id);
    expect(row.body).toBe('直した');
    expect(row.hiddenAt?.toISOString()).toBe(hiddenAt.toISOString());
  });

  it('編集は回数に数えない (11.5)', async () => {
    const member = await createMember();
    const id = await createdId(member);
    for (let i = 0; i < POSTS_PER_HOUR + 1; i += 1) {
      expect((await store.update(member, id, input({ body: `直した ${i}` }), NOW)).ok).toBe(true);
    }
    for (let i = 1; i < POSTS_PER_HOUR; i += 1) {
      await createdId(member);
    }
  });
});

describe('remove', () => {
  it('本人の投稿に、削除の日時と理由 author を付け、本文は残す (3.3)', async () => {
    const member = await createMember();
    const id = await createdId(member);

    expect(await store.remove(member, id, NOW)).toEqual({ ok: true, value: null });
    const row = await readPost(id);
    expect(row.deletedAt?.toISOString()).toBe(NOW.toISOString());
    expect(row.deletionReason).toBe('author');
    // 本文は、保持の期間のあいだ残す（3.7。消すのは定期的な処理）
    expect(row.body).toBe('星がよく見えた');
  });

  it('他人の投稿は「権限なし」で、データを変えない (3.8)', async () => {
    const author = await createMember();
    const other = await createMember('ほかの人');
    const id = await insertPost(author.id);
    const before = await readPost(id);

    expect(await store.remove(other, id, NOW)).toEqual({ ok: false, error: 'forbidden' });
    expect(await readPost(id)).toEqual(before);
  });

  it('削除済みの投稿は「見つからない」で、最初の削除の日時を保つ (3.6)', async () => {
    const member = await createMember();
    const id = await createdId(member);
    await store.remove(member, id, NOW);

    const later = new Date(NOW.getTime() + MINUTE_MS);
    expect(await store.remove(member, id, later)).toEqual({ ok: false, error: 'not-found' });
    expect((await readPost(id)).deletedAt?.toISOString()).toBe(NOW.toISOString());
  });

  it('存在しない id と uuid でない id は「見つからない」', async () => {
    const member = await createMember();
    expect(await store.remove(member, MISSING_ID, NOW)).toEqual({ ok: false, error: 'not-found' });
    expect(await store.remove(member, 'not-a-uuid', NOW)).toEqual({ ok: false, error: 'not-found' });
  });

  it('一時非表示の自分の投稿を削除できる (13.6)', async () => {
    const member = await createMember();
    const id = await insertPost(member.id, { hiddenAt: new Date(NOW.getTime() - MINUTE_MS) });

    expect(await store.remove(member, id, NOW)).toEqual({ ok: true, value: null });
    expect(await readPost(id)).toMatchObject({ deletionReason: 'author' });
  });

  it('削除しても回数は戻らない (11.5)', async () => {
    const member = await createMember();
    for (let i = 0; i < POSTS_PER_HOUR; i += 1) {
      await store.remove(member, await createdId(member), NOW);
    }
    expect(await store.create(member, input(), NOW)).toMatchObject({ ok: false, error: 'quota' });
  });

  it('ストアは、元に戻す操作を持たない (3.6)', () => {
    for (const name of ['restore', 'undelete', 'unremove']) {
      expect(store).not.toHaveProperty(name);
    }
  });
});

describe('ログ', () => {
  it('作成、編集、削除の種類と id を出し、本文と表示名は出さない', async () => {
    const member = await createMember('ログに出ない名前');
    logLines.length = 0;
    const id = await createdId(member, { body: 'ログに出ない本文' });
    await store.update(member, id, input({ body: 'ログに出ない編集' }), NOW);
    await store.remove(member, id, NOW);

    const entries = logLines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(entries).toEqual([
      expect.objectContaining({ level: 'info', msg: 'post created', postId: id, memberId: member.id }),
      expect.objectContaining({ level: 'info', msg: 'post updated', postId: id, memberId: member.id }),
      expect.objectContaining({ level: 'info', msg: 'post removed', postId: id, memberId: member.id }),
    ]);
    const text = logLines.join('');
    expect(text).not.toContain('ログに出ない');
  });
});

describe('差し込み口（PostWriteHook）', () => {
  /** 呼ばれた引数を覚え、同じトランザクションで投稿の行の公開範囲を書き換える差し込み口 */
  function recordingHook() {
    const calls: { tx: unknown; post: { id: string; createdAt: Date }; now: Date }[] = [];
    const hook: PostWriteHook = async (tx, post, now) => {
      calls.push({ tx, post: { ...post }, now });
      // まだ確定していない投稿の行が見えるのは、同じトランザクションのときだけ
      const touched = await tx.update(posts).set({ guestVisible: false }).where(eq(posts.id, post.id)).returning({ id: posts.id });
      if (touched.length !== 1) throw new Error('post row not visible in hook');
    };
    return { hook, calls };
  }

  const failingHook: PostWriteHook = async (tx, post) => {
    // 投げる前に書いた分も、投稿の行といっしょに戻ることを確かめる
    await tx.update(posts).set({ guestVisible: false }).where(eq(posts.id, post.id));
    throw new Error('hook failed');
  };

  it('作成：投稿の行を書いたあと、同じトランザクションで id、作った日時、now を渡して呼び、書いた分が投稿といっしょに保存される (1.10)', async () => {
    const member = await createMember();
    const { hook, calls } = recordingHook();
    const result = await store.create(member, input({ guestVisible: true }), NOW, hook);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(calls).toHaveLength(1);
    expect(calls[0]?.tx).not.toBe(handle.db);
    expect(calls[0]?.post).toEqual({ id: result.value.id, createdAt: NOW });
    expect(calls[0]?.now).toBe(NOW);
    const row = await readPost(result.value.id);
    expect(row.guestVisible).toBe(false);
  });

  it('作成：差し込み口が投げれば、投稿の行も保存せず、作成のログも出さない (1.10)', async () => {
    const member = await createMember();
    logLines.length = 0;

    await expect(store.create(member, input(), NOW, failingHook)).rejects.toThrow('hook failed');

    expect(await postsOf(member.id)).toEqual([]);
    expect(logLines.join('')).not.toContain('post created');
  });

  it('作成：入力の誤りと回数の上限では、差し込み口を呼ばない', async () => {
    const member = await createMember();
    const { hook, calls } = recordingHook();
    expect(await store.create(member, input({ body: '' }), NOW, hook)).toMatchObject({ ok: false, error: 'invalid' });
    for (let i = 0; i < POSTS_PER_HOUR; i += 1) await insertPost(member.id, { createdAt: new Date(NOW.getTime() - MINUTE_MS) });
    expect(await store.create(member, input(), NOW, hook)).toMatchObject({ ok: false, error: 'quota' });
    expect(calls).toEqual([]);
  });

  it('編集：投稿の行を書いたあと、同じトランザクションで id、もとの作った日時、now を渡して呼ぶ (1.10)', async () => {
    const member = await createMember();
    const createdAt = new Date(NOW.getTime() - 3 * DAY_MS);
    const id = await insertPost(member.id, { createdAt });
    const { hook, calls } = recordingHook();

    const result = await store.update(member, id, input({ body: '書き直した本文', guestVisible: true }), NOW, hook);

    expect(result).toEqual({ ok: true, value: { id } });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.tx).not.toBe(handle.db);
    expect(calls[0]?.post).toEqual({ id, createdAt });
    expect(calls[0]?.now).toBe(NOW);
    const row = await readPost(id);
    expect(row).toMatchObject({ body: '書き直した本文', guestVisible: false, editedAt: NOW });
  });

  it('編集：差し込み口が投げれば、投稿の行の書き込みも戻り、編集のログも出さない (1.10)', async () => {
    const member = await createMember();
    const id = await insertPost(member.id);
    const before = await readPost(id);
    logLines.length = 0;

    await expect(store.update(member, id, input({ body: '保存されない本文' }), NOW, failingHook)).rejects.toThrow('hook failed');

    expect(await readPost(id)).toEqual(before);
    expect(logLines.join('')).not.toContain('post updated');
  });

  it('編集：他人の投稿、削除済みの投稿、入力の誤りでは、差し込み口を呼ばない', async () => {
    const member = await createMember();
    const other = await createMember('ほかの会員');
    const othersPost = await insertPost(other.id);
    const deletedPost = await insertPost(member.id, { deletedAt: NOW, deletionReason: 'author' });
    const ownPost = await insertPost(member.id);
    const { hook, calls } = recordingHook();

    expect(await store.update(member, othersPost, input(), NOW, hook)).toEqual({ ok: false, error: 'forbidden' });
    expect(await store.update(member, deletedPost, input(), NOW, hook)).toEqual({ ok: false, error: 'not-found' });
    expect(await store.update(member, ownPost, input({ body: '' }), NOW, hook)).toMatchObject({ ok: false, error: 'invalid' });
    expect(calls).toEqual([]);
  });
});
