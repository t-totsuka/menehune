// 区域、投稿の位置、天気、天気の使い回しの表（design.md「LocationSchema」「Physical Data Model」）。
// 一時の DB に本物の変更を適用し、空間の型と SRID、検査の制約（3.5、3.6、7.1）、
// 位置の行を消すと天気の行も消えること（10.2）、天気の使い回しの一意（7.10）、索引を確かめる
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '../client';
import {
  eq,
  exists,
  lte,
  ne,
  sql,
  geoCountries as exportedGeoCountries,
  geoDatasets as exportedGeoDatasets,
  geoMunicipalities as exportedGeoMunicipalities,
  geoPrefectures as exportedGeoPrefectures,
  postLocations as exportedPostLocations,
  postWeather as exportedPostWeather,
  weatherObservations as exportedWeatherObservations,
} from '../index';
import { runMigrations } from '../migrator';
import { createTempDatabase } from '../test-support';
import { posts } from './posts-comments';
import {
  geoCountries,
  geoDatasets,
  geoMunicipalities,
  geoPrefectures,
  postLocations,
  postWeather,
  weatherObservations,
} from './post-location-weather';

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

async function insertPost(): Promise<string> {
  const [row] = await handle.db
    .insert(posts)
    .values({ authorId: null, targetDate: '2026-12-18', body: '本文', guestVisible: true })
    .returning({ id: posts.id });
  return row?.id ?? '';
}

const TOKYO = { latitude: 35.681236, longitude: 139.767125 };

function locationValues(postId: string, values: Partial<typeof postLocations.$inferInsert> = {}): typeof postLocations.$inferInsert {
  return {
    postId,
    exact: TOKYO,
    chosenPrecision: 'exact',
    effectivePrecision: 'exact',
    publicPoint: TOKYO,
    countryCode: 'JP',
    countryNameJa: '日本',
    countryNameEn: 'Japan',
    prefectureCode: '13',
    prefectureName: '東京都',
    municipalityName: '千代田区',
    timeZone: 'Asia/Tokyo',
    updatedAt: new Date(),
    ...values,
  };
}

async function insertLocation(values: Partial<typeof postLocations.$inferInsert> = {}): Promise<string> {
  const postId = await insertPost();
  await handle.db.insert(postLocations).values(locationValues(postId, values));
  return postId;
}

function weatherValues(postId: string, values: Partial<typeof postWeather.$inferInsert> = {}): typeof postWeather.$inferInsert {
  const now = new Date('2026-12-18T12:00:00Z');
  return { postId, status: 'pending', observedAt: now, requestedAt: now, nextAttemptAt: now, ...values };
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

/** 正方形の MultiPolygon（EWKB の 16 進）を DB に作らせる */
async function square(lon: number, lat: number): Promise<string> {
  const rows = await handle.db.execute<{ g: string }>(
    sql`select ST_Multi(ST_MakeEnvelope(${lon}, ${lat}, ${lon + 0.1}, ${lat + 0.1}, 4326))::text as g`,
  );
  return [...rows][0]?.g ?? '';
}

describe('@menehune/db の書き出し', () => {
  it('080 の表と、天気の処理が使う演算子を書き出す', () => {
    expect(exportedGeoMunicipalities).toBe(geoMunicipalities);
    expect(exportedGeoPrefectures).toBe(geoPrefectures);
    expect(exportedGeoCountries).toBe(geoCountries);
    expect(exportedGeoDatasets).toBe(geoDatasets);
    expect(exportedPostLocations).toBe(postLocations);
    expect(exportedPostWeather).toBe(postWeather);
    expect(exportedWeatherObservations).toBe(weatherObservations);
    for (const operator of [lte, ne, exists]) expect(typeof operator).toBe('function');
  });
});

describe('空間の列の型', () => {
  it('点は geometry(Point,4326)、区域の形は geometry(MultiPolygon,4326)', async () => {
    const rows = await handle.db.execute<{ table: string; column: string; type: string; srid: number }>(
      sql`select f_table_name as table, f_geometry_column as column, type, srid from geometry_columns where f_table_schema = 'public'`,
    );
    const types = Object.fromEntries([...rows].map((r) => [`${r.table}.${r.column}`, `${r.type},${r.srid}`]));
    expect(types).toEqual({
      'geo_municipalities.geom': 'MULTIPOLYGON,4326',
      'geo_municipalities.display_geom': 'MULTIPOLYGON,4326',
      'geo_municipalities.representative_point': 'POINT,4326',
      'geo_prefectures.geom': 'MULTIPOLYGON,4326',
      'geo_prefectures.display_geom': 'MULTIPOLYGON,4326',
      'geo_prefectures.representative_point': 'POINT,4326',
      'geo_countries.geom': 'MULTIPOLYGON,4326',
      'geo_countries.display_geom': 'MULTIPOLYGON,4326',
      'post_locations.exact': 'POINT,4326',
      'post_locations.public_point': 'POINT,4326',
    });
  });

  it('点を緯度経度で書き、同じ緯度経度で読める', async () => {
    const postId = await insertLocation();
    const [row] = await handle.db.select().from(postLocations).where(eq(postLocations.postId, postId));
    expect(row).toMatchObject({ exact: TOKYO, publicPoint: TOKYO, areaCode: null, countryCode: 'JP', timeZone: 'Asia/Tokyo' });
    const [xy] = await handle.db
      .select({ x: sql<number>`ST_X(${postLocations.exact})`, y: sql<number>`ST_Y(${postLocations.exact})`, srid: sql<number>`ST_SRID(${postLocations.exact})` })
      .from(postLocations)
      .where(eq(postLocations.postId, postId));
    expect(xy).toEqual({ x: TOKYO.longitude, y: TOKYO.latitude, srid: 4326 });
  });

  it('区域の形と代表点を書いて、点の判定に使える', async () => {
    const geom = await square(139.7, 35.6);
    await handle.db.insert(geoMunicipalities).values({
      code: '13101',
      prefectureCode: '13',
      name: '千代田区',
      geom,
      displayGeom: geom,
      representativePoint: { latitude: 35.65, longitude: 139.75 },
    });
    const rows = await handle.db
      .select({ code: geoMunicipalities.code, point: geoMunicipalities.representativePoint })
      .from(geoMunicipalities)
      .where(sql`ST_Covers(${geoMunicipalities.geom}, ST_SetSRID(ST_MakePoint(${TOKYO.longitude}, ${TOKYO.latitude}), 4326))`);
    expect(rows).toEqual([{ code: '13101', point: { latitude: 35.65, longitude: 139.75 } }]);
  });
});

describe('post_locations の検査の制約', () => {
  it('精度は 5 つの段階のどれか', async () => {
    const postId = await insertPost();
    const chosen = handle.db.insert(postLocations).values(locationValues(postId, { chosenPrecision: 'city' as 'exact' }));
    expect(await dbError(chosen)).toMatchObject({ code: '23514', constraint_name: 'post_locations_chosen_precision_check' });
    const effective = handle.db.insert(postLocations).values(locationValues(postId, { effectivePrecision: 'city' as 'exact' }));
    expect(await dbError(effective)).toMatchObject({ code: '23514', constraint_name: 'post_locations_effective_precision_check' });
  });

  it('「国」で公開位置の点がある行は入らない (3.6)', async () => {
    const postId = await insertPost();
    const bad = handle.db.insert(postLocations).values(locationValues(postId, { chosenPrecision: 'country', effectivePrecision: 'country' }));
    expect(await dbError(bad)).toMatchObject({ code: '23514', constraint_name: 'post_locations_public_point_check' });
  });

  it('「国」でないのに公開位置の点がない行は入らない', async () => {
    const postId = await insertPost();
    const bad = handle.db.insert(postLocations).values(locationValues(postId, { effectivePrecision: 'municipality', publicPoint: null }));
    expect(await dbError(bad)).toMatchObject({ code: '23514', constraint_name: 'post_locations_public_point_check' });
  });

  it('「国」で公開位置の点と時刻帯がない行は入る', async () => {
    const postId = await insertLocation({
      chosenPrecision: 'municipality',
      effectivePrecision: 'country',
      publicPoint: null,
      countryCode: 'US',
      countryNameJa: 'アメリカ合衆国',
      countryNameEn: 'United States of America',
      prefectureCode: null,
      prefectureName: null,
      municipalityName: null,
      timeZone: null,
    });
    const [row] = await handle.db.select().from(postLocations).where(eq(postLocations.postId, postId));
    expect(row).toMatchObject({ effectivePrecision: 'country', publicPoint: null, timeZone: null });
  });

  it('投稿 1 件に位置は 1 つ、投稿のない位置は入らない', async () => {
    const postId = await insertLocation();
    const again = handle.db.insert(postLocations).values(locationValues(postId));
    expect(await dbError(again)).toMatchObject({ code: '23505' });
    const orphan = handle.db.insert(postLocations).values(locationValues(crypto.randomUUID()));
    expect(await dbError(orphan)).toMatchObject({ code: '23503' });
  });
});

describe('post_weather', () => {
  it('取得を待つ行は、試した回数 0 で始まる', async () => {
    const postId = await insertLocation();
    const [row] = await handle.db.insert(postWeather).values(weatherValues(postId)).returning();
    expect(row).toMatchObject({ status: 'pending', attempts: 0, condition: null, temperatureC: null, humidityPercent: null, windSpeedMs: null });
  });

  it('取得済みで天候がない行は入らない (7.1)', async () => {
    const postId = await insertLocation();
    const bad = handle.db.insert(postWeather).values(weatherValues(postId, { status: 'available' }));
    expect(await dbError(bad)).toMatchObject({ code: '23514', constraint_name: 'post_weather_condition_check' });
  });

  it('取得済みでないのに天候がある行は入らない', async () => {
    const postId = await insertLocation();
    const bad = handle.db.insert(postWeather).values(weatherValues(postId, { status: 'pending', condition: 'clear' }));
    expect(await dbError(bad)).toMatchObject({ code: '23514', constraint_name: 'post_weather_condition_check' });
  });

  it('状態は pending、available、unavailable だけ', async () => {
    const postId = await insertLocation();
    const bad = handle.db.insert(postWeather).values(weatherValues(postId, { status: 'failed' as 'pending' }));
    expect(await dbError(bad)).toMatchObject({ code: '23514', constraint_name: 'post_weather_status_check' });
  });

  it('取得済みの行は天気の値を持つ', async () => {
    const postId = await insertLocation();
    await handle.db
      .insert(postWeather)
      .values(weatherValues(postId, { status: 'available', condition: 'partly-cloudy', temperatureC: 8.5, humidityPercent: 62, windSpeedMs: 3.25 }));
    const [row] = await handle.db.select().from(postWeather).where(eq(postWeather.postId, postId));
    expect(row).toMatchObject({ status: 'available', condition: 'partly-cloudy', temperatureC: 8.5, humidityPercent: 62, windSpeedMs: 3.25 });
  });

  it('位置のない投稿には天気を作れない', async () => {
    const postId = await insertPost();
    expect(await dbError(handle.db.insert(postWeather).values(weatherValues(postId)))).toMatchObject({ code: '23503' });
  });

  it('投稿の位置の行を消すと、天気の行も消える (10.2)', async () => {
    const removed = await insertLocation();
    const kept = await insertLocation();
    await handle.db.insert(postWeather).values([weatherValues(removed), weatherValues(kept)]);
    await handle.db.delete(postLocations).where(eq(postLocations.postId, removed));
    expect(await handle.db.select().from(postWeather).where(eq(postWeather.postId, removed))).toHaveLength(0);
    expect(await handle.db.select().from(postWeather).where(eq(postWeather.postId, kept))).toHaveLength(1);
    // 投稿の行は残る
    expect(await handle.db.select().from(posts).where(eq(posts.id, removed))).toHaveLength(1);
  });

  it('投稿の行を消すと、位置と天気の行も消える', async () => {
    const postId = await insertLocation();
    await handle.db.insert(postWeather).values(weatherValues(postId));
    await handle.db.delete(posts).where(eq(posts.id, postId));
    expect(await handle.db.select().from(postLocations).where(eq(postLocations.postId, postId))).toHaveLength(0);
    expect(await handle.db.select().from(postWeather).where(eq(postWeather.postId, postId))).toHaveLength(0);
  });
});

describe('weather_observations (7.10)', () => {
  it('同じ格子、同じ時刻の天気は 1 つだけ', async () => {
    const values = {
      gridLatE2: 3570,
      gridLonE2: 13975,
      observedAt: new Date('2026-12-18T12:00:00Z'),
      condition: 'clear' as const,
      temperatureC: 5,
      humidityPercent: 40,
      windSpeedMs: 2,
      fetchedAt: new Date(),
    };
    await handle.db.insert(weatherObservations).values(values);
    expect(await dbError(handle.db.insert(weatherObservations).values(values))).toMatchObject({ code: '23505' });
    // 時刻が違えば入る
    await handle.db.insert(weatherObservations).values({ ...values, observedAt: new Date('2026-12-18T13:00:00Z') });
  });
});

describe('geo_datasets', () => {
  it('データの名前ごとに版を 1 つ持つ', async () => {
    await handle.db.insert(geoDatasets).values({ name: 'n03', version: 'N03-2026', baseDate: '2026-01-01', importedAt: new Date() });
    const again = handle.db.insert(geoDatasets).values({ name: 'n03', version: 'N03-2027', importedAt: new Date() });
    expect(await dbError(again)).toMatchObject({ code: '23505' });
  });

  it('国と都道府県の表に書ける', async () => {
    const geom = await square(139.0, 35.0);
    await handle.db.insert(geoPrefectures).values({ code: '13', name: '東京都', geom, displayGeom: geom, representativePoint: { latitude: 35.05, longitude: 139.05 } });
    await handle.db.insert(geoCountries).values({ code: 'JP', nameJa: '日本', nameEn: 'Japan', geom, displayGeom: geom });
    const [country] = await handle.db.select({ nameEn: geoCountries.nameEn }).from(geoCountries).where(eq(geoCountries.code, 'JP'));
    expect(country?.nameEn).toBe('Japan');
  });
});

describe('索引', () => {
  it('区域の判定用の形に GiST、取得を待つ天気に部分の索引がある', async () => {
    const rows = await handle.db.execute<{ indexname: string; indexdef: string }>(
      sql`select indexname, indexdef from pg_indexes where schemaname = 'public' and tablename in ('geo_municipalities', 'geo_prefectures', 'geo_countries', 'post_weather')`,
    );
    const defs = Object.fromEntries([...rows].map((r) => [r.indexname, r.indexdef]));
    expect(defs['geo_municipalities_geom_idx']).toMatch(/USING gist \(geom\)/);
    expect(defs['geo_prefectures_geom_idx']).toMatch(/USING gist \(geom\)/);
    expect(defs['geo_countries_geom_idx']).toMatch(/USING gist \(geom\)/);
    expect(defs['post_weather_due']).toMatch(/\(next_attempt_at\) WHERE \(status = 'pending'::text\)/);
  });

  it('期限の来た取得待ちを lte で選べる', async () => {
    const postId = await insertLocation();
    await handle.db.insert(postWeather).values(weatherValues(postId, { nextAttemptAt: new Date('2000-01-01T00:00:00Z') }));
    const due = await handle.db
      .select({ postId: postWeather.postId })
      .from(postWeather)
      .where(sql`${eq(postWeather.status, 'pending')} and ${lte(postWeather.nextAttemptAt, new Date('2000-01-02T00:00:00Z'))}`);
    expect(due).toEqual([{ postId }]);
  });
});
