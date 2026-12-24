// 区域、投稿の位置、投稿の天気、天気の使い回しの表（design.md「LocationSchema」「Physical Data Model」）。
// 区域（geo_*）は取り込みでだけ書く。投稿の位置からはコードで引くだけで、外部キーは張らない
// （データの更新でコードが消えても投稿は残る。地名は保存のときの写しを持つ。3.11）。
// 投稿の位置は投稿 1 件に 0 か 1。約 1 km のずらしは会員の鍵と地点から計算するので、列は持たない。
// 投稿の天気は公開位置が点を持つ位置にだけ作り、位置の行を消すと一緒に消える（ON DELETE CASCADE。10.2）。
// 天気の使い回し（weather_observations）は格子と時刻で引き、個人と結び付けない（7.10）
import { LOCATION_PRECISIONS, WEATHER_CONDITIONS } from '@menehune/shared';
import { sql } from 'drizzle-orm';
import { check, date, index, integer, pgTable, primaryKey, real, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { multiPolygon, point } from './geometry';
import { posts } from './posts-comments';

/** 天気の状態：取得を待つ、取得済み、取得できない（7.7、7.8） */
const WEATHER_STATUSES = ['pending', 'available', 'unavailable'] as const;

/** 検査の制約の `in (...)` の並び。値は定数で、利用者の入力ではない */
const sqlList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

/** 市区町村（N03）。政令市は区をまとめた市のコード */
export const geoMunicipalities = pgTable(
  'geo_municipalities',
  {
    // 5 桁
    code: text('code').primaryKey(),
    // 2 桁
    prefectureCode: text('prefecture_code').notNull(),
    // 市区町村名（日本語）
    name: text('name').notNull(),
    // 判定用の形
    geom: multiPolygon('geom').notNull(),
    // 地図に出す、簡略にした形
    displayGeom: multiPolygon('display_geom').notNull(),
    // 代表点（3.5）
    representativePoint: point('representative_point').notNull(),
  },
  (t) => [index('geo_municipalities_geom_idx').using('gist', t.geom)],
);

/** 都道府県（市区町村をまとめた形） */
export const geoPrefectures = pgTable(
  'geo_prefectures',
  {
    code: text('code').primaryKey(),
    name: text('name').notNull(),
    geom: multiPolygon('geom').notNull(),
    displayGeom: multiPolygon('display_geom').notNull(),
    // 代表点（3.6）
    representativePoint: point('representative_point').notNull(),
  },
  (t) => [index('geo_prefectures_geom_idx').using('gist', t.geom)],
);

/** 国（Natural Earth）。code は ISO 3166-1 alpha-2 */
export const geoCountries = pgTable(
  'geo_countries',
  {
    code: text('code').primaryKey(),
    nameJa: text('name_ja').notNull(),
    nameEn: text('name_en').notNull(),
    geom: multiPolygon('geom').notNull(),
    displayGeom: multiPolygon('display_geom').notNull(),
  },
  (t) => [index('geo_countries_geom_idx').using('gist', t.geom)],
);

/** 取り込んだ区域のデータの版 */
export const geoDatasets = pgTable('geo_datasets', {
  name: text('name').primaryKey(),
  version: text('version').notNull(),
  baseDate: date('base_date', { mode: 'string' }),
  importedAt: timestamptz('imported_at').notNull(),
});

/** 投稿の位置。地点（exact）は本人にだけ返す */
export const postLocations = pgTable(
  'post_locations',
  {
    // 投稿は物理削除しないので、CASCADE はテストの後始末と将来の物理削除のためだけに効く
    postId: uuid('post_id')
      .primaryKey()
      .references(() => posts.id, { onDelete: 'cascade' }),
    exact: point('exact').notNull(),
    // 会員が選んだ精度
    chosenPrecision: text('chosen_precision', { enum: LOCATION_PRECISIONS }).notNull(),
    // 国外の読み替えを済ませた精度（3.7）
    effectivePrecision: text('effective_precision', { enum: LOCATION_PRECISIONS }).notNull(),
    // 公開位置の点。「国」は null（3.6 の不変条件）
    publicPoint: point('public_point'),
    // 「市区町村」「都道府県」のときの区域のコード
    areaCode: text('area_code'),
    // 地名の写し（保存のときの区域で決め、あとで変えない。3.11）
    countryCode: text('country_code').notNull(),
    countryNameJa: text('country_name_ja').notNull(),
    countryNameEn: text('country_name_en').notNull(),
    prefectureCode: text('prefecture_code'),
    prefectureName: text('prefecture_name'),
    municipalityName: text('municipality_name'),
    // IANA の時刻帯。「国」は null
    timeZone: text('time_zone'),
    updatedAt: timestamptz('updated_at').notNull(),
  },
  (t) => [
    check('post_locations_chosen_precision_check', sql`${t.chosenPrecision} in (${sqlList(LOCATION_PRECISIONS)})`),
    check('post_locations_effective_precision_check', sql`${t.effectivePrecision} in (${sqlList(LOCATION_PRECISIONS)})`),
    check('post_locations_public_point_check', sql`(${t.effectivePrecision} = 'country') = (${t.publicPoint} is null)`),
  ],
);

/** 投稿の天気。公開位置が点を持つ位置に 1 つ（7.1、7.3） */
export const postWeather = pgTable(
  'post_weather',
  {
    postId: uuid('post_id')
      .primaryKey()
      .references(() => postLocations.postId, { onDelete: 'cascade' }),
    status: text('status', { enum: WEATHER_STATUSES }).notNull(),
    // 観測の時刻。正時（UTC）
    observedAt: timestamptz('observed_at').notNull(),
    // 取得を求めた日時（作成、または地点か公開精度の最後の変更）。24 時間の打ち切りの起点（7.8）
    requestedAt: timestamptz('requested_at').notNull(),
    nextAttemptAt: timestamptz('next_attempt_at').notNull(),
    attempts: integer('attempts').notNull().default(0),
    condition: text('condition', { enum: WEATHER_CONDITIONS }),
    temperatureC: real('temperature_c'),
    humidityPercent: smallint('humidity_percent'),
    windSpeedMs: real('wind_speed_ms'),
  },
  (t) => [
    check('post_weather_status_check', sql`${t.status} in (${sqlList(WEATHER_STATUSES)})`),
    check('post_weather_condition_check', sql`(${t.status} = 'available') = (${t.condition} is not null)`),
    // 取得を待つ天気（天気の処理が期限の来た行を選ぶ）
    index('post_weather_due').on(t.nextAttemptAt).where(sql`${t.status} = 'pending'`),
  ],
);

/** 天気の使い回し。0.05° の格子（× 100 の整数）と観測の時刻で引く（7.10） */
export const weatherObservations = pgTable(
  'weather_observations',
  {
    gridLatE2: integer('grid_lat_e2').notNull(),
    gridLonE2: integer('grid_lon_e2').notNull(),
    observedAt: timestamptz('observed_at').notNull(),
    condition: text('condition', { enum: WEATHER_CONDITIONS }).notNull(),
    temperatureC: real('temperature_c').notNull(),
    humidityPercent: smallint('humidity_percent').notNull(),
    windSpeedMs: real('wind_speed_ms').notNull(),
    fetchedAt: timestamptz('fetched_at').notNull(),
  },
  (t) => [primaryKey({ name: 'weather_observations_pk', columns: [t.gridLatE2, t.gridLonE2, t.observedAt] })],
);
