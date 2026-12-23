#!/bin/sh
# 区域のデータを geo_staging に入れる（design.md「GeoDatasets / GeoFetch / GeoBuild / GeoFixture」。3.12、11.1）。
# 取り込みの手順の 2 番目（docs/development.md「区域のデータ」）：
#   docker compose --profile geo run --rm geo-import
# Compose の geo-import（GDAL のイメージ）の中で動き、.geo-cache/ を /geo-cache に読むだけで mount する。
# - pnpm db:geo:fetch が書いた一覧（geo-cache.env）の版、ファイル、SHA-256 を使う。SHA-256 が合わなければ止まる
# - geo_staging を消して作り直し、ogr2ogr で n03（N03）と countries（Natural Earth）に入れる（列名は小文字になる）
# - 最後に geo_staging.versions に入れた版を書く。pnpm db:geo:build はこの版が定数と同じときだけ最終の表を作る
#   （途中で失敗したときは versions がないので、build は止まる）
# N03 は JGD2011 の緯度経度だが、WGS 84 との差は 1 m に満たないので、変換せずに SRID 4326 とみなす（-a_srs）
set -eu

CACHE_DIR="${GEO_CACHE_DIR:-/geo-cache}"
MANIFEST="$CACHE_DIR/geo-cache.env"

if [ ! -f "$MANIFEST" ]; then
  echo "geo import: $MANIFEST not found (run pnpm --filter @menehune/db db:geo:fetch first)" >&2
  exit 1
fi
if [ -z "${DATABASE_URL:-}" ]; then
  echo "geo import: DATABASE_URL is not set" >&2
  exit 1
fi

# 一覧は db:geo:fetch が datasets.ts の定数から書いたもの（値は英数字と ./-_ だけ）
# shellcheck disable=SC1090
. "$MANIFEST"

cd "$CACHE_DIR"
echo "geo import: checking SHA-256"
echo "$N03_SHA256  $N03_FILE" | sha256sum -c -
echo "$NATURAL_EARTH_SHA256  $NATURAL_EARTH_FILE" | sha256sum -c -

# libpq の URI は postgresql:// でも postgres:// でもよいが、GDAL は postgresql:// で URI と見分ける
PG="PG:postgresql://${DATABASE_URL#*://}"

echo "geo import: recreating schema geo_staging"
ogrinfo "$PG" -q -sql "DROP SCHEMA IF EXISTS geo_staging CASCADE" > /dev/null
ogrinfo "$PG" -q -sql "CREATE SCHEMA geo_staging" > /dev/null

load() {
  table="$1"; columns="$2"; source="$3"
  echo "geo import: loading geo_staging.$table from $source"
  ogr2ogr -f PostgreSQL "$PG" "$source" \
    -nln "$table" -select "$columns" \
    -lco SCHEMA=geo_staging -lco GEOMETRY_NAME=geom -lco FID=fid -lco PRECISION=NO -lco SPATIAL_INDEX=NONE \
    -nlt PROMOTE_TO_MULTI -a_srs EPSG:4326 \
    --config PG_USE_COPY YES -gt 65536
}

load n03 "N03_001,N03_002,N03_003,N03_004,N03_005,N03_007" "$N03_SOURCE"
load countries "ISO_A2,ISO_A2_EH,ISO_A3_EH,ADM0_A3,NAME_JA,NAME_EN" "$NATURAL_EARTH_SOURCE"

ogrinfo "$PG" -q -sql "CREATE TABLE geo_staging.versions (name text PRIMARY KEY, version text NOT NULL)" > /dev/null
ogrinfo "$PG" -q -sql "INSERT INTO geo_staging.versions (name, version) VALUES ('n03', '$N03_VERSION'), ('naturalEarth', '$NATURAL_EARTH_VERSION')" > /dev/null
echo "geo import: done (n03 $N03_VERSION, naturalEarth $NATURAL_EARTH_VERSION). Next: pnpm --filter @menehune/db db:geo:build"
