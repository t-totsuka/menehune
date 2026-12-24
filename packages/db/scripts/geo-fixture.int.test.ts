// fixture の区域を入れる手順（design.md「GeoDatasets / GeoFetch / GeoBuild / GeoFixture」の GeoFixture。3.12）。
// 一時の DB に本物の変更を適用してから fixture を入れ、行がそろうこと、何度流しても行が増えないこと、
// 空のときだけ入れる指定（--if-empty）、代表点と簡略化した形、後のタスク（3.2 の GeoLookup）が使う地点の
// ふるまい（区域の中、海上 1 km、30 km 沖、所属未定地、国外）を確かめる
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrator';
import { createTempDatabase, GEO_FIXTURE_POINTS as exportedPoints, loadGeoFixture as exportedLoad } from '../src/test-support';
import { GEO_FIXTURE_DATASET_VERSIONS, GEO_FIXTURE_POINTS, loadGeoFixture, type GeoFixturePoint } from './geo-fixture';

const MIGRATIONS = fileURLToPath(new URL('../migrations/', import.meta.url));
/** 陸からの許容（要件 3.9、3.10。@menehune/shared の定数と同じ値） */
const LAND_TOLERANCE_M = 22_224;

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let sql: postgres.Sql;

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  sql = postgres(database.url, { max: 1, onnotice: () => {} });
});

afterAll(async () => {
  await sql.end();
  await database.drop();
});

async function counts(): Promise<Record<string, number>> {
  const [row] = await sql<{ m: number; p: number; c: number; d: number }[]>`
    select (select count(*)::int from geo_municipalities) as m, (select count(*)::int from geo_prefectures) as p,
           (select count(*)::int from geo_countries) as c, (select count(*)::int from geo_datasets) as d`;
  return { municipalities: row?.m ?? -1, prefectures: row?.p ?? -1, countries: row?.c ?? -1, datasets: row?.d ?? -1 };
}

const pointSql = (p: GeoFixturePoint) => sql`ST_SetSRID(ST_MakePoint(${p.longitude}, ${p.latitude}), 4326)`;

/** 点を含む市区町村、都道府県、国のコード */
async function containing(p: GeoFixturePoint): Promise<{ municipality: string | null; prefecture: string | null; country: string | null }> {
  const [row] = await sql<{ municipality: string | null; prefecture: string | null; country: string | null }[]>`
    select (select code from geo_municipalities where ST_Covers(geom, ${pointSql(p)})) as municipality,
           (select code from geo_prefectures where ST_Covers(geom, ${pointSql(p)})) as prefecture,
           (select code from geo_countries where ST_Covers(geom, ${pointSql(p)})) as country`;
  return row ?? { municipality: null, prefecture: null, country: null };
}

/** 最も近い市区町村と国、それぞれの距離（m、geography） */
async function nearest(p: GeoFixturePoint): Promise<{ municipality: string; municipalityM: number; country: string; countryM: number }> {
  const [m] = await sql<{ code: string; d: number }[]>`
    select code, ST_Distance(geom::geography, ${pointSql(p)}::geography) as d from geo_municipalities order by d limit 1`;
  const [c] = await sql<{ code: string; d: number }[]>`
    select code, ST_Distance(geom::geography, ${pointSql(p)}::geography) as d from geo_countries order by d limit 1`;
  return { municipality: m?.code ?? '', municipalityM: m?.d ?? -1, country: c?.code ?? '', countryM: c?.d ?? -1 };
}

describe('loadGeoFixture', () => {
  it('入れる前の表は空で、--if-empty でも空なら入れる', async () => {
    expect(await counts()).toEqual({ municipalities: 0, prefectures: 0, countries: 0, datasets: 0 });
    const result = await loadGeoFixture(database.url, { ifEmpty: true });
    expect(result).toEqual({ loaded: true, municipalities: 6, prefectures: 4, countries: 4 });
    expect(await counts()).toEqual({ municipalities: 6, prefectures: 4, countries: 4, datasets: 2 });
  });

  it('--if-empty は、行があれば何もしない', async () => {
    await sql`update geo_municipalities set name = '変えた名前' where code = '13101'`;
    const result = await loadGeoFixture(database.url, { ifEmpty: true });
    expect(result.loaded).toBe(false);
    const [row] = await sql<{ name: string }[]>`select name from geo_municipalities where code = '13101'`;
    expect(row?.name).toBe('変えた名前');
  });

  it('指定なしでもう一度流すと、作り直して同じ行になる（行は増えない）', async () => {
    const result = await loadGeoFixture(database.url);
    expect(result).toEqual({ loaded: true, municipalities: 6, prefectures: 4, countries: 4 });
    expect(await counts()).toEqual({ municipalities: 6, prefectures: 4, countries: 4, datasets: 2 });
    const [row] = await sql<{ name: string }[]>`select name from geo_municipalities where code = '13101'`;
    expect(row?.name).toBe('千代田区');
  });

  it('市区町村、都道府県、国の名前とコードが入り、所属未定地は市区町村に入らない', async () => {
    const municipalities = await sql`select code, prefecture_code, name from geo_municipalities order by code`;
    expect(municipalities.map((r) => ({ ...r }))).toEqual([
      { code: '01695', prefecture_code: '01', name: '色丹村' },
      { code: '13101', prefecture_code: '13', name: '千代田区' },
      { code: '13102', prefecture_code: '13', name: '中央区' },
      { code: '14100', prefecture_code: '14', name: '横浜市' },
      { code: '14150', prefecture_code: '14', name: '相模原市' },
      { code: '20305', prefecture_code: '20', name: '南牧村' },
    ]);
    const prefectures = await sql`select code, name from geo_prefectures order by code`;
    expect(prefectures.map((r) => ({ ...r }))).toEqual([
      { code: '01', name: '北海道' },
      { code: '13', name: '東京都' },
      { code: '14', name: '神奈川県' },
      { code: '20', name: '長野県' },
    ]);
    const countries = await sql`select code, name_ja, name_en from geo_countries order by code`;
    expect(countries.map((r) => ({ ...r }))).toEqual([
      { code: 'FR', name_ja: 'フランス', name_en: 'France' },
      { code: 'JP', name_ja: '日本', name_en: 'Japan' },
      { code: 'KR', name_ja: '大韓民国', name_en: 'South Korea' },
      { code: 'US', name_ja: 'アメリカ合衆国', name_en: 'United States of America' },
    ]);
  });

  it('版の行は fixture であることがわかる版で記録する', async () => {
    const rows = await sql`select name, version, base_date::text as base_date, imported_at is not null as imported from geo_datasets order by name`;
    expect(rows.map((r) => ({ ...r }))).toEqual([
      { name: 'n03', version: GEO_FIXTURE_DATASET_VERSIONS.n03, base_date: '2026-01-01', imported: true },
      { name: 'naturalEarth', version: GEO_FIXTURE_DATASET_VERSIONS.naturalEarth, base_date: null, imported: true },
    ]);
    for (const row of rows) expect(String(row['version'])).toMatch(/^fixture:/);
  });

  it('形は MultiPolygon（SRID 4326）で正しく、表示用の形と代表点を持つ', async () => {
    const rows = await sql<{ t: string; ok: boolean; srid: number; display: string; rep: boolean | null }[]>`
      select ST_GeometryType(geom) as t, ST_IsValid(geom) as ok, ST_SRID(geom) as srid, ST_GeometryType(display_geom) as display,
             ST_Covers(geom, representative_point) as rep from geo_municipalities
      union all
      select ST_GeometryType(geom), ST_IsValid(geom), ST_SRID(geom), ST_GeometryType(display_geom), ST_Covers(geom, representative_point) from geo_prefectures
      union all
      select ST_GeometryType(geom), ST_IsValid(geom), ST_SRID(geom), ST_GeometryType(display_geom), null from geo_countries`;
    expect(rows).toHaveLength(14);
    for (const row of rows) {
      expect(row).toMatchObject({ t: 'ST_MultiPolygon', ok: true, srid: 4326, display: 'ST_MultiPolygon' });
      expect(row.rep).not.toBe(false);
    }
  });

  it('千代田区の代表点は千代田区の区域の中にある', async () => {
    const [row] = await sql<{ inside: boolean }[]>`
      select ST_Covers(geom, representative_point) as inside from geo_municipalities where code = '13101'`;
    expect(row?.inside).toBe(true);
  });

  it('都道府県の形は、所属未定地を含めたその都道府県の区域をまとめたもの', async () => {
    const [row] = await sql<{ covers: boolean }[]>`
      select ST_Covers(p.geom, (select ST_Union(geom) from geo_municipalities where prefecture_code = '13')) as covers
      from geo_prefectures p where p.code = '13'`;
    expect(row?.covers).toBe(true);
    expect(await containing(GEO_FIXTURE_POINTS.tokyoUnassigned)).toEqual({ municipality: null, prefecture: '13', country: 'JP' });
  });

  it('日本の国の形は、fixture のすべての市区町村（色丹村を含む）を覆う', async () => {
    const [row] = await sql<{ covers: boolean }[]>`
      select ST_Covers((select geom from geo_countries where code = 'JP'), (select ST_Union(geom) from geo_prefectures)) as covers`;
    expect(row?.covers).toBe(true);
  });

  it('区域の中の地点は、その市区町村、都道府県、国に含まれる', async () => {
    expect(await containing(GEO_FIXTURE_POINTS.chiyoda)).toEqual({ municipality: '13101', prefecture: '13', country: 'JP' });
    expect(await containing(GEO_FIXTURE_POINTS.tokyoStation)).toEqual({ municipality: '13101', prefecture: '13', country: 'JP' });
    expect(await containing(GEO_FIXTURE_POINTS.chuo)).toEqual({ municipality: '13102', prefecture: '13', country: 'JP' });
    expect(await containing(GEO_FIXTURE_POINTS.yokohama)).toEqual({ municipality: '14100', prefecture: '14', country: 'JP' });
    expect(await containing(GEO_FIXTURE_POINTS.sagamihara)).toEqual({ municipality: '14150', prefecture: '14', country: 'JP' });
    expect(await containing(GEO_FIXTURE_POINTS.minamimaki)).toEqual({ municipality: '20305', prefecture: '20', country: 'JP' });
    expect(await containing(GEO_FIXTURE_POINTS.shikotan)).toEqual({ municipality: '01695', prefecture: '01', country: 'JP' });
  });

  it('国外の地点は、その国にだけ含まれる', async () => {
    expect(await containing(GEO_FIXTURE_POINTS.seoul)).toEqual({ municipality: null, prefecture: null, country: 'KR' });
    expect(await containing(GEO_FIXTURE_POINTS.honolulu)).toEqual({ municipality: null, prefecture: null, country: 'US' });
    expect(await containing(GEO_FIXTURE_POINTS.paris)).toEqual({ municipality: null, prefecture: null, country: 'FR' });
  });

  it('所属未定地の点に最も近い市区町村は中央区で、22,224 m 以内にある', async () => {
    const near = await nearest(GEO_FIXTURE_POINTS.tokyoUnassigned);
    expect(near.municipality).toBe('13102');
    expect(near.municipalityM).toBeLessThan(LAND_TOLERANCE_M);
  });

  it('色丹島の海岸から約 1 km の海上は、どの区域にも含まれず、最も近い市区町村は 22,224 m 以内の色丹村', async () => {
    expect(await containing(GEO_FIXTURE_POINTS.offshore1km)).toEqual({ municipality: null, prefecture: null, country: null });
    const near = await nearest(GEO_FIXTURE_POINTS.offshore1km);
    expect(near.municipality).toBe('01695');
    expect(near.municipalityM).toBeGreaterThan(800);
    expect(near.municipalityM).toBeLessThan(1200);
  });

  it('色丹島の 30 km 沖は、どの市区町村からも、どの国からも 22,224 m より遠い', async () => {
    expect(await containing(GEO_FIXTURE_POINTS.offshore30km)).toEqual({ municipality: null, prefecture: null, country: null });
    const near = await nearest(GEO_FIXTURE_POINTS.offshore30km);
    expect(near.municipalityM).toBeGreaterThan(LAND_TOLERANCE_M);
    expect(near.countryM).toBeGreaterThan(LAND_TOLERANCE_M);
  });

  it('韓国の西岸の沖は、市区町村からは遠く、最も近い国は 22,224 m 以内の大韓民国', async () => {
    expect(await containing(GEO_FIXTURE_POINTS.koreaOffshore)).toEqual({ municipality: null, prefecture: null, country: null });
    const near = await nearest(GEO_FIXTURE_POINTS.koreaOffshore);
    expect(near.municipalityM).toBeGreaterThan(LAND_TOLERANCE_M);
    expect(near.country).toBe('KR');
    expect(near.countryM).toBeLessThan(LAND_TOLERANCE_M);
  });

  it('結合テストの支え（test-support）から同じ手順と地点を使える', () => {
    expect(exportedLoad).toBe(loadGeoFixture);
    expect(exportedPoints).toBe(GEO_FIXTURE_POINTS);
  });
});
