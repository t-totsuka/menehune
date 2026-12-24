// `pnpm db:geo:fixture [--if-empty]`：テストと開発用の小さな区域（geo/fixtures/*.geojson）を区域の表に入れる
// （design.md「GeoDatasets / GeoFetch / GeoBuild / GeoFixture」の GeoFixture。3.12）。
// - 結合テストは一時の DB ごとに loadGeoFixture を呼ぶ（src/test-support.ts から書き出す）
// - Compose の migrate は GEO_FIXTURE=enabled のときだけ、構造の変更のあとに --if-empty で流す（開発と E2E）
//
// 作り方は取り込み（geo/build.sql）と同じ規則にする：
// - 市区町村：コードの末尾が 000 の所属未定地を除き、コードごとにまとめる
// - 都道府県：所属未定地を含めて、都道府県ごとに市区町村の形を ST_Union でまとめる（都道府県の形は fixture に持たない）
// - どれも geom（判定用）、display_geom（ST_SimplifyPreserveTopology。市区町村 0.0005°、都道府県 0.001°、国 0.01°）、
//   representative_point（ST_PointOnSurface。国にはない）を作る
// - 1 つのトランザクションで、区域の表を空にしてから入れ、geo_datasets に fixture とわかる版を書く。何度流しても同じ結果
// - --if-empty（ifEmpty）は、区域の表のどれかに行があれば何もしない（取り込んだ実データを fixture で上書きしない）
//
// fixture の形は実データ（N03、Natural Earth の日本の見方）を手で簡略化した近似で、頂点は数個から十数個。
// GEO_FIXTURE_POINTS の地点のふるまいが成り立つように作ってあり、結合テストで確かめる（区域の判定の 3.2 も使う）
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GEO_DATASET_VERSIONS, parseEnv, type LatLon } from '@menehune/shared';
import postgres from 'postgres';
import { z } from 'zod';

/** fixture の地点。緯度経度（WGS 84） */
export type GeoFixturePoint = LatLon;

/**
 * fixture の形が成り立たせる地点。距離は ST_Distance（geography）での値
 */
export const GEO_FIXTURE_POINTS = {
  /** 千代田区役所の近く → 千代田区（13101）、東京都、日本 */
  chiyoda: { latitude: 35.694, longitude: 139.7536 },
  /** 東京駅（丸の内）→ 千代田区（13101） */
  tokyoStation: { latitude: 35.681236, longitude: 139.767125 },
  /** 中央区役所の近く → 中央区（13102） */
  chuo: { latitude: 35.6706, longitude: 139.772 },
  /** 東京湾の所属未定地 → どの市区町村にも含まれず、東京都と日本に含まれる。最も近い市区町村は中央区（約 6.9 km） */
  tokyoUnassigned: { latitude: 35.5925, longitude: 139.8275 },
  /** 横浜市役所の近く → 横浜市（14100。政令市は市のコード）、神奈川県 */
  yokohama: { latitude: 35.4437, longitude: 139.638 },
  /** 相模原市役所の近く → 相模原市（14150）、神奈川県 */
  sagamihara: { latitude: 35.5714, longitude: 139.3733 },
  /** 野辺山 → 南牧村（20305）、長野県 */
  minamimaki: { latitude: 35.9417, longitude: 138.4722 },
  /** 色丹島の中 → 色丹村（01695）、北海道、日本 */
  shikotan: { latitude: 43.8, longitude: 146.75 },
  /** 色丹島の南の海岸から約 1 km（約 988 m）の海上 → どの区域にも含まれず、最も近い市区町村は色丹村（22,224 m 以内） */
  offshore1km: { latitude: 43.735, longitude: 146.8 },
  /** 色丹島の南東約 30 km（約 30.2 km）の沖 → どの市区町村からも、どの国からも 22,224 m より遠い */
  offshore30km: { latitude: 43.54, longitude: 147.06 },
  /** 韓国の西岸の沖 → どの国にも含まれず、最も近い国は大韓民国（約 7.2 km）。市区町村からは 22,224 m より遠い */
  koreaOffshore: { latitude: 37.3, longitude: 126.15 },
  /** ソウル市庁 → 大韓民国（KR） */
  seoul: { latitude: 37.5663, longitude: 126.9779 },
  /** ホノルル（オアフ島）→ アメリカ合衆国（US） */
  honolulu: { latitude: 21.3069, longitude: -157.8583 },
  /** パリ → フランス（FR） */
  paris: { latitude: 48.8566, longitude: 2.3522 },
} as const satisfies Record<string, GeoFixturePoint>;

/** geo_datasets に書く fixture の版。実データの版（GEO_DATASET_VERSIONS）と見分けられるよう fixture: を前に付ける */
export const GEO_FIXTURE_DATASET_VERSIONS = {
  n03: `fixture:${GEO_DATASET_VERSIONS.n03.version}`,
  naturalEarth: `fixture:${GEO_DATASET_VERSIONS.naturalEarth.version}`,
} as const;

export interface GeoFixtureResult {
  /** 入れたか（--if-empty で行があったときは false） */
  loaded: boolean;
  municipalities: number;
  prefectures: number;
  countries: number;
}

const FIXTURES_DIR = new URL('../geo/fixtures/', import.meta.url);

const featureCollection = <P extends z.ZodType>(properties: P) =>
  z.object({
    type: z.literal('FeatureCollection'),
    features: z.array(z.object({ type: z.literal('Feature'), properties, geometry: z.object({ type: z.enum(['Polygon', 'MultiPolygon']) }).loose() })).min(1),
  });

const municipalityFixture = featureCollection(
  z.object({ code: z.string().regex(/^\d{5}$/), prefecture_code: z.string().regex(/^\d{2}$/), prefecture_name: z.string().min(1), name: z.string().min(1) }),
);
const countryFixture = featureCollection(z.object({ code: z.string().regex(/^[A-Z]{2}$/), name_ja: z.string().min(1), name_en: z.string().min(1) }));

function readFixture<T>(file: string, schema: z.ZodType<T>): T {
  return schema.parse(JSON.parse(readFileSync(new URL(file, FIXTURES_DIR), 'utf8')));
}

/** fixture を区域の表に入れる。ifEmpty のときは、区域の表のどれかに行があれば何もしない */
export async function loadGeoFixture(databaseUrl: string, options: { ifEmpty?: boolean } = {}): Promise<GeoFixtureResult> {
  const municipalities = readFixture('municipalities.geojson', municipalityFixture);
  const countries = readFixture('countries.geojson', countryFixture);
  const client = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    return await client.begin(async (tx) => {
      // 同時に流れても、確かめてから入れるまでの間にほかが入れないよう、先に表を押さえる
      await tx`lock table geo_municipalities, geo_prefectures, geo_countries, geo_datasets in share row exclusive mode`;
      if (options.ifEmpty) {
        const [row] = await tx<{ found: boolean }[]>`
          select exists (select 1 from geo_municipalities) or exists (select 1 from geo_prefectures)
                 or exists (select 1 from geo_countries) as found`;
        if (row?.found) return { loaded: false, municipalities: 0, prefectures: 0, countries: 0 };
      }
      await tx`truncate geo_municipalities, geo_prefectures, geo_countries`;
      // GeoJSON は tx.json で jsonb として渡す（文字列を ::jsonb にすると、JSON の文字列の値として送られてしまう）
      const source = tx`
        select f->'properties' as p, ST_SetSRID(ST_GeomFromGeoJSON(f->'geometry'), 4326) as g
        from jsonb_array_elements(${tx.json(municipalities)}->'features') as f`;
      const m = await tx`
        insert into geo_municipalities (code, prefecture_code, name, geom, display_geom, representative_point)
        select code, prefecture_code, name, geom, ST_Multi(ST_SimplifyPreserveTopology(geom, 0.0005)), ST_PointOnSurface(geom)
        from (
          select p->>'code' as code, p->>'prefecture_code' as prefecture_code, p->>'name' as name, ST_Multi(ST_Union(g)) as geom
          from (${source}) as s
          where right(p->>'code', 3) <> '000'
          group by 1, 2, 3
        ) as u`;
      const p = await tx`
        insert into geo_prefectures (code, name, geom, display_geom, representative_point)
        select code, name, geom, ST_Multi(ST_SimplifyPreserveTopology(geom, 0.001)), ST_PointOnSurface(geom)
        from (
          select p->>'prefecture_code' as code, p->>'prefecture_name' as name, ST_Multi(ST_Union(g)) as geom
          from (${source}) as s
          group by 1, 2
        ) as u`;
      const c = await tx`
        insert into geo_countries (code, name_ja, name_en, geom, display_geom)
        select code, name_ja, name_en, geom, ST_Multi(ST_SimplifyPreserveTopology(geom, 0.01))
        from (
          select f->'properties'->>'code' as code, f->'properties'->>'name_ja' as name_ja, f->'properties'->>'name_en' as name_en,
                 ST_Multi(ST_Union(ST_SetSRID(ST_GeomFromGeoJSON(f->'geometry'), 4326))) as geom
          from jsonb_array_elements(${tx.json(countries)}->'features') as f
          group by 1, 2, 3
        ) as u`;
      await tx`
        insert into geo_datasets (name, version, base_date, imported_at)
        values ('n03', ${GEO_FIXTURE_DATASET_VERSIONS.n03}, ${GEO_DATASET_VERSIONS.n03.baseDate}, now()),
               ('naturalEarth', ${GEO_FIXTURE_DATASET_VERSIONS.naturalEarth}, null, now())
        on conflict (name) do update set version = excluded.version, base_date = excluded.base_date, imported_at = excluded.imported_at`;
      return { loaded: true, municipalities: m.count, prefectures: p.count, countries: c.count };
    });
  } finally {
    await client.end({ timeout: 1 });
  }
}

/** 直接実行されたときだけ CLI として動く（test-support から読み込まれたときは動かない） */
function isMain(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  const env = parseEnv(z.object({ DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }) }), process.env, 'geo fixture');
  const ifEmpty = process.argv.slice(2).includes('--if-empty');
  try {
    const result = await loadGeoFixture(env.DATABASE_URL, { ifEmpty });
    console.log(
      result.loaded
        ? `geo fixture: loaded (municipalities ${result.municipalities}, prefectures ${result.prefectures}, countries ${result.countries})`
        : 'geo fixture: skipped (geo tables are not empty)',
    );
  } catch (err) {
    console.error(`geo fixture failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}
