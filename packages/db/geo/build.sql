-- geo_staging から最終の区域の表を作り直す（design.md「GeoDatasets / GeoFetch / GeoBuild / GeoFixture」の GeoBuild。
-- 3.12、11.1）。scripts/geo-build.ts が 1 つのトランザクションの中で流す。途中で失敗すれば前の表が残る。
--
-- 前提（geo-build.ts が流す前に用意する）：
-- - geo_staging.n03、geo_staging.countries：docker/geo-import.sh が ogr2ogr で入れる（列名は小文字。形は MultiPolygon、SRID 4326）
-- - staging の版が定数と同じこと（geo-build.ts が確かめる）
-- - 一時の表 geo_designated_cities (code, prefecture_code, name)：geo/datasets.ts の政令市 20 市
-- geo_datasets への版の記録は、この SQL のあとに geo-build.ts が同じトランザクションで行う
--
-- 規則は fixture の読み込み（scripts/geo-fixture.ts）と同じにする：
-- - 市区町村：所属未定地（コードの末尾が 000）を除く。政令市の区は市のコードと名前にまとめ、ほかは N03_007 ごとにまとめる。
--   名前は N03_004（郡の名前は N03_003 にあり、付けない）
-- - 都道府県：所属未定地を含め、都道府県ごとにまとめる
-- - 国：ISO_A2_EH（-99 なら ADM0_A3）ごとにまとめる。同じコードの地物が複数ある（FR、AU、BR）ときは、
--   名前を ADM0_A3 が ISO_A3_EH と同じ地物（本国）から取る
-- - display_geom は ST_SimplifyPreserveTopology（市区町村 0.0005°、都道府県 0.001°、国 0.01°）、
--   representative_point は ST_PointOnSurface（必ず区域の中。国にはない）

-- 形を直して面だけにした N03 の地物（実データには自己交差などの不正な形がわずかにある）
create temp table geo_build_n03 on commit drop as
select left(n03_007, 2) as prefecture_code,
       n03_001 as prefecture_name,
       n03_004 as name,
       nullif(n03_005, '') as ward,
       n03_007 as code,
       ST_Multi(ST_CollectionExtract(ST_MakeValid(geom), 3)) as geom
from geo_staging.n03;

delete from geo_build_n03 where ST_IsEmpty(geom);

-- コードのない地物、表にない政令市の区があれば止める（市区町村が黙って欠けないように）
do $$
declare
  missing text;
begin
  select string_agg(distinct coalesce(prefecture_name, '?') || ' ' || coalesce(name, '?'), ', ') into missing
  from geo_build_n03 where code is null or code !~ '^\d{5}$';
  if missing is not null then
    raise exception 'geo build: N03 features without a valid N03_007: %', missing;
  end if;
  select string_agg(distinct s.prefecture_name || ' ' || s.name || ' ' || s.ward, ', ') into missing
  from geo_build_n03 s
  where s.ward is not null
    and not exists (select 1 from geo_designated_cities c where c.prefecture_code = s.prefecture_code and c.name = s.name);
  if missing is not null then
    raise exception 'geo build: wards of unknown designated cities (add them to geo/datasets.ts): %', missing;
  end if;
end $$;

truncate geo_municipalities, geo_prefectures, geo_countries;

insert into geo_municipalities (code, prefecture_code, name, geom, display_geom, representative_point)
select code, prefecture_code, name, geom, ST_Multi(ST_SimplifyPreserveTopology(geom, 0.0005)), ST_PointOnSurface(geom)
from (
  select coalesce(c.code, s.code) as code, s.prefecture_code, coalesce(c.name, s.name) as name, ST_Multi(ST_Union(s.geom)) as geom
  from geo_build_n03 s
  left join geo_designated_cities c on s.ward is not null and c.prefecture_code = s.prefecture_code and c.name = s.name
  where right(s.code, 3) <> '000'
  group by 1, 2, 3
) as u;

-- 都道府県は、まとめた市区町村の形と所属未定地を合わせる（N03 の地物を直接まとめるより速い）
insert into geo_prefectures (code, name, geom, display_geom, representative_point)
select u.code, n.name, u.geom, ST_Multi(ST_SimplifyPreserveTopology(u.geom, 0.001)), ST_PointOnSurface(u.geom)
from (
  select prefecture_code as code, ST_Multi(ST_Union(geom)) as geom
  from (
    select prefecture_code, geom from geo_municipalities
    union all
    select prefecture_code, geom from geo_build_n03 where right(code, 3) = '000'
  ) as parts
  group by 1
) as u
join (select distinct prefecture_code, prefecture_name as name from geo_build_n03) as n on n.prefecture_code = u.code;

insert into geo_countries (code, name_ja, name_en, geom, display_geom)
select code, name_ja, name_en, geom, ST_Multi(ST_SimplifyPreserveTopology(geom, 0.01))
from (
  select case when iso_a2_eh = '-99' then adm0_a3 else iso_a2_eh end as code,
         (array_agg(name_ja order by (adm0_a3 = iso_a3_eh) desc nulls last, adm0_a3))[1] as name_ja,
         (array_agg(name_en order by (adm0_a3 = iso_a3_eh) desc nulls last, adm0_a3))[1] as name_en,
         ST_Multi(ST_Union(ST_CollectionExtract(ST_MakeValid(geom), 3))) as geom
  from geo_staging.countries
  group by 1
) as u;
