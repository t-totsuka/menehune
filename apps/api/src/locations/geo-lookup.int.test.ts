// 区域の判定と区域の形の読み出し（design.md「GeoLookup」）を、fixture の区域を入れた一時の DB で確かめる。
// 判定の順（点を含む市区町村 → 22,224 m 以内の最も近い市区町村 → 点を含む国 → 22,224 m 以内の最も近い国 → 陸から遠い）、
// 国内の国の名前を geo_countries の JP の行から取ること、形が小数 5 桁の GeoJSON の MultiPolygon であること、
// 区域の表が空なら失敗することを確かめる（1.14、3.5、3.6、3.9、3.10、3.12）
import { fileURLToPath } from 'node:url';
import { createDb, runMigrations, type DbHandle } from '@menehune/db';
import { createTempDatabase, GEO_FIXTURE_POINTS, loadGeoFixture } from '@menehune/db/test-support';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGeoLookup, GeoDataMissingError, type AreaShape, type GeoLookup, type Resolution } from './geo-lookup';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));

const JAPAN = { code: 'JP', ja: '日本', en: 'Japan' } as const;
const KOREA = { code: 'KR', ja: '大韓民国', en: 'South Korea' } as const;

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let lookup: GeoLookup;
/** 区域を入れない一時の DB（表が空のときの失敗を確かめる） */
let emptyDatabase: Awaited<ReturnType<typeof createTempDatabase>>;
let emptyHandle: DbHandle;

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  await loadGeoFixture(database.url);
  handle = createDb(database.url);
  lookup = createGeoLookup(handle.db);
  emptyDatabase = await createTempDatabase();
  await runMigrations(emptyDatabase.url, MIGRATIONS);
  emptyHandle = createDb(emptyDatabase.url);
}, 60_000);

afterAll(async () => {
  await handle?.close();
  await database?.drop();
  await emptyHandle?.close();
  await emptyDatabase?.drop();
});

/** 国内の判定の結果の、市区町村と都道府県のコードと名前（代表点は別に確かめる） */
function domesticCodes(resolution: Resolution) {
  if (resolution.kind !== 'domestic') throw new Error(`expected domestic, got ${resolution.kind}`);
  return {
    municipality: { code: resolution.municipality.code, name: resolution.municipality.name },
    prefecture: { code: resolution.prefecture.code, name: resolution.prefecture.name },
    country: resolution.country,
  };
}

/** GeoJSON の座標の数をすべて取り出す */
function coordinateValues(shape: AreaShape): number[] {
  return shape.geometry.coordinates.flat(3);
}

/** 小数の桁数 */
function decimals(value: number): number {
  const [, fraction = ''] = String(value).split('.');
  return fraction.length;
}

describe('resolve', () => {
  it('点を含む市区町村があれば国内：千代田区、東京都、日本（国の名前は geo_countries の JP の行）', async () => {
    const resolution = await lookup.resolve(GEO_FIXTURE_POINTS.chiyoda);
    expect(domesticCodes(resolution)).toEqual({
      municipality: { code: '13101', name: '千代田区' },
      prefecture: { code: '13', name: '東京都' },
      country: JAPAN,
    });
  });

  it('国内のときは市区町村と都道府県の代表点を返し、代表点はそれぞれの形の中にある（3.5、3.6）', async () => {
    const resolution = await lookup.resolve(GEO_FIXTURE_POINTS.chiyoda);
    if (resolution.kind !== 'domestic') throw new Error('expected domestic');
    for (const { point, kind, code } of [
      { point: resolution.municipality.point, kind: 'municipality', code: '13101' },
      { point: resolution.prefecture.point, kind: 'prefecture', code: '13' },
    ] as const) {
      expect(Number.isFinite(point.latitude) && Number.isFinite(point.longitude)).toBe(true);
      // 代表点をもう一度判定すると、同じ市区町村（都道府県）になる
      const again = await lookup.resolve(point);
      if (again.kind !== 'domestic') throw new Error('representative point is not domestic');
      expect(kind === 'municipality' ? again.municipality.code : again.prefecture.code).toBe(code);
    }
  });

  it('色丹島の中は色丹村、北海道', async () => {
    expect(domesticCodes(await lookup.resolve(GEO_FIXTURE_POINTS.shikotan))).toEqual({
      municipality: { code: '01695', name: '色丹村' },
      prefecture: { code: '01', name: '北海道' },
      country: JAPAN,
    });
  });

  it('所属未定地（どの市区町村にも含まれない）は、最も近い市区町村の中央区にする（3.9）', async () => {
    expect(domesticCodes(await lookup.resolve(GEO_FIXTURE_POINTS.tokyoUnassigned))).toEqual({
      municipality: { code: '13102', name: '中央区' },
      prefecture: { code: '13', name: '東京都' },
      country: JAPAN,
    });
  });

  it('海岸から約 1 km の海上は、22,224 m 以内の最も近い市区町村（色丹村）にする（3.9）', async () => {
    expect(domesticCodes(await lookup.resolve(GEO_FIXTURE_POINTS.offshore1km))).toEqual({
      municipality: { code: '01695', name: '色丹村' },
      prefecture: { code: '01', name: '北海道' },
      country: JAPAN,
    });
  });

  it('約 30 km 沖は、どの区域からも 22,224 m より遠いので far（1.14）', async () => {
    expect(await lookup.resolve(GEO_FIXTURE_POINTS.offshore30km)).toEqual({ kind: 'far' });
  });

  it('点を含む国があれば国外：ソウルは大韓民国', async () => {
    expect(await lookup.resolve(GEO_FIXTURE_POINTS.seoul)).toEqual({ kind: 'abroad', country: KOREA });
  });

  it('国外の海上は、22,224 m 以内の最も近い国にする：韓国の西岸の沖は大韓民国（3.10）', async () => {
    expect(await lookup.resolve(GEO_FIXTURE_POINTS.koreaOffshore)).toEqual({ kind: 'abroad', country: KOREA });
  });

  it('ホノルルとパリは、それぞれアメリカ合衆国とフランス', async () => {
    expect(await lookup.resolve(GEO_FIXTURE_POINTS.honolulu)).toMatchObject({ kind: 'abroad', country: { code: 'US' } });
    expect(await lookup.resolve(GEO_FIXTURE_POINTS.paris)).toMatchObject({ kind: 'abroad', country: { code: 'FR' } });
  });

  it('区域の表が空なら GeoDataMissingError で失敗する', async () => {
    const empty = createGeoLookup(emptyHandle.db);
    await expect(empty.resolve(GEO_FIXTURE_POINTS.chiyoda)).rejects.toBeInstanceOf(GeoDataMissingError);
    await expect(empty.resolve(GEO_FIXTURE_POINTS.offshore30km)).rejects.toBeInstanceOf(GeoDataMissingError);
  });
});

describe('areaShape と countryShape', () => {
  it.each([
    { kind: 'municipality', code: '13101' },
    { kind: 'prefecture', code: '13' },
  ] as const)('$kind の $code の形を、小数 5 桁までの GeoJSON の MultiPolygon で返す', async ({ kind, code }) => {
    const shape = await lookup.areaShape(kind, code);
    expect(shape).not.toBeNull();
    if (!shape) return;
    expect(shape.code).toBe(code);
    expect(shape.kind).toBe(kind);
    expect(shape.geometry.type).toBe('MultiPolygon');
    const values = coordinateValues(shape);
    expect(values.length).toBeGreaterThan(0);
    for (const value of values) expect(decimals(value)).toBeLessThanOrEqual(5);
  });

  it('国の形も、小数 5 桁までの GeoJSON の MultiPolygon で返す', async () => {
    const shape = await lookup.countryShape('KR');
    expect(shape).toMatchObject({ code: 'KR', kind: 'country', geometry: { type: 'MultiPolygon' } });
    if (!shape) return;
    for (const value of coordinateValues(shape)) expect(decimals(value)).toBeLessThanOrEqual(5);
  });

  it('ないコードは null', async () => {
    expect(await lookup.areaShape('municipality', '99999')).toBeNull();
    expect(await lookup.areaShape('prefecture', '99')).toBeNull();
    expect(await lookup.countryShape('ZZ')).toBeNull();
  });

  it('市区町村のコードで都道府県を引かない（kind ごとの表から引く）', async () => {
    expect(await lookup.areaShape('prefecture', '13101')).toBeNull();
    expect(await lookup.areaShape('municipality', '13')).toBeNull();
  });
});
