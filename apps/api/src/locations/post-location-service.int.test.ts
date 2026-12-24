// 位置のサービス（design.md「PostLocationService」）の、入力の確かめと保存を、fixture の区域を入れた一時の DB で確かめる。
// 投稿は 070 の PostStore に差し込み口（hookFor）を渡して作る・編集する。
// 範囲の外と陸から遠い地点を拒むこと（1.13、1.14）、フォーム用の確かめ（2.5、3.7、3.8）、
// 公開位置と地名の写しと時刻帯を書くこと（3.1–3.8、3.11）、精度だけを変えても円が同じこと（2.6、3.4）、
// 同じ会員の同じマスの 2 地点が同じ円になること（3.3）、天気の行の作り直しと保持（7.1–7.3）、
// 位置を外すと位置と天気が消えること（1.10、1.12）、ログに座標と地名がないこと（4.3）を確かめる。
// 詳細の読み出し（forPost）では、地点を本人にだけ返し、ほかの人の応答のどこにも地点がないこと（4.1、4.2）、
// 天気の状態と「国」の天気なし（7.3）、削除済みの投稿の位置を返さないこと（10.1）を、
// 一覧の読み出し（placesFor）では、地名の材料をまとめて返し、位置のない投稿を入れないこと（9.1–9.3、10.1）を確かめる
import { fileURLToPath } from 'node:url';
import {
  createDb,
  eq,
  geoMunicipalities,
  geoPrefectures,
  postLocations,
  postWeather,
  runMigrations,
  users,
  type DbHandle,
} from '@menehune/db';
import { createTempDatabase, GEO_FIXTURE_POINTS, loadGeoFixture } from '@menehune/db/test-support';
import type { LatLon, LocationInput, LocationPrecision } from '@menehune/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Member } from '../auth/members';
import { createLogger } from '../http/logger';
import { createNoticeStore } from '../posts/notice-store';
import { createPostStore, type PostInput, type PostStore } from '../posts/post-store';
import { createGeoLookup, type GeoLookup } from './geo-lookup';
import { createPostLocationService, type PostLocationService, type PreparedLocation } from './post-location-service';
import { distanceMeters, fuzzedCenter, memberFuzzKey } from './public-location';
import { createTimeZoneLookup } from './time-zone';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const FUZZ_SECRET = 'test-location-fuzz-secret-0123456789abcdef';
// 投稿の作成の日時（正時ではない。天気の時刻は 12:00 に切り下げる）
const CREATED_AT = new Date('2026-12-18T12:34:56.789Z');
const CREATED_HOUR = new Date('2026-12-18T12:00:00Z');
const MINUTE_MS = 60 * 1000;

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let geo: GeoLookup;
let store: PostStore;
let service: PostLocationService;
/** サービスとストアが出したログの行 */
const logLines: string[] = [];

async function createMember(): Promise<Member> {
  const [user] = await handle.db
    .insert(users)
    .values({ name: '星を見る人', email: `${crypto.randomUUID()}@member.invalid` })
    .returning({ id: users.id });
  if (!user) throw new Error('user not created');
  return {
    id: user.id,
    displayName: '星を見る人',
    isAdmin: false,
    locale: 'ja',
    settings: { defaultGuestVisible: true, defaultLocationPrecision: 'exact', replyNotices: true },
  };
}

function postInput(values: Partial<PostInput> = {}): PostInput {
  return { targetDate: '2026-12-18', body: '星がよく見えた', guestVisible: true, ...values };
}

async function prepared(point: LatLon, precision: LocationPrecision): Promise<PreparedLocation> {
  const result = await service.prepare({ ...point, precision });
  if (!result.ok) throw new Error(`not prepared: ${result.reason}`);
  if (!result.prepared) throw new Error('prepared is null');
  return result.prepared;
}

/** 位置つきの投稿を作る */
async function createWithLocation(member: Member, point: LatLon, precision: LocationPrecision, now = CREATED_AT): Promise<string> {
  const location = await prepared(point, precision);
  const result = await store.create(member, postInput(), now, service.hookFor(member.id, location, 'create'));
  if (!result.ok) throw new Error(`not created: ${result.error}`);
  return result.value.id;
}

/** 投稿を編集する（location が null なら位置を外す） */
async function updateWith(
  member: Member,
  postId: string,
  location: { point: LatLon; precision: LocationPrecision } | null,
  now: Date,
  values: Partial<PostInput> = {},
): Promise<void> {
  const value = location === null ? null : await prepared(location.point, location.precision);
  const result = await store.update(member, postId, postInput(values), now, service.hookFor(member.id, value, 'update'));
  if (!result.ok) throw new Error(`not updated: ${result.error}`);
}

async function locationOf(postId: string) {
  const [row] = await handle.db.select().from(postLocations).where(eq(postLocations.postId, postId));
  return row ?? null;
}

async function weatherOf(postId: string) {
  const [row] = await handle.db.select().from(postWeather).where(eq(postWeather.postId, postId));
  return row ?? null;
}

/** 同じ会員の鍵で、point と同じ円の中心になる、point から 10 m 以上離れた点を探す */
function sameCellNeighbor(point: LatLon, memberId: string): LatLon {
  const key = memberFuzzKey(FUZZ_SECRET, memberId);
  const center = fuzzedCenter(point, key);
  for (const [dLat, dLon] of [
    [0.0002, 0],
    [-0.0002, 0],
    [0, 0.0002],
    [0, -0.0002],
    [0.0002, 0.0002],
    [-0.0002, -0.0002],
  ] as const) {
    const neighbor = { latitude: point.latitude + dLat, longitude: point.longitude + dLon };
    const c = fuzzedCenter(neighbor, key);
    if (c.latitude === center.latitude && c.longitude === center.longitude) return neighbor;
  }
  throw new Error('no neighbor in the same cell');
}

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  await loadGeoFixture(database.url);
  handle = createDb(database.url);
  const logger = createLogger((line) => logLines.push(line));
  geo = createGeoLookup(handle.db);
  store = createPostStore(handle.db, { notices: createNoticeStore(handle.db), logger });
  service = createPostLocationService({
    db: handle.db,
    geo,
    timeZones: createTimeZoneLookup(),
    logger,
    fuzzSecret: FUZZ_SECRET,
  });
}, 60_000);

afterAll(async () => {
  await handle?.close();
  await database?.drop();
});

describe('prepare', () => {
  it('null は位置を外す指定として受ける (1.10)', async () => {
    expect(await service.prepare(null)).toEqual({ ok: true, prepared: null });
  });

  it.each([
    { latitude: 90.000001, longitude: 139 },
    { latitude: -90.5, longitude: 139 },
    { latitude: 35, longitude: 180.000001 },
    { latitude: 35, longitude: -181 },
    { latitude: Number.NaN, longitude: 139 },
  ])('範囲の外の緯度経度 %o を拒む (1.13)', async (point) => {
    expect(await service.prepare({ ...point, precision: 'exact' })).toEqual({ ok: false, reason: 'out-of-range' });
  });

  it('陸から 22 km より遠い地点を拒む (1.14)', async () => {
    expect(await service.prepare({ ...GEO_FIXTURE_POINTS.offshore30km, precision: 'exact' })).toEqual({
      ok: false,
      reason: 'far-from-land',
    });
  });

  it('受け付けた地点は、地点、選んだ精度、区域の判定を返す', async () => {
    const result = await service.prepare({ ...GEO_FIXTURE_POINTS.chiyoda, precision: 'municipality' });
    expect(result).toMatchObject({
      ok: true,
      prepared: {
        exact: GEO_FIXTURE_POINTS.chiyoda,
        chosen: 'municipality',
        resolution: { kind: 'domestic', municipality: { code: '13101', name: '千代田区' } },
      },
    });
  });
});

describe('preview', () => {
  it('国内の地点は、地名、実際の精度、国外でないことを返す (3.8)', async () => {
    expect(await service.preview({ ...GEO_FIXTURE_POINTS.chiyoda, precision: 'fuzzed-1km' })).toEqual({
      ok: true,
      value: {
        place: { country: { code: 'JP', ja: '日本', en: 'Japan' }, prefecture: { code: '13', ja: '東京都' }, municipality: '千代田区' },
        effective: 'fuzzed-1km',
        abroad: false,
      },
    });
    expect(await service.preview({ ...GEO_FIXTURE_POINTS.yokohama, precision: 'prefecture' })).toEqual({
      ok: true,
      value: {
        place: { country: { code: 'JP', ja: '日本', en: 'Japan' }, prefecture: { code: '14', ja: '神奈川県' }, municipality: null },
        effective: 'prefecture',
        abroad: false,
      },
    });
  });

  it('国外で「市区町村」を選ぶと、実際の精度は「国」で、地名は国名だけになる (2.5、3.7)', async () => {
    expect(await service.preview({ ...GEO_FIXTURE_POINTS.seoul, precision: 'municipality' })).toEqual({
      ok: true,
      value: {
        place: { country: { code: 'KR', ja: '大韓民国', en: 'South Korea' }, prefecture: null, municipality: null },
        effective: 'country',
        abroad: true,
      },
    });
  });

  it('範囲の外と陸から遠い地点を拒む (1.13、1.14)', async () => {
    expect(await service.preview({ latitude: 91, longitude: 0, precision: 'exact' })).toEqual({ ok: false, reason: 'out-of-range' });
    expect(await service.preview({ ...GEO_FIXTURE_POINTS.offshore30km, precision: 'exact' })).toEqual({
      ok: false,
      reason: 'far-from-land',
    });
  });
});

describe('保存の差し込み口', () => {
  it('位置つきの作成で、公開位置、地名の写し、時刻帯、精度を書き、取得を待つ天気の行を作る (3.1、3.2、3.11、7.1)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'exact');

    expect(await locationOf(postId)).toEqual({
      postId,
      exact: GEO_FIXTURE_POINTS.chiyoda,
      chosenPrecision: 'exact',
      effectivePrecision: 'exact',
      publicPoint: GEO_FIXTURE_POINTS.chiyoda,
      areaCode: null,
      countryCode: 'JP',
      countryNameJa: '日本',
      countryNameEn: 'Japan',
      prefectureCode: '13',
      prefectureName: '東京都',
      municipalityName: '千代田区',
      timeZone: 'Asia/Tokyo',
      updatedAt: CREATED_AT,
    });
    expect(await weatherOf(postId)).toEqual({
      postId,
      status: 'pending',
      observedAt: CREATED_HOUR,
      requestedAt: CREATED_AT,
      nextAttemptAt: CREATED_AT,
      attempts: 0,
      condition: null,
      temperatureC: null,
      humidityPercent: null,
      windSpeedMs: null,
    });
  });

  it('「市区町村」は区域のコードと代表点を公開位置にする (3.5)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.yokohama, 'municipality');
    const resolution = await geo.resolve(GEO_FIXTURE_POINTS.yokohama);
    if (resolution.kind !== 'domestic') throw new Error('expected domestic');

    expect(await locationOf(postId)).toMatchObject({
      effectivePrecision: 'municipality',
      areaCode: '14100',
      publicPoint: resolution.municipality.point,
      municipalityName: '横浜市',
      prefectureName: '神奈川県',
      timeZone: 'Asia/Tokyo',
    });
  });

  it('「約 1 km」は会員の鍵とマスで決まる中心を公開位置にし、地点から 1000 m 未満 (3.3)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'fuzzed-1km');
    const row = await locationOf(postId);
    const expected = fuzzedCenter(GEO_FIXTURE_POINTS.chiyoda, memberFuzzKey(FUZZ_SECRET, member.id));

    expect(row?.effectivePrecision).toBe('fuzzed-1km');
    expect(row?.publicPoint).toEqual(expected);
    expect(row?.publicPoint).not.toEqual(GEO_FIXTURE_POINTS.chiyoda);
    expect(distanceMeters(row!.publicPoint!, GEO_FIXTURE_POINTS.chiyoda)).toBeLessThan(1000);
  });

  it('精度を「約 1 km」→「市区町村」→「約 1 km」と変えても、円が同じ (2.6、3.4)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'fuzzed-1km');
    const first = (await locationOf(postId))?.publicPoint;

    await updateWith(member, postId, { point: GEO_FIXTURE_POINTS.chiyoda, precision: 'municipality' }, new Date(CREATED_AT.getTime() + MINUTE_MS));
    expect(await locationOf(postId)).toMatchObject({ effectivePrecision: 'municipality', areaCode: '13101' });

    await updateWith(member, postId, { point: GEO_FIXTURE_POINTS.chiyoda, precision: 'fuzzed-1km' }, new Date(CREATED_AT.getTime() + 2 * MINUTE_MS));
    const again = await locationOf(postId);
    expect(again?.effectivePrecision).toBe('fuzzed-1km');
    expect(again?.publicPoint).toEqual(first);
  });

  it('同じ会員の同じマスの近い 2 地点は同じ円になり、別の会員では別の円になる (3.3)', async () => {
    const member = await createMember();
    const other = await createMember();
    const neighbor = sameCellNeighbor(GEO_FIXTURE_POINTS.chiyoda, member.id);

    const a = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'fuzzed-1km');
    const b = await createWithLocation(member, neighbor, 'fuzzed-1km');
    const c = await createWithLocation(other, GEO_FIXTURE_POINTS.chiyoda, 'fuzzed-1km');

    const centerA = (await locationOf(a))?.publicPoint;
    expect((await locationOf(b))?.exact).toEqual(neighbor);
    expect((await locationOf(b))?.publicPoint).toEqual(centerA);
    expect((await locationOf(c))?.publicPoint).not.toEqual(centerA);
  });

  it('本文だけの保存（地点と選んだ精度が同じ）では、天気の行とその状態を保つ (7.2)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'fuzzed-1km');
    // 天気の処理が取得を済ませた状態にする
    await handle.db
      .update(postWeather)
      .set({ status: 'available', condition: 'clear', temperatureC: 3.5, humidityPercent: 60, windSpeedMs: 2.1, attempts: 1 })
      .where(eq(postWeather.postId, postId));
    const before = await weatherOf(postId);

    const later = new Date(CREATED_AT.getTime() + 30 * MINUTE_MS);
    await updateWith(member, postId, { point: GEO_FIXTURE_POINTS.chiyoda, precision: 'fuzzed-1km' }, later, { body: '本文だけを直した' });

    expect(await weatherOf(postId)).toEqual(before);
    expect((await locationOf(postId))?.updatedAt).toEqual(later);
  });

  it('区域のデータを更新したあとの本文だけの保存では、地名の写しと区域のコードを変えない (3.11)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'municipality');
    const before = await locationOf(postId);
    if (!before?.areaCode || !before.prefectureCode) throw new Error('no municipality saved');

    // 区域のデータの入れ直しで、市区町村と都道府県の名前が変わったことにする（あとで元に戻す）
    const [municipality] = await handle.db.select().from(geoMunicipalities).where(eq(geoMunicipalities.code, before.areaCode));
    const [prefecture] = await handle.db.select().from(geoPrefectures).where(eq(geoPrefectures.code, before.prefectureCode));
    if (!municipality || !prefecture) throw new Error('area not found');
    await handle.db.update(geoMunicipalities).set({ name: '新しい区の名前' }).where(eq(geoMunicipalities.code, municipality.code));
    await handle.db.update(geoPrefectures).set({ name: '新しい県の名前' }).where(eq(geoPrefectures.code, prefecture.code));
    try {
      const later = new Date(CREATED_AT.getTime() + 30 * MINUTE_MS);
      await updateWith(member, postId, { point: GEO_FIXTURE_POINTS.chiyoda, precision: 'municipality' }, later, { body: '本文だけを直した' });

      expect(await locationOf(postId)).toEqual({ ...before, updatedAt: later });
    } finally {
      await handle.db.update(geoMunicipalities).set({ name: municipality.name }).where(eq(geoMunicipalities.code, municipality.code));
      await handle.db.update(geoPrefectures).set({ name: prefecture.name }).where(eq(geoPrefectures.code, prefecture.code));
    }
  });

  it('ずらしの鍵を替えたあとの本文だけの保存では、「約 1 km」の円を動かさない (3.4)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'fuzzed-1km');
    const before = await locationOf(postId);

    const rotated = createPostLocationService({
      db: handle.db,
      geo,
      timeZones: createTimeZoneLookup(),
      logger: createLogger(() => {}),
      fuzzSecret: 'rotated-location-fuzz-secret-0123456789abcdef',
    });
    const location = await rotated.prepare({ ...GEO_FIXTURE_POINTS.chiyoda, precision: 'fuzzed-1km' });
    if (!location.ok || !location.prepared) throw new Error('not prepared');
    const later = new Date(CREATED_AT.getTime() + 30 * MINUTE_MS);
    const result = await store.update(
      member,
      postId,
      postInput({ body: '本文だけを直した' }),
      later,
      rotated.hookFor(member.id, location.prepared, 'update'),
    );
    if (!result.ok) throw new Error(`not updated: ${result.error}`);

    expect(await locationOf(postId)).toEqual({ ...before, updatedAt: later });
  });

  it('地点を変えると天気を作り直す。作り直した天気の時刻は、最初の作成の日時の正時 (7.2)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'exact');
    await handle.db
      .update(postWeather)
      .set({ status: 'unavailable', attempts: 9 })
      .where(eq(postWeather.postId, postId));

    const later = new Date(CREATED_AT.getTime() + 3 * 60 * MINUTE_MS);
    await updateWith(member, postId, { point: GEO_FIXTURE_POINTS.chuo, precision: 'exact' }, later);

    expect(await locationOf(postId)).toMatchObject({ exact: GEO_FIXTURE_POINTS.chuo, municipalityName: '中央区' });
    expect(await weatherOf(postId)).toMatchObject({
      status: 'pending',
      observedAt: CREATED_HOUR,
      requestedAt: later,
      nextAttemptAt: later,
      attempts: 0,
      condition: null,
    });
  });

  it('選んだ精度を変えると天気を作り直す (7.2)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'exact');
    await handle.db.update(postWeather).set({ status: 'unavailable', attempts: 9 }).where(eq(postWeather.postId, postId));

    const later = new Date(CREATED_AT.getTime() + 5 * MINUTE_MS);
    await updateWith(member, postId, { point: GEO_FIXTURE_POINTS.chiyoda, precision: 'prefecture' }, later);

    expect(await weatherOf(postId)).toMatchObject({ status: 'pending', requestedAt: later, observedAt: CREATED_HOUR, attempts: 0 });
  });

  it('「国」では天気の行を作らず、公開位置の点と時刻帯は null (7.3)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'country');

    expect(await locationOf(postId)).toMatchObject({
      effectivePrecision: 'country',
      publicPoint: null,
      timeZone: null,
      areaCode: null,
      countryCode: 'JP',
      prefectureCode: null,
      prefectureName: null,
      municipalityName: null,
    });
    expect(await weatherOf(postId)).toBeNull();

    // 「国」から点のある精度に変えると、天気の行を作る
    const later = new Date(CREATED_AT.getTime() + MINUTE_MS);
    await updateWith(member, postId, { point: GEO_FIXTURE_POINTS.chiyoda, precision: 'municipality' }, later);
    expect(await weatherOf(postId)).toMatchObject({ status: 'pending', requestedAt: later });

    // 点のある精度から「国」に変えると、天気の行を消す
    await updateWith(member, postId, { point: GEO_FIXTURE_POINTS.chiyoda, precision: 'country' }, new Date(later.getTime() + MINUTE_MS));
    expect(await weatherOf(postId)).toBeNull();
  });

  it('国外で「市区町村」を選ぶと「国」として保存し、天気を作らない (2.5、3.7)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.seoul, 'municipality');

    expect(await locationOf(postId)).toMatchObject({
      chosenPrecision: 'municipality',
      effectivePrecision: 'country',
      publicPoint: null,
      timeZone: null,
      countryCode: 'KR',
      countryNameJa: '大韓民国',
      countryNameEn: 'South Korea',
      prefectureCode: null,
      municipalityName: null,
    });
    expect(await weatherOf(postId)).toBeNull();
  });

  it('国外の「正確な地点」は、geo-tz の時刻帯を書く (3.2)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.seoul, 'exact');

    expect(await locationOf(postId)).toMatchObject({
      effectivePrecision: 'exact',
      publicPoint: GEO_FIXTURE_POINTS.seoul,
      timeZone: 'Asia/Seoul',
      countryCode: 'KR',
      prefectureCode: null,
    });
    expect(await weatherOf(postId)).toMatchObject({ status: 'pending' });
  });

  it('外す指定で、位置と天気を消す (1.10、1.12)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'exact');

    await updateWith(member, postId, null, new Date(CREATED_AT.getTime() + MINUTE_MS));

    expect(await locationOf(postId)).toBeNull();
    expect(await weatherOf(postId)).toBeNull();
  });

  it('作成のときに位置がなければ、何も書かない', async () => {
    const member = await createMember();
    const result = await store.create(member, postInput(), CREATED_AT, service.hookFor(member.id, null, 'create'));
    if (!result.ok) throw new Error('not created');
    expect(await locationOf(result.value.id)).toBeNull();
  });

  it('ログは投稿の id だけで、緯度経度と地名を出さない (4.3)', async () => {
    logLines.length = 0;
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.tokyoStation, 'fuzzed-1km');
    await updateWith(member, postId, null, new Date(CREATED_AT.getTime() + MINUTE_MS));

    const entries = logLines.map((line) => JSON.parse(line) as Record<string, unknown>);
    const saved = entries.filter((entry) => entry['msg'] === 'location saved');
    const removed = entries.filter((entry) => entry['msg'] === 'location removed');
    expect(saved).toHaveLength(1);
    expect(removed).toHaveLength(1);
    for (const entry of [...saved, ...removed]) {
      expect(Object.keys(entry).sort()).toEqual(['level', 'msg', 'postId', 'time']);
      expect(entry['postId']).toBe(postId);
    }
    const all = logLines.join('\n');
    const center = (await prepared(GEO_FIXTURE_POINTS.tokyoStation, 'fuzzed-1km')).exact;
    const fuzzed = fuzzedCenter(center, memberFuzzKey(FUZZ_SECRET, member.id));
    for (const needle of [
      String(GEO_FIXTURE_POINTS.tokyoStation.latitude),
      String(GEO_FIXTURE_POINTS.tokyoStation.longitude),
      String(fuzzed.latitude),
      String(fuzzed.longitude),
      '千代田区',
      '東京都',
      'latitude',
      'longitude',
    ]) {
      expect(all).not.toContain(needle);
    }
  });
});

describe('forPost（詳細の読み出し）', () => {
  const JAPAN = { code: 'JP', ja: '日本', en: 'Japan' };
  const TOKYO = { code: '13', ja: '東京都' };

  it('位置がなければ null（「なし」）', async () => {
    const member = await createMember();
    const result = await store.create(member, postInput(), CREATED_AT);
    if (!result.ok) throw new Error('not created');
    expect(await service.forPost(result.value.id, true)).toBeNull();
    expect(await service.forPost(result.value.id, false)).toBeNull();
  });

  it('本人には、公開位置、天気の状態、地点と選んだ精度を返す (4.1)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.tokyoStation, 'fuzzed-1km');
    const center = fuzzedCenter(GEO_FIXTURE_POINTS.tokyoStation, memberFuzzKey(FUZZ_SECRET, member.id));

    expect(await service.forPost(postId, true)).toEqual({
      public: {
        effective: 'fuzzed-1km',
        center,
        radiusMeters: 1000,
        place: { country: JAPAN, prefecture: TOKYO, municipality: '千代田区' },
        domestic: true,
        timeZone: 'Asia/Tokyo',
      },
      weather: { status: 'pending' },
      own: { ...GEO_FIXTURE_POINTS.tokyoStation, precision: 'fuzzed-1km' },
    });
  });

  it('本人でなければ地点の欄がなく、応答のどこにも丸める前の緯度経度がない (4.1、4.2)', async () => {
    const member = await createMember();
    const exact = GEO_FIXTURE_POINTS.tokyoStation;
    const fuzzed = await createWithLocation(member, exact, 'fuzzed-1km');
    const municipality = await createWithLocation(member, exact, 'municipality');
    const country = await createWithLocation(member, exact, 'country');

    for (const postId of [fuzzed, municipality, country]) {
      const view = await service.forPost(postId, false);
      expect(view).not.toBeNull();
      expect(Object.keys(view!).sort()).toEqual(['public', 'weather']);
      const json = JSON.stringify(view);
      expect(json).not.toContain(String(exact.latitude));
      expect(json).not.toContain(String(exact.longitude));
      // 小数 5 桁に丸めた値（「約 1 km」の中心と同じ桁）も入らない
      expect(json).not.toContain(exact.latitude.toFixed(5));
      expect(json).not.toContain(exact.longitude.toFixed(5));
    }
  });

  it('「市区町村」は区域のコードと代表点を返す (4.2)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.yokohama, 'municipality');
    const resolution = await geo.resolve(GEO_FIXTURE_POINTS.yokohama);
    if (resolution.kind !== 'domestic') throw new Error('expected domestic');

    expect(await service.forPost(postId, false)).toEqual({
      public: {
        effective: 'municipality',
        areaCode: '14100',
        point: resolution.municipality.point,
        place: { country: JAPAN, prefecture: { code: '14', ja: '神奈川県' }, municipality: '横浜市' },
        domestic: true,
        timeZone: 'Asia/Tokyo',
      },
      weather: { status: 'pending' },
    });
  });

  it('「正確な地点」を選んだ投稿は、ほかの人にも地点を公開位置として返す (4.2)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.seoul, 'exact');

    expect(await service.forPost(postId, false)).toEqual({
      public: {
        effective: 'exact',
        point: GEO_FIXTURE_POINTS.seoul,
        place: { country: { code: 'KR', ja: '大韓民国', en: 'South Korea' }, prefecture: null, municipality: null },
        domestic: false,
        timeZone: 'Asia/Seoul',
      },
      weather: { status: 'pending' },
    });
  });

  it('「国」は点を持たず、天気は null (7.3)', async () => {
    const member = await createMember();
    const domestic = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'country');
    const abroad = await createWithLocation(member, GEO_FIXTURE_POINTS.seoul, 'municipality');

    expect(await service.forPost(domestic, true)).toEqual({
      public: { effective: 'country', countryCode: 'JP', place: { country: JAPAN, prefecture: null, municipality: null }, domestic: true },
      weather: null,
      own: { ...GEO_FIXTURE_POINTS.chiyoda, precision: 'country' },
    });
    expect(await service.forPost(abroad, false)).toEqual({
      public: {
        effective: 'country',
        countryCode: 'KR',
        place: { country: { code: 'KR', ja: '大韓民国', en: 'South Korea' }, prefecture: null, municipality: null },
        domestic: false,
      },
      weather: null,
    });
    // 本人には、国外の読み替えの前の、選んだ精度を返す
    expect((await service.forPost(abroad, true))?.own).toEqual({ ...GEO_FIXTURE_POINTS.seoul, precision: 'municipality' });
  });

  it('天気の状態（取得できない、取得済み）を返す。取得済みの値は桁をそろえる (7.4、7.8)', async () => {
    const member = await createMember();
    const unavailable = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'exact');
    const available = await createWithLocation(member, GEO_FIXTURE_POINTS.chuo, 'prefecture');
    await handle.db.update(postWeather).set({ status: 'unavailable', attempts: 9 }).where(eq(postWeather.postId, unavailable));
    await handle.db
      .update(postWeather)
      .set({ status: 'available', condition: 'partly-cloudy', temperatureC: 3.46, humidityPercent: 61, windSpeedMs: 2.14, attempts: 1 })
      .where(eq(postWeather.postId, available));

    expect((await service.forPost(unavailable, false))?.weather).toEqual({ status: 'unavailable' });
    expect((await service.forPost(available, false))?.weather).toEqual({
      status: 'available',
      condition: 'partly-cloudy',
      temperatureC: 3.5,
      humidityPercent: 61,
      windSpeedMs: 2.1,
      observedAt: CREATED_HOUR.toISOString(),
    });
  });

  it('削除済みの投稿の位置は、本人にも返さない (10.1)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'exact');
    const removed = await store.remove(member, postId, new Date(CREATED_AT.getTime() + MINUTE_MS));
    if (!removed.ok) throw new Error('not removed');

    expect(await service.forPost(postId, true)).toBeNull();
    expect(await service.forPost(postId, false)).toBeNull();
  });
});

describe('placesFor（一覧の地名）', () => {
  it('渡した投稿の地名の材料を 1 回の問い合わせでまとめて返し、位置のない投稿は入れない (9.1、9.2、9.3)', async () => {
    const member = await createMember();
    const exact = await createWithLocation(member, GEO_FIXTURE_POINTS.tokyoStation, 'exact');
    const prefecture = await createWithLocation(member, GEO_FIXTURE_POINTS.yokohama, 'prefecture');
    const abroad = await createWithLocation(member, GEO_FIXTURE_POINTS.seoul, 'municipality');
    const plain = await store.create(member, postInput(), CREATED_AT);
    if (!plain.ok) throw new Error('not created');

    const spy = vi.spyOn(handle.db, 'select');
    try {
      const places = await service.placesFor([exact, prefecture, abroad, plain.value.id]);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(places).toEqual(
        new Map([
          [exact, { country: { code: 'JP', ja: '日本', en: 'Japan' }, prefecture: { code: '13', ja: '東京都' }, municipality: '千代田区' }],
          [prefecture, { country: { code: 'JP', ja: '日本', en: 'Japan' }, prefecture: { code: '14', ja: '神奈川県' }, municipality: null }],
          [abroad, { country: { code: 'KR', ja: '大韓民国', en: 'South Korea' }, prefecture: null, municipality: null }],
        ]),
      );
    } finally {
      spy.mockRestore();
    }
    // 地名の材料だけで、地点は入らない (9.3)
    const json = JSON.stringify([...(await service.placesFor([exact]))]);
    expect(json).not.toContain(String(GEO_FIXTURE_POINTS.tokyoStation.latitude));
    expect(json).not.toContain('latitude');
  });

  it('空の一覧には、問い合わせをせずに空を返す', async () => {
    const spy = vi.spyOn(handle.db, 'select');
    try {
      const places = await service.placesFor([]);
      expect(places.size).toBe(0);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('削除済みの投稿の地名は入れない (10.1)', async () => {
    const member = await createMember();
    const postId = await createWithLocation(member, GEO_FIXTURE_POINTS.chiyoda, 'municipality');
    const removed = await store.remove(member, postId, new Date(CREATED_AT.getTime() + MINUTE_MS));
    if (!removed.ok) throw new Error('not removed');

    expect((await service.placesFor([postId])).size).toBe(0);
  });
});

describe('位置の入力の型', () => {
  it('LocationInput をそのまま受ける', async () => {
    const input: LocationInput = { ...GEO_FIXTURE_POINTS.minamimaki, precision: 'prefecture' };
    const result = await service.prepare(input);
    expect(result).toMatchObject({ ok: true, prepared: { chosen: 'prefecture', resolution: { prefecture: { code: '20' } } } });
  });
});
