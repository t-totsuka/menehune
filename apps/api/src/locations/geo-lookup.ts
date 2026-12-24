// 区域の判定と区域の形の読み出し（design.md「GeoLookup」）。区域の表（geo_*）だけを使い、外部のサービスを使わない（3.12）。
// 判定の順：
//   (1) 点を含む市区町村（ST_Covers、GiST）→ 国内
//   (2) 22,224 m 以内の最も近い市区町村 → 国内（3.9）
//   (3) 点を含む国 → 国外
//   (4) 22,224 m 以内の最も近い国 → 国外（3.10）
//   (5) どれもなければ far（1.14）
// 最も近い区域は、geometry の KNN（geom <-> 点）で候補を 5 件に絞り、ST_Distance（geography）で 22,224 m 以内を確かめる。
// 国内のときの国の名前は geo_countries の JP の行から取る。区域の表が空なら GeoDataMissingError を投げる（窓口は 503）
import { sql, type Db, type SQL } from '@menehune/db';
import type { LatLon } from '@menehune/shared';
import type { Resolution } from './resolution';

export type { Resolution } from './resolution';

/** 最も近い区域として認める距離（m）。約 12 海里（3.9、3.10） */
export const NEAREST_AREA_MAX_METERS = 22_224;
/** 最も近い区域の、KNN で絞る候補の数 */
const NEAREST_CANDIDATES = 5;
/** 区域の形の座標の小数の桁数 */
const SHAPE_DECIMALS = 5;

/** GeoJSON の MultiPolygon（座標は [経度, 緯度]） */
export interface GeoJsonMultiPolygon {
  readonly type: 'MultiPolygon';
  readonly coordinates: number[][][][];
}

export interface AreaShape {
  readonly code: string;
  readonly kind: 'municipality' | 'prefecture' | 'country';
  /** display_geom（小数 5 桁） */
  readonly geometry: GeoJsonMultiPolygon;
}

export interface GeoLookup {
  resolve(point: LatLon): Promise<Resolution>;
  areaShape(kind: 'municipality' | 'prefecture', code: string): Promise<AreaShape | null>;
  countryShape(code: string): Promise<AreaShape | null>;
}

/** 区域のデータを取り込んでいない（表が空か、日本の行や都道府県の行が欠けている）。窓口は 503 にする */
export class GeoDataMissingError extends Error {
  constructor(detail: string) {
    super(`geo data missing: ${detail}`);
    this.name = 'GeoDataMissingError';
  }
}

type Row = Record<string, unknown>;

interface DomesticRow extends Row {
  code: string;
  name: string;
  lat: number;
  lon: number;
  prefecture_code: string | null;
  prefecture_name: string | null;
  prefecture_lat: number | null;
  prefecture_lon: number | null;
}

interface CountryRow extends Row {
  code: string;
  name_ja: string;
  name_en: string;
}

interface ShapeRow extends Row {
  code: string;
  geometry: GeoJsonMultiPolygon;
}

/** 点の SQL（SRID 4326）。値は数なので型を明示して渡す */
function pointSql(point: LatLon): SQL {
  return sql`ST_SetSRID(ST_MakePoint(${point.longitude}::float8, ${point.latitude}::float8), 4326)`;
}

/** 市区町村の行の列（都道府県を結ぶ）。from に m（geo_municipalities）がある前提 */
const DOMESTIC_COLUMNS = sql`
  m.code, m.name, ST_Y(m.representative_point) as lat, ST_X(m.representative_point) as lon,
  p.code as prefecture_code, p.name as prefecture_name,
  ST_Y(p.representative_point) as prefecture_lat, ST_X(p.representative_point) as prefecture_lon`;

export function createGeoLookup(db: Db): GeoLookup {
  // 生の SQL の行。列の型は SQL の側で決めたものを、呼び出し側の型として受け取る
  async function rows<T extends Row>(query: SQL): Promise<T[]> {
    return [...(await db.execute<T>(query))] as T[];
  }

  /** 区域の 3 つの表のどれかが空なら投げる */
  async function assertDataLoaded(): Promise<void> {
    const [row] = await rows<{ loaded: boolean }>(sql`
      select exists (select 1 from geo_municipalities) and exists (select 1 from geo_prefectures)
             and exists (select 1 from geo_countries) as loaded`);
    if (!row?.loaded) throw new GeoDataMissingError('geo tables are empty');
  }

  async function japan(): Promise<{ code: 'JP'; ja: string; en: string }> {
    const [row] = await rows<CountryRow>(sql`select code, name_ja, name_en from geo_countries where code = 'JP'`);
    if (!row) throw new GeoDataMissingError('geo_countries has no JP row');
    return { code: 'JP', ja: row.name_ja, en: row.name_en };
  }

  async function domestic(row: DomesticRow): Promise<Resolution> {
    if (row.prefecture_code === null || row.prefecture_name === null || row.prefecture_lat === null || row.prefecture_lon === null) {
      throw new GeoDataMissingError(`geo_prefectures has no row for municipality ${row.code}`);
    }
    return {
      kind: 'domestic',
      municipality: { code: row.code, name: row.name, point: { latitude: row.lat, longitude: row.lon } },
      prefecture: {
        code: row.prefecture_code,
        name: row.prefecture_name,
        point: { latitude: row.prefecture_lat, longitude: row.prefecture_lon },
      },
      country: await japan(),
    };
  }

  function abroad(row: CountryRow): Resolution {
    return { kind: 'abroad', country: { code: row.code, ja: row.name_ja, en: row.name_en } };
  }

  async function shape(kind: AreaShape['kind'], table: SQL, code: string): Promise<AreaShape | null> {
    const [row] = await rows<ShapeRow>(sql`
      select code, ST_AsGeoJSON(display_geom, ${SHAPE_DECIMALS}::int)::json as geometry
      from ${table} where code = ${code}`);
    return row ? { code: row.code, kind, geometry: row.geometry } : null;
  }

  return {
    async resolve(point) {
      await assertDataLoaded();
      const target = pointSql(point);

      // (1) 点を含む市区町村。境界の上で 2 つに含まれるときはコードの小さいほう
      const [covering] = await rows<DomesticRow>(sql`
        select ${DOMESTIC_COLUMNS}
        from geo_municipalities m left join geo_prefectures p on p.code = m.prefecture_code
        where ST_Covers(m.geom, ${target})
        order by m.code limit 1`);
      if (covering) return domestic(covering);

      // (2) 22,224 m 以内の最も近い市区町村（3.9）
      const [nearMunicipality] = await rows<DomesticRow>(sql`
        select ${DOMESTIC_COLUMNS}
        from (
          select code, geom from geo_municipalities order by geom <-> ${target} limit ${NEAREST_CANDIDATES}
        ) as c
        join geo_municipalities m on m.code = c.code
        left join geo_prefectures p on p.code = m.prefecture_code
        where ST_Distance(c.geom::geography, ${target}::geography) <= ${NEAREST_AREA_MAX_METERS}
        order by ST_Distance(c.geom::geography, ${target}::geography), m.code limit 1`);
      if (nearMunicipality) return domestic(nearMunicipality);

      // (3) 点を含む国
      const [coveringCountry] = await rows<CountryRow>(sql`
        select code, name_ja, name_en from geo_countries
        where ST_Covers(geom, ${target})
        order by code limit 1`);
      if (coveringCountry) return abroad(coveringCountry);

      // (4) 22,224 m 以内の最も近い国（3.10）
      const [nearCountry] = await rows<CountryRow>(sql`
        select code, name_ja, name_en
        from (
          select code, name_ja, name_en, geom from geo_countries order by geom <-> ${target} limit ${NEAREST_CANDIDATES}
        ) as c
        where ST_Distance(c.geom::geography, ${target}::geography) <= ${NEAREST_AREA_MAX_METERS}
        order by ST_Distance(c.geom::geography, ${target}::geography), code limit 1`);
      if (nearCountry) return abroad(nearCountry);

      // (5) 陸から遠い（1.14）
      return { kind: 'far' };
    },

    areaShape(kind, code) {
      return shape(kind, kind === 'municipality' ? sql`geo_municipalities` : sql`geo_prefectures`, code);
    },

    countryShape(code) {
      return shape('country', sql`geo_countries`, code);
    },
  };
}
