// `pnpm db:geo:build`：geo_staging から最終の区域の表を作り直す（design.md「GeoDatasets / GeoFetch / GeoBuild / GeoFixture」の
// GeoBuild。3.12、11.1、11.2）。取り込みの手順の 3 番目（docs/development.md「区域のデータ」）。
// - 全体を 1 つのトランザクションで流す。途中で失敗すれば前の表が残る
// - geo_staging.versions の版が GEO_DATASET_VERSIONS（datasets.ts）と違えば、何も変えずに止まる
// - geo/build.sql で区域の表を空にしてから入れ、geo_datasets に版と取り込んだ日時を書く。何度流しても同じ結果
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GEO_DATASET_VERSIONS, parseEnv } from '@menehune/shared';
import postgres from 'postgres';
import { z } from 'zod';
import { DESIGNATED_CITIES, GEO_DATASETS } from '../geo/datasets';

export interface GeoBuildResult {
  municipalities: number;
  prefectures: number;
  countries: number;
}

const BUILD_SQL = new URL('../geo/build.sql', import.meta.url);

/** staging の版と定数を比べる。違うもの、ないものを並べて止める */
async function assertStagingVersions(tx: postgres.TransactionSql): Promise<void> {
  const [exists] = await tx<{ found: boolean }[]>`select to_regclass('geo_staging.versions') is not null as found`;
  if (!exists?.found) throw new Error('geo build: geo_staging.versions not found (run geo-import first)');
  const rows = await tx<{ name: string; version: string }[]>`select name, version from geo_staging.versions`;
  const loaded = new Map(rows.map((r) => [r.name, r.version]));
  const problems = Object.values(GEO_DATASETS)
    .filter((d) => loaded.get(d.name) !== d.version)
    .map((d) => `${d.name}: staging ${loaded.get(d.name) ?? '(none)'}, expected ${d.version}`);
  if (problems.length > 0) throw new Error(`geo build: staging version mismatch (${problems.join('; ')})`);
}

/** staging から最終の区域の表を作り直し、版を記録する */
export async function buildGeoTables(databaseUrl: string): Promise<GeoBuildResult> {
  const buildSql = readFileSync(BUILD_SQL, 'utf8');
  const client = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    return await client.begin(async (tx) => {
      // 作り直すあいだ、fixture の読み込みやほかの build が同時に書かないよう、先に表を押さえる
      await tx`lock table geo_municipalities, geo_prefectures, geo_countries, geo_datasets in share row exclusive mode`;
      await assertStagingVersions(tx);
      await tx`create temp table geo_designated_cities (code text primary key, prefecture_code text not null, name text not null) on commit drop`;
      for (const city of DESIGNATED_CITIES) {
        await tx`insert into geo_designated_cities (code, prefecture_code, name) values (${city.code}, ${city.prefectureCode}, ${city.name})`;
      }
      // build.sql は複数の文なので、パラメータなしの simple の手順で流す（migrator.ts と同じ）
      await tx.unsafe(buildSql).simple();
      await tx`
        insert into geo_datasets (name, version, base_date, imported_at)
        values ('n03', ${GEO_DATASETS.n03.version}, ${GEO_DATASET_VERSIONS.n03.baseDate}, now()),
               ('naturalEarth', ${GEO_DATASETS.naturalEarth.version}, null, now())
        on conflict (name) do update set version = excluded.version, base_date = excluded.base_date, imported_at = excluded.imported_at`;
      const [row] = await tx<{ m: number; p: number; c: number }[]>`
        select (select count(*)::int from geo_municipalities) as m, (select count(*)::int from geo_prefectures) as p,
               (select count(*)::int from geo_countries) as c`;
      return { municipalities: row?.m ?? 0, prefectures: row?.p ?? 0, countries: row?.c ?? 0 };
    });
  } finally {
    await client.end({ timeout: 1 });
  }
}

/** 直接実行されたときだけ CLI として動く（テストから読み込まれたときは動かない） */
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
  const env = parseEnv(z.object({ DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }) }), process.env, 'geo build');
  try {
    const started = Date.now();
    const result = await buildGeoTables(env.DATABASE_URL);
    console.log(
      `geo build: done in ${Math.round((Date.now() - started) / 1000)} s ` +
        `(municipalities ${result.municipalities}, prefectures ${result.prefectures}, countries ${result.countries})`,
    );
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
