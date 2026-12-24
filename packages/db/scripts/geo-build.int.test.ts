// 最終の区域の表を staging から作り直す手順（design.md「GeoDatasets / GeoFetch / GeoBuild / GeoFixture」の GeoBuild。
// 3.12、11.1、11.2）。一時の DB に本物の変更を適用し、ogr2ogr が作る形（列名は小文字）をまねた小さな geo_staging を
// 手で作ってから流し、次を確かめる：
// - 政令市の区が市のコードと名前の 1 行にまとまる（相模原市のように、区のコードから市のコードを出せない市も）
// - 所属未定地（コードの末尾が 000）は市区町村に入らず、都道府県の区域には入る
// - 同じ市区町村の複数の地物が 1 行にまとまる。名前に郡を付けない
// - 国のコードは ISO_A2_EH（-99 なら ADM0_A3）、名前は NAME_JA と NAME_EN
// - 表示用の形が簡略化され、代表点が区域の中にある。版と取り込んだ日時が記録される
// - staging の版が定数と違う、staging がない、表にない政令市の区がある、のどれでも止まり、何も変わらない
// - 何度流しても同じ結果
import { fileURLToPath } from 'node:url';
import { GEO_DATASET_VERSIONS } from '@menehune/shared';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrator';
import { createTempDatabase } from '../src/test-support';
import { buildGeoTables } from './geo-build';
import { GEO_FIXTURE_DATASET_VERSIONS, loadGeoFixture } from './geo-fixture';

const MIGRATIONS = fileURLToPath(new URL('../migrations/', import.meta.url));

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

/** 経度 x0〜x1、緯度 y0〜y1 の長方形（WKT）。extra は下の辺に足す頂点（簡略化で消えるほど小さなぎざぎざ） */
function rect(x0: number, y0: number, x1: number, y1: number, extra: [number, number][] = []): string {
  const ring = [[x0, y0], ...extra, [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  return `MULTIPOLYGON(((${ring.map(([x, y]) => `${x} ${y}`).join(', ')})))`;
}

/** 千代田区の下の辺のぎざぎざ（0.0001° のずれ。市区町村の簡略化 0.0005° で消える） */
const JAGGED = Array.from({ length: 9 }, (_, i): [number, number] => [139.705 + i * 0.005, 35.66 + (i % 2 === 0 ? 0.0001 : 0)]);

interface N03Row {
  n03_001: string;
  n03_003: string | null;
  n03_004: string;
  n03_005: string | null;
  n03_007: string;
  wkt: string;
}

/** N03 の地物をまねた行（ogr2ogr の -lco LAUNDER で列名は小文字になる） */
const N03_ROWS: N03Row[] = [
  // 千代田区は 2 つの地物（本体と離れた島）→ 1 行の 2 つの部分になる
  { n03_001: '東京都', n03_003: null, n03_004: '千代田区', n03_005: null, n03_007: '13101', wkt: rect(139.7, 35.66, 139.75, 35.7, JAGGED) },
  { n03_001: '東京都', n03_003: null, n03_004: '千代田区', n03_005: null, n03_007: '13101', wkt: rect(139.8, 35.62, 139.81, 35.63) },
  // 東京都の所属未定地 → 市区町村には入らず、東京都には入る
  { n03_001: '東京都', n03_003: null, n03_004: '所属未定地', n03_005: null, n03_007: '13000', wkt: rect(139.82, 35.58, 139.84, 35.6) },
  // 横浜市の 2 つの区（隣り合う）→ 横浜市（14100）の 1 行
  { n03_001: '神奈川県', n03_003: null, n03_004: '横浜市', n03_005: '鶴見区', n03_007: '14101', wkt: rect(139.6, 35.45, 139.65, 35.5) },
  { n03_001: '神奈川県', n03_003: null, n03_004: '横浜市', n03_005: '神奈川区', n03_007: '14102', wkt: rect(139.6, 35.4, 139.65, 35.45) },
  // 相模原市の区（区のコード 14151 から市のコード 14150 は出せない）
  { n03_001: '神奈川県', n03_003: null, n03_004: '相模原市', n03_005: '緑区', n03_007: '14151', wkt: rect(139.2, 35.55, 139.3, 35.6) },
  // 郡の町村 → 名前に郡を付けない
  { n03_001: '長野県', n03_003: '南佐久郡', n03_004: '南牧村', n03_005: null, n03_007: '20305', wkt: rect(138.4, 35.9, 138.55, 36.0) },
];

/**
 * Natural Earth の国をまねた行。ISO_A2 が -99 でも ISO_A2_EH があればそれを使い、どちらも -99 なら ADM0_A3。
 * 実データでは FR（フランスとクリッパートン島）、AU、BR が同じ ISO_A2_EH の複数の地物を持つ → 1 行にまとめ、
 * 名前は ADM0_A3 が ISO_A3_EH と同じ地物（本国）から取る
 */
const COUNTRY_ROWS = [
  { iso_a2: 'JP', iso_a2_eh: 'JP', iso_a3_eh: 'JPN', adm0_a3: 'JPN', name_ja: '日本', name_en: 'Japan', wkt: rect(138, 34, 141, 37) },
  { iso_a2: '-99', iso_a2_eh: 'FR', iso_a3_eh: 'FRA', adm0_a3: 'CLP', name_ja: 'クリッパートン島', name_en: 'Clipperton Island', wkt: rect(-109.3, 10.2, -109.2, 10.3) },
  { iso_a2: '-99', iso_a2_eh: 'FR', iso_a3_eh: 'FRA', adm0_a3: 'FRA', name_ja: 'フランス', name_en: 'France', wkt: rect(0, 45, 5, 50) },
  { iso_a2: '-99', iso_a2_eh: '-99', iso_a3_eh: '-99', adm0_a3: 'PGA', name_ja: 'ウェーク島', name_en: 'Wake Island', wkt: rect(166.6, 19.2, 166.7, 19.3) },
];

/** ogr2ogr と geo-import.sh が作る geo_staging をまねて作り直す */
async function createStaging(versions: { n03: string; naturalEarth: string }, n03Rows: N03Row[] = N03_ROWS): Promise<void> {
  await sql`drop schema if exists geo_staging cascade`;
  await sql`create schema geo_staging`;
  await sql`
    create table geo_staging.n03 (
      fid serial primary key, n03_001 varchar, n03_002 varchar, n03_003 varchar, n03_004 varchar, n03_005 varchar, n03_007 varchar,
      geom geometry(MultiPolygon, 4326))`;
  await sql`
    create table geo_staging.countries (
      fid serial primary key, iso_a2 varchar, iso_a2_eh varchar, iso_a3_eh varchar, adm0_a3 varchar, name_ja varchar, name_en varchar,
      geom geometry(MultiPolygon, 4326))`;
  await sql`create table geo_staging.versions (name varchar, version varchar)`;
  for (const r of n03Rows) {
    await sql`
      insert into geo_staging.n03 (n03_001, n03_003, n03_004, n03_005, n03_007, geom)
      values (${r.n03_001}, ${r.n03_003}, ${r.n03_004}, ${r.n03_005}, ${r.n03_007}, ST_GeomFromText(${r.wkt}, 4326))`;
  }
  for (const r of COUNTRY_ROWS) {
    await sql`
      insert into geo_staging.countries (iso_a2, iso_a2_eh, iso_a3_eh, adm0_a3, name_ja, name_en, geom)
      values (${r.iso_a2}, ${r.iso_a2_eh}, ${r.iso_a3_eh}, ${r.adm0_a3}, ${r.name_ja}, ${r.name_en}, ST_GeomFromText(${r.wkt}, 4326))`;
  }
  await sql`insert into geo_staging.versions (name, version) values ('n03', ${versions.n03}), ('naturalEarth', ${versions.naturalEarth})`;
}

const CURRENT = { n03: GEO_DATASET_VERSIONS.n03.version, naturalEarth: GEO_DATASET_VERSIONS.naturalEarth.version };

/** 区域の表の中身の要約（比べるため） */
async function snapshot(): Promise<unknown> {
  return {
    municipalities: await sql`select code, prefecture_code, name, ST_AsText(geom) as g from geo_municipalities order by code`,
    prefectures: await sql`select code, name, ST_AsText(geom) as g from geo_prefectures order by code`,
    countries: await sql`select code, name_ja, name_en from geo_countries order by code`,
    datasets: await sql`select name, version, base_date, imported_at from geo_datasets order by name`,
  };
}

describe('buildGeoTables', () => {
  beforeEach(async () => {
    // どのテストも、fixture が入った状態（開発の DB と同じ）から始める
    await loadGeoFixture(database.url);
  });

  it('市区町村：政令市の区は市の 1 行に、同じコードの地物は 1 行にまとまり、所属未定地は入らない', async () => {
    await createStaging(CURRENT);
    const result = await buildGeoTables(database.url);
    expect(result).toEqual({ municipalities: 4, prefectures: 3, countries: 3 });

    const rows = await sql<{ code: string; prefecture_code: string; name: string; parts: number; area: number }[]>`
      select code, prefecture_code, name, ST_NumGeometries(geom) as parts, ST_Area(geom) as area from geo_municipalities order by code`;
    expect(rows.map(({ code, prefecture_code, name, parts }) => ({ code, prefecture_code, name, parts }))).toEqual([
      { code: '13101', prefecture_code: '13', name: '千代田区', parts: 2 },
      { code: '14100', prefecture_code: '14', name: '横浜市', parts: 1 },
      { code: '14150', prefecture_code: '14', name: '相模原市', parts: 1 },
      { code: '20305', prefecture_code: '20', name: '南牧村', parts: 1 },
    ]);
    // 横浜市は 2 つの区（0.05° × 0.05° ずつ）の合わせた広さ
    expect(rows.find((r) => r.code === '14100')?.area).toBeCloseTo(0.005, 6);
  });

  it('都道府県：所属未定地を含めて都道府県ごとにまとまる', async () => {
    await createStaging(CURRENT);
    await buildGeoTables(database.url);
    const rows = await sql<{ code: string; name: string; covers_unassigned: boolean }[]>`
      select code, name, ST_Covers(geom, ST_SetSRID(ST_MakePoint(139.83, 35.59), 4326)) as covers_unassigned
      from geo_prefectures order by code`;
    expect(rows).toEqual([
      { code: '13', name: '東京都', covers_unassigned: true },
      { code: '14', name: '神奈川県', covers_unassigned: false },
      { code: '20', name: '長野県', covers_unassigned: false },
    ]);
    const [kanagawa] = await sql<{ area: number }[]>`select ST_Area(geom) as area from geo_prefectures where code = '14'`;
    expect(kanagawa?.area).toBeCloseTo(0.005 + 0.005, 6);
  });

  it('国：ISO_A2_EH（-99 なら ADM0_A3）のコードごとに 1 行、名前は本国の地物の日英の名前', async () => {
    await createStaging(CURRENT);
    await buildGeoTables(database.url);
    expect(await sql`select code, name_ja, name_en, ST_NumGeometries(geom) as parts from geo_countries order by code`).toEqual([
      { code: 'FR', name_ja: 'フランス', name_en: 'France', parts: 2 },
      { code: 'JP', name_ja: '日本', name_en: 'Japan', parts: 1 },
      { code: 'PGA', name_ja: 'ウェーク島', name_en: 'Wake Island', parts: 1 },
    ]);
  });

  it('表示用の形は簡略化され、代表点は区域の中にある', async () => {
    await createStaging(CURRENT);
    await buildGeoTables(database.url);
    const [chiyoda] = await sql<{ full: number; display: number; type: string }[]>`
      select ST_NPoints(geom) as full, ST_NPoints(display_geom) as display, GeometryType(display_geom) as type
      from geo_municipalities where code = '13101'`;
    expect(chiyoda?.type).toBe('MULTIPOLYGON');
    expect(chiyoda?.display).toBeLessThan(chiyoda?.full ?? 0);
    const outside = await sql`
      select code from geo_municipalities where not ST_Covers(geom, representative_point)
      union all
      select code from geo_prefectures where not ST_Covers(geom, representative_point)`;
    expect(outside).toEqual([]);
    const [displays] = await sql<{ n: number }[]>`
      select (select count(*) from geo_municipalities where ST_IsEmpty(display_geom))
           + (select count(*) from geo_prefectures where ST_IsEmpty(display_geom))
           + (select count(*) from geo_countries where ST_IsEmpty(display_geom)) as n`;
    expect(Number(displays?.n)).toBe(0);
  });

  it('版と取り込んだ日時を記録し、何度流しても同じ結果になる', async () => {
    await createStaging(CURRENT);
    const before = new Date(Date.now() - 1000);
    await buildGeoTables(database.url);
    const first = await sql<{ name: string; version: string; base_date: string | null; imported_at: Date }[]>`
      select name, version, base_date::text as base_date, imported_at from geo_datasets order by name`;
    expect(first.map(({ name, version, base_date }) => ({ name, version, base_date }))).toEqual([
      { name: 'n03', version: 'N03-2026', base_date: '2026-01-01' },
      { name: 'naturalEarth', version: '5.1.2', base_date: null },
    ]);
    for (const row of first) expect(row.imported_at.getTime()).toBeGreaterThanOrEqual(before.getTime());

    const geometry = async () => sql`select code, ST_AsText(geom) as g, ST_AsText(display_geom) as d from geo_municipalities order by code`;
    const once = await geometry();
    expect(await buildGeoTables(database.url)).toEqual({ municipalities: 4, prefectures: 3, countries: 3 });
    expect(await geometry()).toEqual(once);
  });

  it('staging の版が定数と違えば止まり、何も変わらない', async () => {
    const before = await snapshot();
    await createStaging({ ...CURRENT, n03: 'N03-2025' });
    await expect(buildGeoTables(database.url)).rejects.toThrow(/n03.*N03-2025.*N03-2026/);
    await createStaging({ ...CURRENT, naturalEarth: '5.1.1' });
    await expect(buildGeoTables(database.url)).rejects.toThrow(/naturalEarth.*5\.1\.1.*5\.1\.2/);
    expect(await snapshot()).toEqual(before);
    const [row] = await sql<{ version: string }[]>`select version from geo_datasets where name = 'n03'`;
    expect(row?.version).toBe(GEO_FIXTURE_DATASET_VERSIONS.n03);
  });

  it('staging がなければ止まり、何も変わらない', async () => {
    const before = await snapshot();
    await sql`drop schema if exists geo_staging cascade`;
    await expect(buildGeoTables(database.url)).rejects.toThrow(/geo_staging/);
    expect(await snapshot()).toEqual(before);
  });

  it('政令市の表にない市の区があれば止まり、何も変わらない（途中で失敗しても前の表が残る）', async () => {
    const before = await snapshot();
    const unknownWard: N03Row = { n03_001: '神奈川県', n03_003: null, n03_004: '架空市', n03_005: '北区', n03_007: '14191', wkt: rect(139.3, 35.3, 139.4, 35.4) };
    await createStaging(CURRENT, [...N03_ROWS, unknownWard]);
    await expect(buildGeoTables(database.url)).rejects.toThrow(/架空市/);
    expect(await snapshot()).toEqual(before);
  });
});
