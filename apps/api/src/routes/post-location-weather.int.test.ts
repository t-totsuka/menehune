// LocationRoute（design.md「LocationRoute」）を、API のアプリ全体と、fixture の区域を入れた一時の DB で確かめる。
// 地点の確かめ（POST /api/locations/preview）：地名、実際の精度、国外かどうかを返すこと（2.5、13.4）、
// 会員だけ（401）、同じ origin だけ（403）、範囲の外と陸から遠い地点は fields.location の 400（1.13、1.14）、
// 入力の形の誤りも fields.location の 400、区域の表が空なら 503（Error Handling）。
// 区域の形（GET /api/geo/areas/:kind/:code、/api/geo/countries/:code）：未ログインでも 1 日のキャッシュの指定つきで返り、
// ないコードと知らない kind は 404（5.4）
import { fileURLToPath } from 'node:url';
import { createDb, runMigrations, sql, type DbHandle } from '@menehune/db';
import { createTempDatabase, GEO_FIXTURE_POINTS, loadGeoFixture } from '@menehune/db/test-support';
import { SESSION_COOKIE_NAMES } from '@menehune/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createLogger } from '../http/logger';
import { TEST_WEB_ORIGIN, testAppDeps } from '../test-support';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const FOREIGN_ORIGIN = 'https://evil.example';
const PREVIEW = '/api/locations/preview';

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let app: ReturnType<typeof createApp>;
/** 区域を入れない一時の DB（データを取り込む前の 503 を確かめる） */
let emptyDatabase: Awaited<ReturnType<typeof createTempDatabase>>;
let emptyHandle: DbHandle;
let emptyApp: ReturnType<typeof createApp>;
/** アプリが出したログの行 */
const logLines: string[] = [];
let subjectSeq = 0;

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  await loadGeoFixture(database.url);
  handle = createDb(database.url);
  const logger = createLogger((line) => logLines.push(line));
  app = createApp(testAppDeps(handle, logger, { auth: { testLogin: true } }));
  emptyDatabase = await createTempDatabase();
  await runMigrations(emptyDatabase.url, MIGRATIONS);
  emptyHandle = createDb(emptyDatabase.url);
  emptyApp = createApp(testAppDeps(emptyHandle, logger, { auth: { testLogin: true } }));
}, 60_000);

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
    body: JSON.stringify({ subject: `google-sub-location-route-${String(subjectSeq).padStart(8, '0')}`, name: '星を見る人' }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAMES[0]}=`));
  expect(cookie).toBeDefined();
  return (cookie ?? '').split(';')[0] ?? '';
}

function preview(body: unknown, options: { cookie?: string; origin?: string | null; target?: typeof app; rawBody?: string } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.cookie !== undefined) headers.cookie = options.cookie;
  if (options.origin !== null) headers.origin = options.origin ?? TEST_WEB_ORIGIN;
  return (options.target ?? app).request(PREVIEW, { method: 'POST', headers, body: options.rawBody ?? JSON.stringify(body) });
}

const fieldError = (key: string) => ({ error: { code: 'bad_request', messageKey: 'error.validation', fields: { location: key } } });

describe('POST /api/locations/preview（1.14、2.5、13.4）', () => {
  it('国内の地点は、地名、実際の精度、abroad: false を返し、保存させない', async () => {
    const cookie = await login();
    const res = await preview({ ...GEO_FIXTURE_POINTS.chiyoda, precision: 'municipality' }, { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      place: { country: { code: 'JP', ja: '日本', en: 'Japan' }, prefecture: { code: '13', ja: '東京都' }, municipality: '千代田区' },
      effective: 'municipality',
      abroad: false,
    });
  });

  it('国外の地点で「市区町村」を選ぶと、国として公開する（effective: country、abroad: true）', async () => {
    const cookie = await login();
    const res = await preview({ ...GEO_FIXTURE_POINTS.seoul, precision: 'municipality' }, { cookie });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { place: { country: { code: string } }; effective: string; abroad: boolean };
    expect(body).toMatchObject({ effective: 'country', abroad: true, place: { country: { code: 'KR' }, prefecture: null, municipality: null } });
  });

  it('未ログインは 401', async () => {
    const res = await preview({ ...GEO_FIXTURE_POINTS.chiyoda, precision: 'exact' });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: 'unauthorized', messageKey: 'error.login-required' } });
  });

  it('別の origin からと、Origin のない要求は 403', async () => {
    const cookie = await login();
    for (const origin of [FOREIGN_ORIGIN, null]) {
      const res = await preview({ ...GEO_FIXTURE_POINTS.chiyoda, precision: 'exact' }, { cookie, origin });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: { code: 'forbidden', messageKey: 'error.no-permission' } });
    }
  });

  it('陸から遠い地点は、fields.location が location.error.far-from-land の 400', async () => {
    const cookie = await login();
    const res = await preview({ ...GEO_FIXTURE_POINTS.offshore30km, precision: 'exact' }, { cookie });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(fieldError('location.error.far-from-land'));
  });

  it('範囲の外の緯度経度は、fields.location が location.error.out-of-range の 400', async () => {
    const cookie = await login();
    for (const point of [
      { latitude: 90.000001, longitude: 0 },
      { latitude: 0, longitude: -180.5 },
    ]) {
      const res = await preview({ ...point, precision: 'exact' }, { cookie });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual(fieldError('location.error.out-of-range'));
    }
  });

  it('小数 7 桁の緯度経度、数でない値、本文が JSON でないときも、fields.location の 400', async () => {
    const cookie = await login();
    for (const body of [
      { latitude: 35.6812361, longitude: 139.767125, precision: 'exact' },
      { latitude: '35.68', longitude: 139.76, precision: 'exact' },
      { longitude: 139.76, precision: 'exact' },
    ]) {
      const res = await preview(body, { cookie });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual(fieldError('location.error.out-of-range'));
    }
    const malformed = await preview(undefined, { cookie, rawBody: '{"latitude":' });
    expect(malformed.status).toBe(400);
  });

  it('精度が一覧にないときは、fields.location が location.error.precision-invalid の 400', async () => {
    const cookie = await login();
    const res = await preview({ ...GEO_FIXTURE_POINTS.chiyoda, precision: 'city' }, { cookie });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(fieldError('location.error.precision-invalid'));
  });

  it('区域の表が空なら 503（error.unavailable）で、ログは geo data missing だけ（座標を出さない）', async () => {
    const cookie = await login(emptyApp);
    const before = logLines.length;
    const res = await preview({ ...GEO_FIXTURE_POINTS.chiyoda, precision: 'exact' }, { cookie, target: emptyApp });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: 'unavailable', messageKey: 'error.unavailable' } });
    const lines = logLines.slice(before).join('\n');
    expect(lines).toContain('geo data missing');
    expect(lines).not.toContain('unhandled error');
    expect(lines).not.toContain(String(GEO_FIXTURE_POINTS.chiyoda.latitude));
    expect(lines).not.toContain(String(GEO_FIXTURE_POINTS.chiyoda.longitude));
  });
});

describe('GET /api/geo/areas/:kind/:code と /api/geo/countries/:code（5.4）', () => {
  it.each([
    { path: '/api/geo/areas/municipality/13101', kind: 'municipality', code: '13101' },
    { path: '/api/geo/areas/prefecture/13', kind: 'prefecture', code: '13' },
    { path: '/api/geo/countries/KR', kind: 'country', code: 'KR' },
  ])('$path は未ログインでも形を返し、1 日のキャッシュを指定する', async ({ path, kind, code }) => {
    const res = await app.request(path);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
    const body = (await res.json()) as { code: string; kind: string; geometry: { type: string; coordinates: unknown[] } };
    expect(body).toMatchObject({ code, kind, geometry: { type: 'MultiPolygon' } });
    expect(body.geometry.coordinates.length).toBeGreaterThan(0);
  });

  it.each([
    '/api/geo/areas/municipality/99999',
    '/api/geo/areas/prefecture/99',
    // kind ごとの表から引く（市区町村のコードで都道府県を引かない）
    '/api/geo/areas/prefecture/13101',
    '/api/geo/countries/ZZ',
    // 知らない kind（国は /api/geo/countries から読む）
    '/api/geo/areas/country/JP',
    '/api/geo/areas/city/13101',
  ])('%s は 404 で、キャッシュを指定しない', async (path) => {
    const res = await app.request(path);
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).not.toBe('public, max-age=86400');
    expect(await res.json()).toEqual({ error: { code: 'not_found', messageKey: 'error.not-found' } });
  });
});

describe('DB の誤りのログに座標を出さない（4.3、Security、Monitoring）', () => {
  /** 市区町村の geom の列の名前を変えた一時の DB（区域の有無の確かめは通り、座標で引く問い合わせだけが失敗する） */
  let brokenDatabase: Awaited<ReturnType<typeof createTempDatabase>>;
  let brokenHandle: DbHandle;
  let brokenApp: ReturnType<typeof createApp>;
  const brokenLogLines: string[] = [];

  beforeAll(async () => {
    brokenDatabase = await createTempDatabase();
    await runMigrations(brokenDatabase.url, MIGRATIONS);
    await loadGeoFixture(brokenDatabase.url);
    brokenHandle = createDb(brokenDatabase.url);
    await brokenHandle.db.execute(sql`alter table geo_municipalities rename column geom to geom_renamed`);
    brokenApp = createApp(testAppDeps(brokenHandle, createLogger((line) => brokenLogLines.push(line)), { auth: { testLogin: true } }));
  }, 60_000);

  afterAll(async () => {
    await brokenHandle.close();
    await brokenDatabase.drop();
  });

  it('地点の確かめの問い合わせが失敗すると 500 で答え、ログには問い合わせの文だけを出して座標を出さない', async () => {
    const cookie = await login(brokenApp);
    brokenLogLines.length = 0;
    const res = await preview({ latitude: 35.93, longitude: 138.47, precision: 'exact' }, { cookie, target: brokenApp });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: 'internal', messageKey: 'error.server' } });
    const errorLine = brokenLogLines.find((line) => line.includes('"unhandled error"'));
    expect(errorLine).toBeDefined();
    // 誤りの種類と問い合わせの文は残す（調べられるように）
    expect(errorLine).toContain('geo_municipalities');
    for (const line of brokenLogLines) {
      expect(line).not.toContain('35.93');
      expect(line).not.toContain('138.47');
    }
  });
});
