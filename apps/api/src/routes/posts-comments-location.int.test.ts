// PostsCommentsRoute の位置の入力と応答（design.md「PostsCommentsRoute（変更）」）を、API のアプリ全体と、
// fixture の区域を入れた一時の DB で確かめる。
//   - 作成と編集の本文の location：作成で省略と null は位置なし、編集で省略は変えない、null は外す（1.10、1.12）
//   - 位置の誤りは 070 の検査より先に fields.location の 400 にし、投稿を作らない（1.13、1.14）
//   - 区域の表が空なら、位置つきの作成と編集は 503、位置なしはそのまま（Error Handling）
//   - 位置の保存の成功のあとに、待たずに天気の処理を起こす（7.6）
//   - 詳細は visible のときだけ location を付け、地点は本人にだけ返す（4.1、4.2、5.8、10.1）
//   - 新しい投稿、日の投稿、自分の投稿の一覧の各項目に place を付け、自分の投稿の削除済みは null（9.1〜9.3、10.1）
import { fileURLToPath } from 'node:url';
import { createDb, eq, postLocations, posts, postWeather, runMigrations, type DbHandle } from '@menehune/db';
import { createTempDatabase, GEO_FIXTURE_POINTS, loadGeoFixture } from '@menehune/db/test-support';
import { SESSION_COOKIE_NAMES } from '@menehune/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createLogger } from '../http/logger';
import { noopWeatherJob, TEST_WEB_ORIGIN, testAppDeps } from '../test-support';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
// JST では 2026-12-18 の 21 時。対象日の範囲は 2026-12-18 から 2027-12-31 まで
const NOW = new Date('2026-12-18T12:00:00Z');

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let app: ReturnType<typeof createApp>;
/** 区域を入れない一時の DB（データを取り込む前の 503 を確かめる） */
let emptyDatabase: Awaited<ReturnType<typeof createTempDatabase>>;
let emptyHandle: DbHandle;
let emptyApp: ReturnType<typeof createApp>;
/** 天気の処理の kick の回数 */
let kicks = 0;
let subjectSeq = 0;
// 注入する現在時刻。要求のたびに 1 秒進め、一覧の並び（作った日時の新しい順）で新しい投稿が先に来るようにする
let tick = 0;
const clock = () => {
  tick += 1;
  return new Date(NOW.getTime() + tick * 1000);
};

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  await loadGeoFixture(database.url);
  handle = createDb(database.url);
  const logger = createLogger(() => {});
  const weatherJob = { ...noopWeatherJob(), kick: () => void (kicks += 1) };
  app = createApp({ ...testAppDeps(handle, logger, { auth: { testLogin: true }, weatherJob }), now: clock });
  emptyDatabase = await createTempDatabase();
  await runMigrations(emptyDatabase.url, MIGRATIONS);
  emptyHandle = createDb(emptyDatabase.url);
  emptyApp = createApp({ ...testAppDeps(emptyHandle, logger, { auth: { testLogin: true } }), now: clock });
}, 60_000);

beforeEach(() => {
  kicks = 0;
});

afterAll(async () => {
  await handle.close();
  await database.drop();
  await emptyHandle.close();
  await emptyDatabase.drop();
});

/** テスト専用のログインで新しい会員としてログインし、セッションの Cookie（name=value）を返す */
async function login(target = app): Promise<string> {
  subjectSeq += 1;
  const res = await target.request('/api/auth/test-only/sign-in', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: TEST_WEB_ORIGIN },
    body: JSON.stringify({ subject: `google-sub-posts-location-${String(subjectSeq).padStart(8, '0')}`, name: '星を見る人' }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAMES[0]}=`));
  expect(cookie).toBeDefined();
  return (cookie ?? '').split(';')[0] ?? '';
}

function send(method: string, path: string, options: { cookie?: string; body?: unknown; target?: typeof app } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json', origin: TEST_WEB_ORIGIN };
  if (options.cookie !== undefined) headers.cookie = options.cookie;
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  return (options.target ?? app).request(path, { method, headers, ...(body === undefined ? {} : { body }) });
}

const INPUT = { targetDate: '2026-12-24', body: 'オリオン座が昇ってきた', guestVisible: true };
/** 小数 6 桁の地点。応答の文字列にこの値が出なければ、丸める前の緯度経度は出ていない */
const EXACT = GEO_FIXTURE_POINTS.tokyoStation;
const EXACT_STRINGS = [String(EXACT.latitude), String(EXACT.longitude)];
const AT_STATION = { ...EXACT, precision: 'fuzzed-1km' } as const;
const TOKYO_PLACE = { country: { code: 'JP', ja: '日本', en: 'Japan' }, prefecture: { code: '13', ja: '東京都' }, municipality: '千代田区' };

/** 投稿を作り、id を返す */
async function createPost(cookie: string, input: Record<string, unknown> = {}, target = app): Promise<string> {
  const res = await send('POST', '/api/posts', { cookie, body: { ...INPUT, ...input }, target });
  expect(res.status).toBe(201);
  const { id } = (await res.json()) as { id: string };
  return id;
}

const findLocation = async (id: string) => (await handle.db.select().from(postLocations).where(eq(postLocations.postId, id)))[0];
const findWeather = async (id: string) => (await handle.db.select().from(postWeather).where(eq(postWeather.postId, id)))[0];
/** Cookie の会員の投稿の数（削除済みを含む。自分の投稿の一覧の総数） */
async function countOwnPosts(cookie: string, target = app): Promise<number> {
  const res = await target.request('/api/me/posts', { headers: { cookie } });
  expect(res.status).toBe(200);
  return ((await res.json()) as { total: number }).total;
}

/** 応答の本文に、丸める前の緯度経度の文字列がないこと */
function expectNoExact(text: string): void {
  for (const value of EXACT_STRINGS) expect(text).not.toContain(value);
}

const fieldError = (key: string) => ({ error: { code: 'bad_request', messageKey: 'error.validation', fields: { location: key } } });

describe('POST /api/posts の location（1.10、1.13、1.14、7.6）', () => {
  it('位置つきで作ると、位置と取得を待つ天気を書き、天気の処理を起こす', async () => {
    const cookie = await login();
    const id = await createPost(cookie, { location: AT_STATION });
    expect(await findLocation(id)).toMatchObject({ exact: EXACT, chosenPrecision: 'fuzzed-1km', effectivePrecision: 'fuzzed-1km' });
    expect(await findWeather(id)).toMatchObject({ status: 'pending' });
    expect(kicks).toBe(1);
  });

  it.each([
    ['省略', {}],
    ['null', { location: null }],
  ])('location が%sなら位置なしで作り、天気の処理を起こさない', async (_label, input) => {
    const cookie = await login();
    const id = await createPost(cookie, input);
    expect(await findLocation(id)).toBeUndefined();
    expect(kicks).toBe(0);
  });

  it('陸から遠い地点は、本文の誤りより先に fields.location の 400 にし、投稿を作らない', async () => {
    const cookie = await login();
    const far = await send('POST', '/api/posts', {
      cookie,
      body: { ...INPUT, location: { ...GEO_FIXTURE_POINTS.offshore30km, precision: 'municipality' } },
    });
    expect(far.status).toBe(400);
    expect(await far.json()).toEqual(fieldError('location.error.far-from-land'));
    // 本文が空でも、位置の誤りだけを返す（070 の検査より先）
    const farEmpty = await send('POST', '/api/posts', {
      cookie,
      body: { ...INPUT, body: ' ', location: { ...GEO_FIXTURE_POINTS.offshore30km, precision: 'exact' } },
    });
    expect(farEmpty.status).toBe(400);
    expect(await farEmpty.json()).toEqual(fieldError('location.error.far-from-land'));
    expect(await countOwnPosts(cookie)).toBe(0);
    expect(kicks).toBe(0);
  });

  it('範囲の外と形の誤りは out-of-range、精度だけの誤りは precision-invalid の 400 で、投稿を作らない', async () => {
    const cookie = await login();
    const cases: [unknown, string][] = [
      [{ latitude: 91, longitude: 139, precision: 'exact' }, 'location.error.out-of-range'],
      [{ latitude: 35.1234567, longitude: 139, precision: 'exact' }, 'location.error.out-of-range'],
      [{ latitude: '35', longitude: 139, precision: 'exact' }, 'location.error.out-of-range'],
      ['tokyo', 'location.error.out-of-range'],
      [{ ...EXACT, precision: 'street' }, 'location.error.precision-invalid'],
    ];
    for (const [location, key] of cases) {
      const res = await send('POST', '/api/posts', { cookie, body: { ...INPUT, location } });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual(fieldError(key));
    }
    expect(await countOwnPosts(cookie)).toBe(0);
  });

  it('位置の形の誤りとほかの欄の形の誤りは、両方の欄を返す', async () => {
    const cookie = await login();
    const res = await send('POST', '/api/posts', { cookie, body: { ...INPUT, guestVisible: 'yes', location: { ...EXACT, precision: 'street' } } });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: {
        code: 'bad_request',
        messageKey: 'error.validation',
        fields: { guestVisible: 'error.validation', location: 'location.error.precision-invalid' },
      },
    });
  });
});

describe('PUT /api/posts/:id の location（1.10、1.12、1.13、1.14、7.6）', () => {
  it('位置のない投稿に位置を足し、天気の処理を起こす', async () => {
    const cookie = await login();
    const id = await createPost(cookie);
    const res = await send('PUT', `/api/posts/${id}`, { cookie, body: { ...INPUT, location: { ...EXACT, precision: 'municipality' } } });
    expect(res.status).toBe(200);
    expect(await findLocation(id)).toMatchObject({ exact: EXACT, chosenPrecision: 'municipality', municipalityName: '千代田区' });
    expect(kicks).toBe(1);
  });

  it('location を省くと位置と天気を変えない。null で位置と天気を外す', async () => {
    const cookie = await login();
    const id = await createPost(cookie, { location: AT_STATION });
    const before = await findLocation(id);
    const weatherBefore = await findWeather(id);
    kicks = 0;

    const kept = await send('PUT', `/api/posts/${id}`, { cookie, body: { ...INPUT, body: '本文だけ直した' } });
    expect(kept.status).toBe(200);
    expect(await findLocation(id)).toEqual(before);
    expect(await findWeather(id)).toEqual(weatherBefore);
    expect(kicks).toBe(0);

    const removed = await send('PUT', `/api/posts/${id}`, { cookie, body: { ...INPUT, location: null } });
    expect(removed.status).toBe(200);
    expect(await findLocation(id)).toBeUndefined();
    expect(await findWeather(id)).toBeUndefined();
    expect(kicks).toBe(0);
  });

  it('陸から遠い地点は 400 で、投稿も位置も変えない', async () => {
    const cookie = await login();
    const id = await createPost(cookie, { location: AT_STATION });
    const before = await findLocation(id);
    const res = await send('PUT', `/api/posts/${id}`, {
      cookie,
      body: { ...INPUT, body: '変わらないはず', location: { ...GEO_FIXTURE_POINTS.offshore30km, precision: 'exact' } },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(fieldError('location.error.far-from-land'));
    expect((await handle.db.select().from(posts).where(eq(posts.id, id)))[0]).toMatchObject({ body: INPUT.body, editedAt: null });
    expect(await findLocation(id)).toEqual(before);
  });

  it('他人の投稿に位置を付ける編集は 403 で、位置を書かない', async () => {
    const id = await createPost(await login());
    const other = await login();
    const res = await send('PUT', `/api/posts/${id}`, { cookie: other, body: { ...INPUT, location: AT_STATION } });
    expect(res.status).toBe(403);
    expect(await findLocation(id)).toBeUndefined();
    expect(kicks).toBe(0);
  });
});

describe('区域の表が空のとき（Error Handling）', () => {
  it('位置つきの作成と編集は 503 で投稿を作らず、位置なしの作成と編集はそのまま成功する', async () => {
    const cookie = await login(emptyApp);
    const created = await send('POST', '/api/posts', { cookie, body: { ...INPUT, location: AT_STATION }, target: emptyApp });
    expect(created.status).toBe(503);
    expect(await created.json()).toEqual({ error: { code: 'unavailable', messageKey: 'error.unavailable' } });
    expect(await countOwnPosts(cookie, emptyApp)).toBe(0);

    const id = await createPost(cookie, {}, emptyApp);
    const nullCreated = await createPost(cookie, { location: null }, emptyApp);
    expect(nullCreated).not.toBe(id);
    const edited = await send('PUT', `/api/posts/${id}`, { cookie, body: { ...INPUT, location: AT_STATION }, target: emptyApp });
    expect(edited.status).toBe(503);
    const plainEdit = await send('PUT', `/api/posts/${id}`, { cookie, body: { ...INPUT, body: '位置なしの編集' }, target: emptyApp });
    expect(plainEdit.status).toBe(200);
    const removeEdit = await send('PUT', `/api/posts/${id}`, { cookie, body: { ...INPUT, location: null }, target: emptyApp });
    expect(removeEdit.status).toBe(200);
  });
});

interface DetailBody {
  status: string;
  location?: { public: { effective: string; place: unknown }; weather: unknown; own?: unknown } | null;
}

async function readDetail(id: string, cookie?: string): Promise<{ text: string; body: DetailBody }> {
  const res = await app.request(`/api/posts/${id}`, { headers: cookie === undefined ? {} : { cookie } });
  expect(res.status).toBe(200);
  const text = await res.text();
  return { text, body: JSON.parse(text) as DetailBody };
}

describe('GET /api/posts/:id の location（4.1、4.2、5.8、10.1）', () => {
  it('本人には地点と選んだ精度を返し、ほかの会員と未ログインには公開位置だけを返す', async () => {
    const author = await login();
    const id = await createPost(author, { location: AT_STATION });

    const own = await readDetail(id, author);
    expect(own.body.status).toBe('visible');
    expect(own.body.location).toMatchObject({
      public: { effective: 'fuzzed-1km', place: TOKYO_PLACE },
      weather: { status: 'pending' },
      own: { ...EXACT, precision: 'fuzzed-1km' },
    });

    for (const cookie of [await login(), undefined]) {
      const { text, body } = await readDetail(id, cookie);
      expect(body.status).toBe('visible');
      expect(body.location).toMatchObject({ public: { effective: 'fuzzed-1km', place: TOKYO_PLACE }, weather: { status: 'pending' } });
      expect(body.location).not.toHaveProperty('own');
      expectNoExact(text);
    }
  });

  it('位置のない投稿の詳細は location: null', async () => {
    const id = await createPost(await login());
    expect((await readDetail(id)).body).toMatchObject({ status: 'visible', location: null });
  });

  it('会員だけの投稿を未ログインで、一時非表示の投稿をほかの会員で、削除済みの投稿を読むと、location を付けない', async () => {
    const author = await login();
    const membersOnly = await createPost(author, { guestVisible: false, location: AT_STATION });
    expect((await readDetail(membersOnly)).body).toEqual({ status: 'members-only' });

    const hidden = await createPost(author, { location: AT_STATION });
    await handle.db.update(posts).set({ hiddenAt: NOW }).where(eq(posts.id, hidden));
    expect((await readDetail(hidden, await login())).body).toEqual({ status: 'hidden' });
    // 本人には一時非表示でも visible として位置を返す（070 の判定のまま）
    expect((await readDetail(hidden, author)).body.location).toMatchObject({ own: { ...EXACT } });

    const deleted = await createPost(author, { location: AT_STATION });
    expect((await send('DELETE', `/api/posts/${deleted}`, { cookie: author })).status).toBe(204);
    for (const cookie of [author, await login(), undefined]) {
      const { text, body } = await readDetail(deleted, cookie);
      expect(body).toEqual({ status: 'deleted' });
      expectNoExact(text);
    }
  });
});

interface ListItem {
  id: string;
  place: unknown;
}

describe('一覧の place（9.1、9.2、9.3、10.1）', () => {
  it('新しい投稿と日の投稿の各項目に地名を付け、位置のない投稿は null。丸める前の緯度経度は出さない', async () => {
    const cookie = await login();
    const plain = await createPost(cookie, { targetDate: '2027-03-03' });
    const located = await createPost(cookie, { targetDate: '2027-03-03', location: { ...EXACT, precision: 'exact' } });

    const recent = await app.request('/api/posts/recent');
    const recentText = await recent.text();
    const recentItems = (JSON.parse(recentText) as { posts: ListItem[] }).posts;
    expect(recentItems.find((item) => item.id === located)?.place).toEqual(TOKYO_PLACE);
    expect(recentItems.find((item) => item.id === plain)?.place).toBeNull();
    expect(recentItems.every((item) => 'place' in item)).toBe(true);
    expectNoExact(recentText);

    const byDate = await app.request('/api/posts?date=2027-03-03');
    const byDateText = await byDate.text();
    const items = (JSON.parse(byDateText) as { items: ListItem[] }).items;
    expect(items.map((item) => [item.id, item.place])).toEqual([
      [located, TOKYO_PLACE],
      [plain, null],
    ]);
    expectNoExact(byDateText);
  });

  it('自分の投稿の一覧の各項目に地名を付け、削除済みの項目は null。丸める前の緯度経度は出さない', async () => {
    const cookie = await login();
    const kept = await createPost(cookie, { location: AT_STATION });
    const deleted = await createPost(cookie, { location: AT_STATION });
    const plain = await createPost(cookie);
    expect((await send('DELETE', `/api/posts/${deleted}`, { cookie })).status).toBe(204);

    const res = await app.request('/api/me/posts', { headers: { cookie } });
    expect(res.status).toBe(200);
    const text = await res.text();
    const items = (JSON.parse(text) as { items: ListItem[] }).items;
    const placeOf = (id: string) => items.find((item) => item.id === id)?.place;
    expect(placeOf(kept)).toEqual(TOKYO_PLACE);
    expect(placeOf(deleted)).toBeNull();
    expect(placeOf(plain)).toBeNull();
    expect(items).toHaveLength(3);
    expectNoExact(text);
  });
});
