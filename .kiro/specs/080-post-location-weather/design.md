# Design Document: 080-post-location-weather

## Overview

**Purpose**: 会員が投稿に位置を付け、ほかの人に見せる細かさ（公開精度）を選べるようにする。ほかの人には、精度に合わせて丸めた位置（公開位置）と、そこから作った地名、地図、その地点の日月の出没、投稿したときの天気、星図への導線だけを見せる。

**Users**: 投稿者は、作成と編集の画面で地点を置き、公開精度を選ぶ。利用者（未ログインを含む）は、投稿の詳細の「場所と空のようす」と、一覧のカードの地名を見る。運用者は、行政区域と国境のデータを取り込み、天気と地図の提供元を設定で替える。

**Impact**: posts-comments（070）の投稿の保存、詳細と一覧の応答、定期的な消去、フォームと詳細の画面に、080 の差し込み口を足す。新しく、区域の表と投稿の位置と天気の表、外部の天気の取得、ブラウザだけの地図、データの取り込みの手順を作る。

### Goals
- 地点を本人以外に渡さず、公開位置から作った値だけを返す（4.1–4.4）
- 地点の判定（国内の市区町村、国外の国）を外部のサービスなしで行う（3.12）
- 天気の取得の失敗が、投稿の保存とほかの操作を妨げない（7.6、11.5）
- 070 の表示の判定、回数の制限、削除の扱いをそのまま使う

### Non-Goals
- 地名や住所での検索、緯度経度の直接の入力
- コメントへの位置、位置による投稿の検索、地図の上の投稿の一覧
- トップと日の詳細の日月の出没の基準の変更（東京のまま）
- 天気の予報と、投稿したとき以外の時刻の天気
- API を 2 台以上で動かすこと（定期的な処理は 070 と同じく 1 台の前提）

## Boundary Commitments

### This Spec Owns
- **データ**：区域の表（`geo_municipalities`、`geo_prefectures`、`geo_countries`、`geo_datasets`）、投稿の位置（`post_locations`）、投稿の天気（`post_weather`）、天気の使い回し（`weather_observations`）
- **地点の判定と丸め**：点を含む市区町村と国、22 km 以内の最も近い区域、代表点、約 1 km のずらし（会員ごとの鍵と格子で決める）、国外の精度の読み替え、時刻帯
- **本人だけへの返し方**：地点は詳細の応答の `own` にだけ入れる
- **天気**：取得、使い回し、やり直し、状態（取得中、取得済み、取得できない）
- **画面の部品**：位置の入力（`LocationField`）、地図（`LeafletMap`）、「場所と空のようす」（`PlaceAndSky`）、カードの地名（`PlaceLine`）
- **取り込みの手順**：取得、GDAL での読み込み、最終の表の作り直し、テスト用の fixture、手順書
- **文面**：出典表示の「地図」「天気」の節、プライバシーポリシーの「位置情報の扱い」「第三者への提供」と、保存の期間の文面の位置と天気の部分、080 の辞書のキー

### Out of Boundary
- 投稿の作成、編集、削除、公開範囲、表示の判定、回数の制限、退会（070）。080 はこれらを作り直さず、070 の結果に従う
- 日月の出没の計算（030 の `/api/astronomy/rise-set` を呼ぶだけ）
- 星図の画面（050。URL の形に合わせて開くだけ）
- 設定の画面の既定の位置の精度（060。値を読むだけ）
- 一時非表示にする操作（090）

### Allowed Dependencies
- **API**：`posts/visibility.ts`（削除済みでない投稿の条件）、`posts/post-store.ts` の差し込み口の型（`PostWriteHook`）、`posts/maintenance.ts` の差し込み口の型（`MaintenanceStep`）、`http/` の部品、`@menehune/db`、`@menehune/shared`、geo-tz
- **Web**：`features/auth-users` の `PrecisionPicker`（index から）、`features/astronomy-events` の `RiseSetTimes`・`loadRiseSet`・`AccuracyNote`（index から）、`features/star-chart` の `starChartHref`（index から）、`platform/`、`components/`、leaflet
- **起動の組み立て**：`apps/api/src/locations/runtime.ts` が `posts/maintenance.ts` の `startMaintenance`（関数）を読み、`locationPurgeStep` を渡して定期的な処理を始める（080 → 070 の向き。逆向きはない）
- **Web の追加**：`features/astronomy-events` の `LoadError`（index から。出没を読めないときの表示）と型 `LoadResult`（テストで使う）
- **向き**：`apps/api/src/posts/`（070）は `apps/api/src/locations/`（080）を読まない。`features/post-location-weather` は `features/posts-comments` を読まない（070 の画面が 080 の index を読む）
- **データの取り込み**：`packages/db/scripts/` と Compose のプロファイル `geo` だけがネットワークに出る。テストは出ない

### Revalidation Triggers
- `PostDetail`、`PostSummary`、`MyPostSummary` の応答の形（`location`、`place`）を変えたとき → 070 の画面と、090、100 の確認
- `PostWriteHook`、`MaintenanceStep` の形を変えたとき → 070 の store と定期的な処理
- `LOCATION_PRECISIONS` を変えたとき → 060 の設定の画面
- 星図の URL の形（050 の要件 4）が変わったとき → `starChartHref`
- 区域のデータの版を上げたとき → fixture と、出典表示の版の表示

## Architecture

### Existing Architecture Analysis
- 070 の投稿は `post-store.ts` がトランザクションで保存し、窓口（`routes/posts-comments.ts`）が応答を返す。表示の判定は `visibility.ts` に集まっている
- 退会は `WithdrawalStep`、定期的な処理は `startMaintenance`（1 時間ごと、1 つのトランザクション）。080 は同じ「差し込み口」の形を足す
- Web は API の型（`AppType`）から型付きのクライアントで呼ぶ。ブラウザだけのライブラリは `next/dynamic(..., { ssr: false })` で読む（050 の前例）
- 外部への HTTP の呼び出しは、まだない（080 が初めて）

### Architecture Pattern & Boundary Map

```mermaid
graph TB
    subgraph Web
        PostForm --> LocationField
        LocationField --> LeafletMap
        LocationField --> PrecisionPicker
        PostDetailPage --> PlaceAndSky
        PlaceAndSky --> LeafletMap
        PlaceAndSky --> RiseSetTimes
        PlaceAndSky --> StarChartHref
        PostCard --> PlaceLine
    end
    subgraph Api
        PostsCommentsRoute --> PostStore
        PostsCommentsRoute --> PostLocationService
        PostsCommentsRoute --> WeatherJob
        LocationRoute --> PostLocationService
        LocationRoute --> GeoLookup
        PostLocationService --> GeoLookup
        PostLocationService --> TimeZoneLookup
        WeatherJob --> WeatherProvider
        MaintenanceJob --> LocationPurgeStep
    end
    subgraph Data
        GeoTables
        PostLocationTables
    end
    subgraph External
        OpenMeteo
        GsiTiles
    end
    GeoLookup --> GeoTables
    PostLocationService --> PostLocationTables
    WeatherProvider --> OpenMeteo
    LeafletMap --> GsiTiles
    PlaceAndSky --> AstronomyApi
```

- **Selected pattern**: 差し込み口（research.md の案 C）。データと処理は 080 が持ち、070 の保存、応答、消去に小さな口を足す
- **Boundary**: 070 の `posts/` は 080 を知らない。組み合わせるのは窓口（`routes/`）と `server.ts`
- **Steering compliance**: 逆ジオコーディングはオフライン、Leaflet と地理院タイル、Open-Meteo をサーバでキャッシュ、天文の計算は API、日付と時刻は日本時間（国外の出没だけ現地の時刻とずれ）

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|---|---|---|---|
| Web | leaflet 1.9.4、@types/leaflet | 地図の表示と地点の入力 | 新しい依存。react-leaflet は使わない（Hippocratic-2.1）。ブラウザだけで読む（部品の中の動的な import） |
| API | geo-tz 8.1.11 | 国外の公開位置の時刻帯 | 新しい依存。データは timezone-boundary-builder（ODbL、出典を表示） |
| API | Node の `fetch`（`AbortSignal.timeout`） | 天気の取得 | 外部の呼び出しの初めての前例 |
| Data | PostgreSQL 18 + PostGIS 3.7 | 区域、点を含むか、最も近い区域、代表点、簡略化 | 空間の列は Drizzle の `customType` |
| Data | 国土数値情報 N03-2026、Natural Earth 5.1.2（1:10m、日本の視点） | 国内の市区町村と都道府県、国 | 取り込み。commit しない |
| Infra | GDAL のイメージ（`ghcr.io/osgeo/gdal:ubuntu-small-3.13.4`） | ogr2ogr で区域を取り込む | Compose のプロファイル `geo` だけ |
| External | Open-Meteo Forecast API、Historical Forecast API | 投稿したときの天気 | 非商用は API キーなし |
| External | 地理院タイル（標準地図） | 地図の画像 | 国内 z18、国外 z8 まで |

## File Structure Plan

### Directory Structure
```
packages/shared/src/
└── locations.ts                       # 位置と天気の型と定数、精度の読み替え、都道府県の英語の名前（LocationRules。地名の書式は Web の place-format.ts）

packages/db/
├── src/schema/
│   ├── geometry.ts                    # PostGIS の点と多角形の customType（SRID 4326）
│   └── post-location-weather.ts       # 区域、投稿の位置、天気、天気の使い回しの表（LocationSchema）
├── migrations/0003_post_location_weather.sql  # 生成した SQL に GiST 索引と検査を確かめて足す
├── geo/
│   ├── datasets.ts                    # 取り込むデータの版、URL、SHA-256（GeoDatasets）
│   ├── build.sql                      # geo_staging から最終の表を作る SQL（GeoBuild が流す）
│   └── fixtures/                      # テストと開発用の小さな区域（GeoJSON）
│       ├── municipalities.geojson
│       └── countries.geojson
└── scripts/
    ├── geo-fetch.ts                   # データを取得し SHA-256 を確かめて .geo-cache/ に置く（GeoFetch）
    ├── geo-build.ts                   # build.sql を 1 つのトランザクションで流し、版を記録する（GeoBuild）
    └── geo-fixture.ts                 # fixture を区域の表に入れる（--if-empty）（GeoFixture）

docker/geo-import.sh                   # GDAL のコンテナで ogr2ogr を使い geo_staging に入れる

apps/api/src/locations/
├── geo-lookup.ts                      # 区域の SQL：点の判定、最も近い区域、区域の形（GeoLookup）
├── resolution.ts                      # 区域の判定の結果の型 Resolution（geo-lookup.ts が書き出す）
├── public-location.ts                 # 公開位置を作る純粋な計算：格子と鍵によるずらし、精度の読み替え、天気の格子（PublicLocationRules）
├── time-zone.ts                       # 国外の時刻帯（geo-tz を包む）（TimeZoneLookup）
├── post-location-service.ts           # 位置の確かめ、保存、削除、読み出し（PostLocationService）
├── weather-codes.ts                   # WMO の符号 → 8 区分
├── weather-provider.ts                # 天気の提供元：Open-Meteo と固定の値（WeatherProvider）
├── weather-job.ts                     # 取得とやり直しのタイマー（WeatherJob）
├── purge.ts                           # 本文の消去と同じときに位置と天気を消す（LocationPurgeStep）
└── runtime.ts                         # 起動のときの組み立て：startLocationRuntime、createWeatherProviderFromEnv、checkGeoDatasets

apps/api/src/routes/
├── post-location-weather.ts           # 地点の確かめ、区域の形の窓口（LocationRoute）
└── post-location-weather-schemas.ts   # 位置の入力の zod のスキーマ（posts-comments の窓口も使う）

apps/web/src/features/post-location-weather/
├── index.ts                           # 070 の画面に見せる部品と型
├── LocationField.tsx                  # フォームの位置の欄（チェックボックス、地図、現在地、精度、地名の確かめ）
├── PrecisionField.tsx                 # 公開精度の折りたたみ（PrecisionPicker を包む）
├── LeafletMap.tsx                     # Leaflet を包む部品（表示と入力の 2 つの使い方）
├── leaflet-setup.ts                   # Leaflet の読み込み、タイル、目印の画像（ブラウザだけ）
├── map-view.ts                        # React に依存しない Leaflet の組み立て
├── map-subject.ts                     # 公開位置から地図に描くもの（mapSubjectOf。サーバからも呼べる）
├── area-shape.ts                      # 区域の形の取得（fetchAreaShape）と GeoJsonMultiPolygon の型
├── location-form-value.ts             # 位置の欄の値（initialLocationValue、toLocationInput）
├── PlaceAndSky.tsx                    # 「場所と空のようす」（サーバ）
├── WeatherView.tsx                    # 天気の表示
├── PlaceLine.tsx                      # カードの地名の 1 行
├── place-format.ts                    # 地名と説明の文の組み立て
├── star-chart-time.ts                 # 星図を開く日時（日の入りの 1 時間後、または 21 時）
├── map-config.ts                      # Web の環境変数から地図の設定を作る（サーバ）
├── client-api.ts                      # 地点の確かめの呼び出し（ブラウザ）
└── *.module.css                       # 部品ごとの見た目（トークンだけ）

e2e/
├── post-location-weather.spec.ts      # 位置の付与、精度、本人と他人、地図、天気、星図
└── helpers/offline-map.ts             # 外部への要求を止め、別の origin の画像は 1 px の PNG で返す（blockExternalRequests）
```

### Modified Files
- `apps/api/src/posts/post-store.ts` — `create`／`update` に `PostWriteHook` を足す。`update` をトランザクションにする
- `apps/api/src/posts/maintenance.ts` — `startMaintenance` の `steps`（`MaintenanceStep`）を足し、同じトランザクションで呼ぶ
- `apps/api/src/posts/visibility.ts` — `undeletedPostsCondition()` を足す（天気のやり直しで使う）
- `apps/api/src/routes/posts-comments.ts` — 作成と編集で `location` を確かめて差し込み口に渡す。詳細と一覧の応答に `location`、`place` を足す
- `apps/api/src/routes/posts-comments-schemas.ts` — `postInputSchema` に `location` を足す
- `apps/api/src/app.ts`、`server.ts`、`test-support.ts` — `PostLocationService`、`WeatherJob`、`LocationRoute` をつなぐ。定期的な処理に `LocationPurgeStep` を渡す。終わるときに天気のタイマーも止める
- `apps/api/src/env.ts`、`.env.example` — `WEATHER_PROVIDER`、`WEATHER_API_URL`、`WEATHER_HISTORY_API_URL`、`WEATHER_API_KEY`、`LOCATION_FUZZ_SECRET`（32 文字以上。約 1 km のずらしの鍵）
- `apps/web/src/env.ts`、`.env.example` — `MAP_TILE_URL`、`MAP_TILE_ATTRIBUTION`、`MAP_TILE_ATTRIBUTION_URL`、`MAP_MAX_ZOOM`、`MAP_MAX_ZOOM_ABROAD`
- `apps/web/src/features/posts-comments/PostForm.tsx`、`client-api.ts` — 位置の欄と、誤りの欄 `location`
- `apps/web/src/features/posts-comments/PostDetailView.tsx` — 2 つの列の下の差し込みの領域 `afterColumns`
- `apps/web/src/features/posts-comments/PostCard.tsx`、`MyPostList.tsx` — `PlaceLine`
- `apps/web/src/app/posts/new/page.tsx`、`posts/[id]/edit/page.tsx`、`posts/[id]/page.tsx` — 既定の精度、保存した位置、地図の設定、`PlaceAndSky`
- `apps/web/src/features/auth-users/PrecisionPicker.tsx`、`index.ts` — 誤りの結び付け（`describedBy`、`invalid`）と、index からの書き出し
- `apps/web/src/features/astronomy-events/index.ts` — `RiseSetTimes`、`loadRiseSet`、`AccuracyNote` を書き出す
- `apps/web/src/features/star-chart/index.ts`（新規）、`conditions.ts` — `starChartHref` を書き出す
- `apps/web/src/content/attribution.ts`、`privacy.ts` — 「地図」「天気」の項目、「位置情報の扱い」「第三者への提供」の本文
- `packages/i18n/messages/{ja,en}.json`、`packages/i18n/scripts/import-mock-messages.test.ts` — 080 のキー（`LATER_SPEC_KEYS`）と、文面を変えるモックのキー（`LATER_SPEC_CHANGED_KEYS`）
- `packages/db/package.json`、`compose.yaml`、`.gitignore` — `db:geo:*` のスクリプト、`geo-import` のサービス、`migrate` での fixture、`.geo-cache/`
- `eslint.config.mjs` — `apps/web` から `geo-tz` を、`apps/api` から `leaflet` を読まない
- `e2e/helpers/posts.ts`、`e2e/overflow.spec.ts` — 位置つきの投稿、はみ出しの検査のページ
- `docs/development.md` — 区域のデータの取り込みと更新、天気と地図の提供元の切り替え、`LOCATION_FUZZ_SECRET` を替えると「約 1 km」の円が動くこと
- 実装で足した変更（計画になかったもの）：
  - `apps/api/src/http/logger.ts`、`apps/api/src/http/log-sanitize.ts`（新規） — DB の問い合わせの誤り（引数と pg の detail に座標が入りうる）を、どの呼び手のログでも名前・問い合わせの文・原因の code と message だけにする（4.3）。天気の処理も同じ関数を使う
  - `apps/web/src/components/legal/AttributionView.tsx` — 出典の章の版の行（`versionNote`）
  - `e2e/layout.spec.ts` — プライバシーポリシーの準備中の章を「お問い合わせ」だけにした期待
  - `packages/db/src/index.ts`、`packages/db/src/test-support.ts`、`packages/db/tsconfig.json` — 080 の表の書き出し、`loadGeoFixture` と `GEO_FIXTURE_POINTS` の書き出し、`scripts` と `geo` を型検査に含める
  - `packages/shared/src/index.ts` — `locations.ts` の書き出し
  - `apps/web/src/features/astronomy-events/sections.test.tsx` — 入口の書き出しの期待に `RiseSetTimes`、`loadRiseSet`、`AccuracyNote` を足す
  - 既存のテスト：`components/legal/Legal.test.tsx`（出典の地図と天気の節、版の行、ポリシーの位置情報と第三者への提供の章）、`components/shell/Pages.test.tsx` と `features/posts-comments` の部品のテスト（fixture に `location`、`place` を足す）
- steering `tech.md`、`structure.md` — 完了のときに更新

## System Flows

### 位置つきの投稿の保存（1.10、1.12–1.14、3.1–3.12、7.1、7.2）

```mermaid
sequenceDiagram
    participant Form as PostForm
    participant Route as PostsCommentsRoute
    participant Loc as PostLocationService
    participant Store as PostStore
    participant DB
    participant Job as WeatherJob
    Form->>Route: POST or PUT posts with location
    Route->>Loc: prepare location
    Loc->>DB: resolve point in areas
    Loc-->>Route: prepared or field error
    Route->>Store: create or update with hook
    Store->>DB: begin transaction
    Store->>DB: write post row
    Store->>Loc: hook saves location and pending weather
    Store->>DB: commit
    Route-->>Form: 201 or 200
    Route->>Job: kick without waiting
    Job->>DB: take due pending rows
```

- 位置の誤り（範囲の外、陸から遠い、精度）は、070 の検査より先に 400 で返す。070 の誤り（対象日、本文）はクライアントの検査で先に出るので、両方が同時に出ることは少ない
- 差し込み口が投げれば、投稿の行も保存されない（同じトランザクション）
- `kick` は応答を待たせない。失敗はログだけ

### 天気の状態（7.1–7.8、10.3）

```mermaid
stateDiagram-v2
    [*] --> Pending: location saved not country
    Pending --> Available: fetched or cached
    Pending --> Pending: failed and window open
    Pending --> Unavailable: 24 hours passed
    Pending --> [*]: point or precision changed
    Available --> [*]: point or precision changed
    Unavailable --> [*]: point or precision changed
```

- 地点か精度が変われば、行を消して作り直す（新しい `requested_at`）。「国」に変われば作らない
- やり直しの間隔は 2、5、10、30、60 分、その後 60 分ごと。`requested_at + 24 時間` を過ぎた最初の回で `unavailable`
- 削除済みの投稿の行は選ばない（`undeletedPostsCondition`）

### 詳細の表示（4.1、4.5、4.6、5.1–5.8、6.1–6.6、8.1–8.4）
1. ページが 070 の `loadPostDetail` を呼ぶ。応答の `status: 'visible'` に、窓口が `location`（公開位置、天気、本人なら `own`）を足している
2. `location` があれば、ページは `PlaceAndSky` を `PostDetailView` の `afterColumns` に渡す
3. `PlaceAndSky`（サーバ）は、公開位置が点を持てば（「国」以外）`loadRiseSet` で対象日の出没を読み、星図の日時を決める
4. `LeafletMap`（ブラウザ）は、区域の精度なら `/api/geo/areas/:kind/:code`、国なら `/api/geo/countries/:code` で形を読んで塗る

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|---|---|---|---|---|
| 1.1–1.3 | チェックボックスと位置の欄 | LocationField | `LocationFieldProps` | — |
| 1.4, 1.5, 1.8 | 現在地 | LocationField | `navigator.geolocation` | — |
| 1.6, 1.7 | 地図のクリック、中心のボタン | LeafletMap（picker）、LocationField | `LeafletMapProps` | — |
| 1.9 | 地点なしで保存しない | LocationField、PostForm | `location.error.point-required` | — |
| 1.10 | オフで保存すると外す | PostsCommentsRoute、PostLocationService | `location: null`、`removeIn` | 保存 |
| 1.11 | 編集で保存した値を示す | edit page、LocationField | `PostLocationView.own` | — |
| 1.12 | いつでも変え、外せる | PostsCommentsRoute | `PUT /api/posts/:id` | 保存 |
| 1.13 | 範囲の外を拒む | LocationInputSchema、LocationRules | `isValidLatLon` | 保存 |
| 1.14 | 陸から遠い地点を拒む | GeoLookup、PostLocationService | `resolve` → `far` | 保存 |
| 2.1 | 5 段階と説明 | PrecisionField、PrecisionPicker | `location.precision.*` | — |
| 2.2 | 既定の精度 | new page、LocationField | `defaultPrecision` | — |
| 2.3, 2.4 | 折りたたみ、誤りで開く | PrecisionField | `error` | — |
| 2.5 | 国外では国として公開 | LocationField、LocationRoute | `preview.abroad` | — |
| 2.6 | 精度だけ変える | PostLocationService、PublicLocationRules | `fuzzedCenter`（会員と地点だけで決まる） | 保存 |
| 3.1–3.8 | 公開位置と地名 | PublicLocationRules、PostLocationService、GeoLookup | `toPublicLocation`、`fuzzedCenter`、`effectivePrecision` | 保存 |
| 3.9, 3.10 | 22 km 以内の最も近い区域 | GeoLookup | `resolve` | 保存 |
| 3.11 | 地名の写し | LocationSchema（`post_locations`） | 名前の列 | — |
| 3.12 | 外部のサービスを使わない | GeoLookup、GeoBuild | 区域の表 | — |
| 4.1 | 地点は本人だけ | PostsCommentsRoute、PostLocationService | `own`（`isAuthor` のときだけ） | 詳細 |
| 4.2 | 公開位置の値だけ | PostLocationService | `PublicLocation`、`PlaceName` | 詳細 |
| 4.3 | ログに出さない | PostLocationService、LocationRoute | ログの欄の規則 | — |
| 4.4 | 提供元には公開位置の格子 | WeatherJob、PublicLocationRules | `weatherGridOf` | 天気 |
| 4.5, 4.6 | 本人には地点と公開位置 | PlaceAndSky、LeafletMap | `mode: 'owner'` | 詳細 |
| 5.1–5.3 | 節と中身 | PlaceAndSky、PostDetailView | `afterColumns` | 詳細 |
| 5.4 | 精度ごとの地図 | LeafletMap | `MapSubject`、`maxZoomAbroad` | 詳細 |
| 5.5 | 地図の説明文 | LeafletMap、place-format | `map.describe.*` | — |
| 5.6 | 地図が出せないとき | LeafletMap、PlaceAndSky | 文字の代替 | — |
| 5.7 | 地図の出典 | LeafletMap、MapConfig | `attribution` | — |
| 5.8 | 本文を出さない投稿 | PostsCommentsRoute | `status !== 'visible'` で付けない | 詳細 |
| 6.1–6.6 | 地点の日月の出没 | PlaceAndSky、RiseSetTimes、loadRiseSet | `timeZone` | 詳細 |
| 7.1, 7.2 | 取得、取り直し | PostLocationService、WeatherJob | `post_weather` | 天気 |
| 7.3 | 国では取らない | PostLocationService | — | 天気 |
| 7.4, 7.5 | 表示と単位 | WeatherView | `WeatherView` | — |
| 7.6 | 失敗しても保存 | WeatherJob | 保存のあとに取得 | 保存 |
| 7.7, 7.8 | やり直し、取得できない | WeatherJob、WeatherView | 状態 | 天気 |
| 7.9 | 提供元の名前 | WeatherView | `weather.credit` | — |
| 7.10 | 繰り返し求めない | WeatherJob | `weather_observations` | 天気 |
| 8.1–8.4 | 星図への導線 | PlaceAndSky、star-chart-time、starChartHref | `StarChartQuery` | 詳細 |
| 9.1–9.3 | カードの地名 | PostsCommentsRoute、PlaceLine、PostCard、MyPostList | `place` | — |
| 10.1 | 削除済みは出さない | PostsCommentsRoute | 詳細と一覧で付けない | — |
| 10.2 | 本文と同じときに消す | LocationPurgeStep、MaintenanceJob | `MaintenanceStep` | — |
| 10.3 | 削除済みはやり直さない | WeatherJob | `undeletedPostsCondition` | 天気 |
| 11.1 | 取り込みの手順 | GeoFetch、geo-import.sh、GeoBuild、docs | `db:geo:*` | — |
| 11.2 | 版の表示 | GeoDatasets、attribution | `GEO_DATASET_VERSIONS` | — |
| 11.3 | 天気の提供元の設定 | ApiEnv、WeatherProvider | `WEATHER_*` | — |
| 11.4 | 地図の提供元の設定 | WebEnv、MapConfig | `MAP_*` | — |
| 11.5 | 上限で応答しない | WeatherProvider、WeatherJob | 失敗としてやり直す | 天気 |
| 12.1, 12.2 | 出典 | attribution.ts | 項目 | — |
| 12.3–12.5 | プライバシーポリシー | privacy.ts、辞書 | 本文のキー | — |
| 13.1 | 日英 | 辞書 | 080 のキー | — |
| 13.2 | 英語の地名 | LocationRules、place-format | `PREFECTURE_NAMES_EN` | — |
| 13.3 | 入力の誤りの表示 | LocationField、PrecisionField、PostForm | `aria-describedby` | — |
| 13.4 | 地点の変化を読み上げ | LocationField | `role="status"` | — |
| 13.5 | はみ出し | 部品の CSS、overflow.spec | — | — |

## Components and Interfaces

| Component | Layer | Intent | Req | Key Dependencies | Contracts |
|---|---|---|---|---|---|
| LocationRules | shared | 型、定数、精度の読み替え、英語の都道府県名 | 1.13, 2.5, 3.7, 3.8, 13.2 | — | Service |
| LocationSchema | db | 表と空間の列 | 3.11, 7.10, 10.2 | PostGIS (P0) | State |
| GeoDatasets / GeoFetch / GeoBuild / GeoFixture | db | データの取り込みと版 | 3.12, 11.1, 11.2 | GDAL (P1) | Batch |
| GeoLookup | api | 区域の判定と形 | 1.14, 3.5–3.10, 3.12 | LocationSchema (P0) | Service |
| PublicLocationRules | api | ずらし（鍵と格子）、公開位置、天気の格子 | 3.2–3.4, 4.2, 4.4 | — | Service |
| TimeZoneLookup | api | 国外の時刻帯 | 6.3 | geo-tz (P1) | Service |
| PostLocationService | api | 確かめ、保存、読み出し | 1.10–1.14, 2.6, 3.*, 4.1–4.3, 7.1–7.3, 9.*, 10.1 | GeoLookup (P0), WeatherJob (P1) | Service |
| WeatherProvider | api | 外部の天気の取得 | 7.1, 11.3, 11.5 | Open-Meteo (P1) | Service |
| WeatherJob | api | 取得とやり直し | 7.1, 7.2, 7.6–7.8, 7.10, 10.3 | WeatherProvider (P1) | Batch |
| LocationPurgeStep | api | 位置と天気の消去 | 10.2 | MaintenanceJob (P0) | Batch |
| LocationRoute | api | 地点の確かめ、区域の形 | 2.5, 5.4, 13.4 | GeoLookup (P0) | API |
| PostsCommentsRoute（変更） | api | 位置の入力と応答の組み立て | 1.10, 1.12, 4.1, 4.2, 5.8, 9.1, 10.1 | PostLocationService (P0) | API |
| PostStore（変更）、MaintenanceJob（変更） | api | 差し込み口 | 1.10, 10.2 | — | Service, Batch |
| LocationField / PrecisionField | web | 位置の入力 | 1.1–1.11, 2.1–2.5, 13.3, 13.4 | LeafletMap (P0) | State |
| LeafletMap | web | 地図 | 1.6, 1.7, 4.5, 4.6, 5.4–5.7 | leaflet (P0) | State |
| PlaceAndSky | web | 「場所と空のようす」 | 4.5, 5.1–5.3, 5.6, 6.*, 7.4, 8.* | loadRiseSet (P1) | — |
| WeatherView / PlaceLine | web | 天気、カードの地名 | 7.4, 7.5, 7.7–7.9, 9.* | — | — |
| MapConfig | web | 地図の設定 | 5.4, 5.7, 11.4 | WebEnv (P0) | — |

### shared

#### LocationRules（`packages/shared/src/locations.ts`）

| Field | Detail |
|---|---|
| Intent | 位置と天気の型、定数、精度の読み替え、英語の都道府県名、地名の部品 |
| Requirements | 1.13, 2.5, 3.7, 3.8, 7.4, 13.2 |

```typescript
import type { LocationPrecision } from './member'; // 'exact' | 'fuzzed-1km' | 'municipality' | 'prefecture' | 'country'

export interface LatLon { readonly latitude: number; readonly longitude: number }

/** 位置の入力（作成と編集。緯度は -90〜90、経度は -180〜180、小数 6 桁まで） */
export interface LocationInput extends LatLon { readonly precision: LocationPrecision }

/** 地名の材料。どの欄があるかは実際の精度で決まる（3.8） */
export interface PlaceName {
  readonly country: { readonly code: string; readonly ja: string; readonly en: string };
  /** 国内で、実際の精度が「国」でないとき */
  readonly prefecture: { readonly code: string; readonly ja: string } | null;
  /** 国内で、実際の精度が「正確な地点」「約 1 km」「市区町村」のとき（日本語の表記のまま。13.2） */
  readonly municipality: string | null;
}

/** ほかの人に見せる位置（4.2）。effective は国外の読み替えを済ませた精度（3.7） */
export type PublicLocation =
  | { readonly effective: 'exact'; readonly point: LatLon; readonly place: PlaceName; readonly domestic: boolean; readonly timeZone: string }
  | { readonly effective: 'fuzzed-1km'; readonly center: LatLon; readonly radiusMeters: number; readonly place: PlaceName; readonly domestic: boolean; readonly timeZone: string }
  | { readonly effective: 'municipality' | 'prefecture'; readonly areaCode: string; readonly point: LatLon; readonly place: PlaceName; readonly domestic: true; readonly timeZone: 'Asia/Tokyo' }
  | { readonly effective: 'country'; readonly countryCode: string; readonly place: PlaceName; readonly domestic: boolean };

export const WEATHER_CONDITIONS = ['clear', 'partly-cloudy', 'cloudy', 'rain', 'drizzle', 'snow', 'fog', 'thunderstorm'] as const;
export type WeatherCondition = (typeof WEATHER_CONDITIONS)[number];

export type WeatherView =
  | { readonly status: 'pending' | 'unavailable' }
  | {
      readonly status: 'available';
      readonly condition: WeatherCondition;
      readonly temperatureC: number; // 小数 1 桁に丸めて返す
      readonly humidityPercent: number; // 整数
      readonly windSpeedMs: number; // 小数 1 桁
      readonly observedAt: string; // UTC の ISO 8601（正時）
    };

export const FUZZ_RADIUS_METERS = 1000;
export const LAND_TOLERANCE_METERS = 22_224; // 12 海里（1.14、3.9、3.10）
export const WEATHER_RETRY_WINDOW_HOURS = 24;
export const WEATHER_GRID_DEGREES = 0.05;

export function isValidLatLon(value: LatLon): boolean;
/** 国外で「市区町村」「都道府県」なら「国」（3.7） */
export function effectivePrecision(chosen: LocationPrecision, domestic: boolean): LocationPrecision;
/** 都道府県のコード（01〜47）→ 英語の名前（国土地理院の英語表記の規程に沿った「Hokkaido」型） */
export const PREFECTURE_NAMES_EN: Readonly<Record<string, string>>;
```
- 依存しない（`shared` の規則）。`member.ts` の `LOCATION_PRECISIONS` をそのまま使う

### db

#### LocationSchema（`packages/db/src/schema/post-location-weather.ts`、`geometry.ts`）

| Field | Detail |
|---|---|
| Intent | 区域の表、投稿の位置と天気の表、天気の使い回しの表 |
| Requirements | 3.5, 3.6, 3.11, 7.1, 7.10, 10.2 |

- 空間の列は `customType` で `geometry(Point,4326)` と `geometry(MultiPolygon,4326)` を表す（`geometry.ts`）。Drizzle の組み込みの `geometry()` は点だけなので使わない
- 読み書きの値の変換は SQL（`ST_X`、`ST_Y`、`ST_SetSRID(ST_MakePoint())`、`ST_AsGeoJSON`）で行い、TS の型は `LatLon` にする
- 表の定義は「Physical Data Model」

#### GeoDatasets / GeoFetch / GeoBuild / GeoFixture（取り込み）

| Field | Detail |
|---|---|
| Intent | 区域のデータを、版を固定して取得し、取り込み、最終の表を作り直す |
| Requirements | 3.12, 11.1, 11.2 |

##### Batch / Job Contract
- **Trigger**：運用者が手順書（`docs/development.md`「区域のデータ」）に従って手で実行する
  1. `docker compose run --rm -w /workspace api pnpm --filter @menehune/db db:geo:fetch` — `geo/datasets.ts` の URL から取得し、SHA-256 を確かめて `.geo-cache/` に置く。合わなければ止まる
  2. `docker compose --profile geo run --rm geo-import` — `docker/geo-import.sh` が ogr2ogr で `geo_staging.n03`、`geo_staging.countries` に入れる（既存の staging は作り直す）
  3. `docker compose run --rm -w /workspace api pnpm --filter @menehune/db db:geo:build` — `geo/build.sql` を 1 つのトランザクションで流す
- **build.sql の内容**：
  - 市区町村：所属未定地（コードの末尾が 000）を除き、政令市の区は `datasets.ts` の 20 市の表で市のコードと名前にまとめ、ほかは `N03_007` ごとに `ST_Union` する。名前は `N03_004`（郡は付けない）
  - 都道府県：所属未定地を含め、都道府県ごとに `ST_Union` する
  - 国：`ISO_A2_EH`（-99 なら `ADM0_A3`）をコード、`NAME_JA`、`NAME_EN` を名前にする。同じコードの地物が複数ある国（日本の視点の版の FR、AU、BR）はコードごとに `ST_Union` し、名前は `ADM0_A3 = ISO_A3_EH` の地物（本国）から取る
  - どれも `geom`（判定用）、`display_geom`（`ST_SimplifyPreserveTopology`、市区町村 0.0005°、都道府県 0.001°、国 0.01°）、`representative_point`（`ST_PointOnSurface`）を持つ
  - 最終の表を `TRUNCATE` してから入れ、`geo_datasets` に版と取り込んだ日時を書く（`geo_datasets` は基準日を定数から渡すため、`geo-build.ts` が同じトランザクションで書く）
- **GeoDatasets**：`GEO_DATASET_VERSIONS = { n03: { version: 'N03-2026', baseDate: '2026-01-01' }, naturalEarth: { version: '5.1.2', edition: 'admin-0-countries-jpn-10m' } }` を `@menehune/shared` にも置き（出典表示が読む）、`datasets.ts` は URL と SHA-256 を持つ。`db:geo:build` は staging の版が定数と違えば止まる
- **GeoFixture**：`pnpm db:geo:fixture [--if-empty]` が fixture の GeoJSON を区域の表に入れる。結合テストは一時の DB ごとに入れ、Compose の `migrate` は `GEO_FIXTURE=enabled` のとき `--if-empty` で入れる（開発と E2E）。fixture は実データの次の区域を簡略化したもの：東京都（千代田区、中央区、所属未定地を含む都の区域）、神奈川県（横浜市、相模原市）、長野県（南牧村）、北海道（色丹村）。国は日本、大韓民国、アメリカ合衆国（ハワイを含む）、フランス
- **Idempotency**：どの手順も何度流しても同じ結果。build は 1 つのトランザクションなので、途中で失敗すれば前の表が残る

### api

#### GeoLookup（`apps/api/src/locations/geo-lookup.ts`）

| Field | Detail |
|---|---|
| Intent | 点がどの区域にあるかを決め、区域の形を返す |
| Requirements | 1.14, 3.5–3.10, 3.12 |

```typescript
export type Resolution =
  | {
      readonly kind: 'domestic';
      readonly municipality: { readonly code: string; readonly name: string; readonly point: LatLon };
      readonly prefecture: { readonly code: string; readonly name: string; readonly point: LatLon };
      readonly country: { readonly code: 'JP'; readonly ja: string; readonly en: string };
    }
  | { readonly kind: 'abroad'; readonly country: { readonly code: string; readonly ja: string; readonly en: string } }
  | { readonly kind: 'far' };

export interface AreaShape {
  readonly code: string;
  readonly kind: 'municipality' | 'prefecture' | 'country';
  readonly geometry: GeoJsonMultiPolygon; // display_geom（小数 5 桁）
}

export interface GeoLookup {
  resolve(point: LatLon): Promise<Resolution>;
  areaShape(kind: 'municipality' | 'prefecture', code: string): Promise<AreaShape | null>;
  countryShape(code: string): Promise<AreaShape | null>;
}
export function createGeoLookup(db: Db): GeoLookup;
```
- 判定の順：(1) 点を含む市区町村（`ST_Covers`、GiST）→ 国内。(2) 22,224 m 以内の最も近い市区町村 → 国内（3.9）。(3) 点を含む国 → 国外。(4) 22,224 m 以内の最も近い国 → 国外（3.10）。(5) どれもなければ `far`（1.14）
- 国内のとき、国の名前は `geo_countries` の `JP` の行から取る
- 最も近い区域は、geometry の KNN（`ORDER BY geom <-> point LIMIT 5`）で候補を絞り、`ST_Distance(geography)` で 22,224 m 以内を確かめる
- 区域の表が空（データを取り込んでいない）なら投げる。窓口は 503 にする
- 受け入れる限界（3.2 の実装のレビュー）：KNN の `<->` は度の単位の平面の距離なので、緯度の高い所では東西の区域が候補の後ろに下がり、5 件から漏れることが理屈の上ではある。平面の KNN は経度 ±180 をまたがないので、日付変更線の近くの沖は誤って `far` になりうる。日本の市区町村（北緯 24〜45 度）ではほぼ起きない
- 日本の国の形の中にあり、どの市区町村からも 22,224 m より遠い点は、手順 (3) で国外の `JP` になる（精度は「国」、地名は日本）。N03 が国土を覆うので、実データではほぼ起きない

#### PublicLocationRules（`apps/api/src/locations/public-location.ts`）

| Field | Detail |
|---|---|
| Intent | 地点と精度と判定から、公開位置を作る純粋な計算 |
| Requirements | 3.2–3.8, 4.4 |

```typescript
/** 会員ごとのずらしの鍵。HMAC-SHA256(LOCATION_FUZZ_SECRET, memberId)。表には保存しない */
export type MemberFuzzKey = Uint8Array & { readonly __brand: 'MemberFuzzKey' };
export function memberFuzzKey(secret: string, memberId: string): MemberFuzzKey;

/** 「約 1 km」の円の中心。地点と会員の鍵だけで決まる（3.3、3.4）。結果は小数 5 桁に丸める */
export function fuzzedCenter(exact: LatLon, key: MemberFuzzKey): LatLon;
/** 公開位置（時刻帯は呼び出し側が決めて渡す） */
export function toPublicLocation(input: {
  exact: LatLon; chosen: LocationPrecision; resolution: Exclude<Resolution, { kind: 'far' }>; key: MemberFuzzKey; timeZone: string;
}): PublicLocation;
/** 公開位置の点（「国」は null）。日月の出没、天気、星図に使う（6.1、8.2） */
export function publicPointOf(location: PublicLocation): LatLon | null;
/** 天気の提供元に送る格子の点（0.05° に丸める）（4.4） */
export function weatherGridOf(point: LatLon): LatLon;
```
- **ずらしの決め方**（`fuzzedCenter`）。保存のたびに乱数を引くと、同じ場所からの投稿や保存し直しで円が毎回変わり、中心の平均から地点を推定される。そこで、同じ会員の近い地点は同じ円になるようにする：
  1. **格子**：南北の幅を `CELL = 1000 / 111320`°（約 1 km）とする。会員の鍵から `[0, 1)` の 2 つの値 `a`、`b` を作り（HMAC の出力の先頭 2 × 4 バイト）、行の番号を `i = floor((lat − a·CELL) / CELL)`、行の中央の緯度を `φc = (a + i + 0.5)·CELL` とする。東西の幅は `CELL / max(cos φc, cos 85°)`、列の番号 `j` も同じく `b` で原点をずらして決める。セルはおよそ 1 km 四方になる
  2. **セルの中の揺らし**：`HMAC(key, "i:j")` から方位 θ（一様）と距離 `250 m × √u` を作り、セルの中心からその分だけ進んだ点を円の中心にする
  3. 経度は `[-180, 180)` に戻す
- 中心は地点から計算しない（3.3）。当初は「中心が地点から 100 m 未満なら地点から中心の向きに 100 m へ押し出す」手順を置いたが、押し出した中心と、同じセルのほかの投稿で見える元の中心を並べると、地点を 1 m 未満の誤差で復元できるため外した（3.1 の実装のレビュー、2026-12-24）。中心が偶然地点の近くに来ることはあるが、中心は地点によらないので、見る人には地点の手がかりにならない
- 不変条件：中心と地点の距離は 1000 m 未満（セルの対角線の半分は約 707 m で、揺らしの 250 m と丸めを足しても 1000 m 未満）。中心は（会員、地点のセル）だけで決まり、地点にはセルの番号を通してしか依存しない。地点が同じなら何度計算しても同じ（3.4）
- 受け入れる限界（細いセル）：経度 ±180 の列と、緯度 85 度より極に近い行のセルは細くなり、範囲が約 1 km より狭まることがある（人の住む所ではほぼ起きない）
- 受け入れる限界：同じ会員の投稿がセルの境をまたぐと、隣り合う 2 つの円が見え、境の近くにいることがわかる。それでも、範囲は約 1 km より細かくならない
- `LOCATION_FUZZ_SECRET` は替えない前提（替えると、精度だけを変えて保存したときに円が動く。3.4）。漏れたときは替え、手順書に「約 1 km の投稿の円が、次に保存したときに変わる」と書く

#### TimeZoneLookup（`apps/api/src/locations/time-zone.ts`）

| Field | Detail |
|---|---|
| Intent | 公開位置の時刻帯（国内は Asia/Tokyo、国外は geo-tz） |
| Requirements | 6.3 |

```typescript
export interface TimeZoneLookup { timeZoneAt(point: LatLon, domestic: boolean): string }
```
- 国内は判定せず `Asia/Tokyo`。国外は geo-tz の最初の結果。海の上は `Etc/GMT±N` が返る（そのまま使う）
- geo-tz は最初の呼び出しでデータを読む。API の起動を遅らせない

#### PostLocationService（`apps/api/src/locations/post-location-service.ts`）

| Field | Detail |
|---|---|
| Intent | 位置の入力の確かめ、保存（差し込み口）、削除、詳細と一覧のための読み出し |
| Requirements | 1.10–1.14, 2.6, 3.1–3.11, 4.1–4.3, 7.1–7.3, 9.1–9.3, 10.1 |

```typescript
export type PrepareResult =
  | { readonly ok: true; readonly prepared: PreparedLocation | null } // null は位置を外す（1.10）
  | { readonly ok: false; readonly reason: 'out-of-range' | 'far-from-land' };

/** 保存の前の判定の結果（判定と時刻帯を済ませた値） */
export interface PreparedLocation {
  readonly exact: LatLon;
  readonly chosen: LocationPrecision;
  readonly resolution: Exclude<Resolution, { kind: 'far' }>;
}

export interface PreviewResult {
  readonly place: PlaceName;
  readonly effective: LocationPrecision;
  readonly abroad: boolean;
}

export interface PostLocationView {
  readonly public: PublicLocation;
  readonly weather: WeatherView | null; // 「国」は null（7.3）
  readonly own?: LatLon & { readonly precision: LocationPrecision }; // 本人だけ。本人でなければキーそのものを置かない（4.1）
}

export interface PostLocationService {
  prepare(input: LocationInput | null): Promise<PrepareResult>;
  preview(input: LocationInput): Promise<{ ok: true; value: PreviewResult } | { ok: false; reason: 'out-of-range' | 'far-from-land' }>;
  /** PostWriteHook を作る。memberId はずらしの鍵に使う（投稿者本人）。作成は createdAt、編集は投稿の行の createdAt を天気の時刻に使う */
  hookFor(memberId: string, prepared: PreparedLocation | null, mode: 'create' | 'update'): PostWriteHook;
  /** 詳細（070 の判定で visible のときだけ呼ぶ）。位置がなければ null */
  forPost(postId: string, isAuthor: boolean): Promise<PostLocationView | null>;
  /** 一覧の地名（削除済みでない投稿の id だけを渡す）。位置がない投稿は入れない */
  placesFor(postIds: readonly string[]): Promise<ReadonlyMap<string, PlaceName>>;
}

export interface PostLocationServiceDeps {
  db: Db; geo: GeoLookup; timeZones: TimeZoneLookup; logger: Logger; fuzzSecret: string;
}
```
- **保存の規則**（hook の中、同じトランザクション）：
  - `prepared` が null → その投稿の `post_locations` と `post_weather` を消す（1.10）
  - 前の行があり、地点と選んだ精度がどちらも前と同じ（本文だけの編集）なら、`updated_at` だけを進め、公開位置、地名の写し、時刻帯、天気を保つ。あとで区域のデータを更新しても地名を変えず（3.11）、ずらしの鍵を替えても円を動かさない（3.4）
  - それ以外（新しい行か、地点か選んだ精度が前と違う）は、公開位置を `toPublicLocation`（「約 1 km」は `fuzzedCenter`）で作る。ずらしは会員と地点だけで決まるので、精度だけを変えても同じ円になる（2.6、3.4）
  - 公開位置、地名の写し、時刻帯を書き、`chosen` と `effective` を書く
  - `post_weather` を消し、「国」でなければ `pending` の行を作る（`requested_at = now`、`observed_at = 投稿の created_at を正時に切り下げ`、`next_attempt_at = now`）（7.1–7.3）。公開位置が前と同じでも、取り直しは使い回しの表に当たるので、提供元には求めない（7.10）
- **読み出しの規則**：`own` は `isAuthor` のときだけ入れ、本人でなければキーを置かない（応答のスキーマは optional、Web は `own !== undefined` で本人の表示にする）。ほかの欄は公開位置から作った値だけ（4.1、4.2）
- **国内かどうかの推定**：post_locations に国内かどうかの列は持たず、`domestic = prefecture_code があること、または（選んだ精度と実際の精度が同じで country_code = 'JP'）` で推し量る。判定が国外で国が JP（日本の形の中かその近くで、どの市区町村からも遠い点）の行は国内とみなす。天気の処理の国内の判定（`country_code = 'JP'` または都道府県のコード）と同じ扱いで、実データではまず起きない
- **ログ**：`location saved { postId }`、`location removed { postId }` だけ。緯度経度、地名は出さない（4.3）

#### PostStore の差し込み口（変更）

```typescript
/** 投稿の行を書いたのと同じトランザクションで呼ぶ。投げれば投稿の行も保存されない */
export type PostWriteHook = (tx: Db, post: { readonly id: string; readonly createdAt: Date }, now: Date) => Promise<void>;

create(member: Member, input: PostInput, now: Date, hook?: PostWriteHook): Promise<WriteResult<{ id: string }>>;
update(member: Member, postId: string, input: PostInput, now: Date, hook?: PostWriteHook): Promise<WriteResult<{ id: string }>>;
```
- `update` は書き込みと hook を 1 つのトランザクションにする（本人と削除済みでないことの条件は今のまま）
- `PostInput` は変えない（位置は窓口が分けて渡す）

#### WeatherProvider（`apps/api/src/locations/weather-provider.ts`）

| Field | Detail |
|---|---|
| Intent | 1 時刻の天気を外部から取る（差し替えられる） |
| Requirements | 7.1, 11.3, 11.5 |

```typescript
export interface WeatherReading {
  readonly condition: WeatherCondition; readonly temperatureC: number; readonly humidityPercent: number; readonly windSpeedMs: number;
}
export type FetchResult = { readonly ok: true; readonly reading: WeatherReading } | { readonly ok: false; readonly reason: 'unavailable' | 'rate-limited' | 'invalid-response' };

export interface WeatherProvider {
  fetchHour(input: { point: LatLon; hour: Date; domestic: boolean }, now: Date): Promise<FetchResult>;
}
export function createOpenMeteoProvider(config: { forecastUrl: string; historyUrl: string; apiKey: string | null }): WeatherProvider;
export function createFixedWeatherProvider(): WeatherProvider; // 開発と E2E（晴れ、12.3°C、55%、2.4 m/s）
```
- 要求：`hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&wind_speed_unit=ms&timezone=GMT&start_hour=H&end_hour=H`。国内は `models=jma_seamless`。`now - hour` が 90 日を超えれば `historyUrl`。`apiKey` があれば `apikey` を付ける
- 時間切れは 10 秒（`AbortSignal.timeout`）。429 は `rate-limited`、ほかの失敗（5xx、400、通信、値の欠け）は `unavailable` か `invalid-response`。どれも投げない
- WMO の符号は `weather-codes.ts` で 8 区分にする：0、1 → clear、2 → partly-cloudy、3 → cloudy、45、48 → fog、51–57 → drizzle、61–67、80–82 → rain、71–77、85、86 → snow、95–99 → thunderstorm。表にない符号は `invalid-response`

#### WeatherJob（`apps/api/src/locations/weather-job.ts`）

| Field | Detail |
|---|---|
| Intent | `pending` の天気を取り、失敗をやり直し、24 時間で打ち切る |
| Requirements | 7.1, 7.2, 7.6–7.8, 7.10, 10.3, 11.5 |

```typescript
export interface WeatherJob {
  /** 保存のあとに呼ぶ。動いていれば何もしない（待たない） */
  kick(): void;
  runOnce(): Promise<void>;
  stop(): void;
}
export function startWeatherJob(deps: { db: Db; provider: WeatherProvider; logger: Logger; now?: () => Date }): WeatherJob;
```

##### Batch / Job Contract
- **Trigger**：起動の 1 分後と、その後 5 分ごと。保存のあとの `kick`。タイマーは `unref`。重ねて動かさない。動いている間に来た要求（`kick`、`runOnce`、タイマー）は捨てずに、終わったあとの 1 回だけにまとめる（070 の MaintenanceJob とはここが違う）。その間の `runOnce` はまとめた回の終わりで解ける。`stop` は待っている回を取り消す（動いている回は最後まで動く）
- **1 回の処理**：
  1. `requested_at + 24 時間 <= now` の `pending` を `unavailable` にする（7.8）
  2. `next_attempt_at <= now` の `pending` を、`undeletedPostsCondition()` の投稿だけ、古い順に 20 件まで選ぶ（10.3）
  3. 1 件ずつ：格子の点（`weatherGridOf`）と `observed_at` で `weather_observations` を引き、あれば写す（7.10）。なければ提供元に求め、成功したら `weather_observations` に入れてから写す。失敗したら `attempts + 1`、`next_attempt_at = now + 間隔`
  4. `rate-limited` を受けたら、その回の残りを止める
- **Idempotency**：写すときは `status = 'pending'` と `requested_at` が選んだときと同じ行だけを更新する（途中で地点が変わった行を上書きしない）
- **ログ**：`weather done { fetched, cached, failed, expired }`、`weather failed { err }`。座標は出さない

#### LocationPurgeStep（`apps/api/src/locations/purge.ts`）と MaintenanceJob の差し込み口（変更）

```typescript
// apps/api/src/posts/maintenance.ts に足す
export interface MaintenanceStep {
  readonly name: string;
  /** purge と同じトランザクションで呼ぶ。消した件数を返す */
  run(tx: Db, cutoffs: { readonly content: Date }, now: Date): Promise<number>;
}
export function startMaintenance(db: Db, logger: Logger, options?: { now?: () => Date; steps?: readonly MaintenanceStep[] }): MaintenanceJob;
```
- `LocationPurgeStep`：削除の日時が `cutoffs.content` より前の投稿の `post_locations` と `post_weather` を消す（10.2）。あわせて、取ってから 7 日を過ぎた `weather_observations` を消す（使い回しは短い期間だけでよい）
- ログの `maintenance done` に `{ [step.name]: 件数 }` を足す

#### LocationRoute（`apps/api/src/routes/post-location-weather.ts`）

| Field | Detail |
|---|---|
| Intent | 地点の確かめ（フォーム）と、区域の形（地図） |
| Requirements | 1.14, 2.5, 5.4, 13.4 |

##### API Contract
| Method | Endpoint | Request | Response | Errors |
|---|---|---|---|---|
| POST | /api/locations/preview | `LocationInput` | `PreviewResult` | 400（`fields.location`）、401、403、503 |
| GET | /api/geo/areas/:kind/:code | kind は `municipality` か `prefecture` | `AreaShape` | 404 |
| GET | /api/geo/countries/:code | — | `AreaShape` | 404 |

- preview は `sameOriginGuard` と `requireMember`。POST にするのは、緯度経度を URL（転送の記録など）に残さないため。利用回数は書き込みとして数える
- 区域の形は公開のデータなので未ログインでも読め、`Cache-Control: public, max-age=86400` を付ける

#### PostsCommentsRoute（変更）

- `POST /api/posts`、`PUT /api/posts/:id` の本文に `location?: LocationInput | null` を足す（`post-location-weather-schemas.ts` の `locationInputSchema`。緯度経度は有限の数、精度は 5 つのどれか）
  - POST：省略と null は位置なし
  - PUT：省略は位置を変えない（hook を渡さない）。null は外す
  - `prepare` が `ok: false` なら、070 の検査の前に 400（`fields.location` は `location.error.out-of-range` か `location.error.far-from-land`）
  - 差し込み口は `locations.hookFor(member.id, prepared, mode)` で作る
  - 成功の応答のあとに `weatherJob.kick()`
- `GET /api/posts/:id`：`status: 'visible'` のとき `location: await locations.forPost(id, isAuthor)` を足す。ほかの状態には足さない（5.8）
- `GET /api/posts/recent`、`GET /api/posts`：各項目に `place: PlaceName | null` を足す
- `GET /api/me/posts`：削除済みでない項目だけ `placesFor` に渡し、削除済みは `place: null`（10.1）

### web

#### LocationField / PrecisionField（`features/post-location-weather/`）

| Field | Detail |
|---|---|
| Intent | フォームの位置の欄：オンとオフ、地図、現在地、中心のボタン、精度、地名の確かめ、誤り |
| Requirements | 1.1–1.11, 2.1–2.5, 13.3, 13.4 |

```typescript
export interface LocationFieldValue { readonly enabled: boolean; readonly point: LatLon | null; readonly precision: LocationPrecision }

export interface LocationFieldProps {
  readonly value: LocationFieldValue;
  readonly onChange: (next: LocationFieldValue) => void;
  /** 欄の誤り（フォームの検査かサーバの fields.location） */
  readonly error: MessageKey | null;
  readonly idPrefix: string;
  readonly mapConfig: MapConfig;
}
/** フォームが送る値にする。enabled でなければ null、点がなければ誤り（1.9） */
export function toLocationInput(value: LocationFieldValue): { ok: true; input: LocationInput | null } | { ok: false; error: MessageKey };
```
- 初期値：作成は `{ enabled: false, point: null, precision: 会員の既定 }`（1.2、2.2）。編集は保存した `own` から `enabled: true`（1.11）
- 「現在地を使う」は押したときだけ `getCurrentPosition`（`enableHighAccuracy: true`、10 秒）を呼ぶ（1.4、1.8）。失敗は欄の下に出し、点を変えない（1.5）。丸めない
- 点が変わるか精度が変わったら、400 ms 待ってから `/api/locations/preview` を呼び、地名を `role="status"` の領域に「地点を {地名} に置きました」と出す（13.4）。`abroad` なら国として公開する注記を出す（2.5）。陸から遠ければ欄の誤りにする
- `PrecisionField` は `<details>` の中に `PrecisionPicker` を置き、見出しに「位置の公開精度：{段階}」を出す（2.3）。誤りがあれば開き、誤りを `aria-describedby` で結び付ける（2.4、13.3）
- `PostForm` の変更：`Field` に `location` を足し、要約に並べる。送るときに `toLocationInput` を使う。サーバの `fields.location` を欄の誤りに写す

#### LeafletMap（`LeafletMap.tsx`、`leaflet-setup.ts`）

| Field | Detail |
|---|---|
| Intent | Leaflet を包み、表示（公開、本人）と入力の 2 つの使い方を持つ |
| Requirements | 1.6, 1.7, 4.5, 4.6, 5.4–5.7 |

```typescript
export type MapSubject =
  | { readonly kind: 'point'; readonly point: LatLon }
  | { readonly kind: 'circle'; readonly center: LatLon; readonly radiusMeters: number }
  | { readonly kind: 'area'; readonly shapeUrl: string } // /api/geo/areas/... か /api/geo/countries/...

export type LeafletMapProps =
  | { readonly mode: 'public'; readonly subject: MapSubject; readonly domestic: boolean; readonly description: string; readonly config: MapConfig }
  | { readonly mode: 'owner'; readonly subject: MapSubject; readonly exact: LatLon; readonly domestic: boolean; readonly description: string; readonly config: MapConfig }
  | { readonly mode: 'picker'; readonly point: LatLon | null; readonly onPick: (point: LatLon) => void; readonly label: string; readonly config: MapConfig };
```
- Leaflet は部品の描画のあと `useEffect` の中の動的な import（`import('./leaflet-setup')`）で読む（`next/dynamic(..., { ssr: false })` と同じくサーバの HTML に入れずコードを分ける。部品が読み込みと失敗の状態を持てるようにこの形にした）。読む前とスクリプトが動かないときは `description` の文字を出す（5.6）。地図の画像の失敗は読み込みの 1 回分（loading から load まで）で 1 枚も読めなかったときだけとし、あとで読めたら地図に戻す。失敗の間は文字の説明を不透明な背景で地図の代わりに出す。区域の形を読めないときは文字の説明のまま
- 縮尺：点は z16、円は z14、区域と国は形の範囲に合わせる。国外では最大を `config.maxZoomAbroad`（既定 8）にする（5.4）
- 本人（`owner`）は公開の形に加えて地点の印を出す（4.5）。`public` は地点の印を出さない（4.6。円の精度でも印は出さない）
- `picker`：クリックで点を置く（1.6）。地図の中心に十字の印（`aria-hidden`）を出し、地図の外の「地図の中心を地点にする」ボタンで中心を点にする（1.7）。地図はキーボードで動かせる（Leaflet の既定）
- 出典：右下に `config.attribution`（リンク）と「出典の一覧」（`/attribution` へのリンク）を出す（5.7）。Leaflet の接頭辞は出さない
- 目印の画像は `leaflet/dist/images` を import して `Icon.Default` に渡す。Leaflet の CSS は部品の中で読む。上書きの CSS はトークンだけ

#### MapConfig（`map-config.ts`）
- Web の環境変数から作り、サーバの部品から props で渡す（11.4）：`{ tileUrl, attribution, attributionUrl, maxZoom, maxZoomAbroad }`。既定は地理院タイルの標準地図（`https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png`、「地理院タイル」、一覧のページ、18、8）

#### PlaceAndSky（`PlaceAndSky.tsx`、サーバ）

| Field | Detail |
|---|---|
| Intent | 「場所と空のようす」の節 |
| Requirements | 4.5, 5.1–5.3, 5.6, 6.1–6.6, 7.4–7.9, 8.1–8.4 |

```typescript
export interface PlaceAndSkyProps {
  readonly location: PostLocationView;
  readonly targetDate: IsoDate;
  readonly mapConfig: MapConfig;
}
```
- 見出し「場所と空のようす」、地図、説明「{地名}（{公開精度}）」、本人には「ほかの人には {地名}（{公開精度}）として表示されています」（4.5）
- 「国」以外：`loadRiseSet({ date: targetDate, observer: 公開位置の点, timeZone })` を読み、`RiseSetTimes` と `AccuracyNote` を出す（6.1、6.4、6.5）。時刻は `RiseSetTimes` が時刻帯で書き、国外では `formatDate` が `GMT+n` を添える（6.3）。読めなければ 030 の `LoadError` を出す
- 天気は `WeatherView`（7.4–7.9）。「国」では出さない
- 星図：`starChartTime(riseSet, targetDate, timeZone)` で日本時間の `YYYY-MM-DDTHH:mm` を作り、`starChartHref({ at, latitude, longitude, name })` で「この場所の星図を見る」を出す（8.1–8.3）。名前は地名の文字列を 40 文字までにする。「国」では出さない（8.4）
- 070 の `PostDetailView` の `afterColumns` に渡す（投稿とコメントの下、全幅。5.1）

#### 画面の部品（summary-only）
- **WeatherView**：`pending` は「天気を取得しています」、`unavailable` は「天気を取得できませんでした。」（`role="status"`）、`available` は天候、気温、湿度、風速、「{時刻} 時点」（日本時間。Open-Meteo の値は気象モデルの推定値と再解析で、観測所の観測ではないため「観測」と書かない）と、提供元のリンク「Weather data by Open-Meteo.com」（7.4、7.5、7.7–7.9）
- **PlaceLine**：カードの地名の 1 行（`place` が null なら描かない）（9.1–9.3）
- **place-format.ts**：`formatPlace(place, locale)`（ja：「長野県 南牧村」、en：「南牧村, Nagano」の順で、市区町村は日本語の表記のまま。国だけなら国名）、`describeMap(location, locale)`（5.5）
- **star-chart-time.ts**：日の入りの 1 時間後、なければ対象日のその場所の 21 時を、日本時間の文字列にする（8.2、8.3）

## Data Models

### Domain Model
- **投稿の位置**（`post_locations`）：投稿 1 件に 0 か 1。地点、選んだ精度、実際の精度、公開位置、地名の写し、時刻帯を持つ（ずらしは会員の鍵と地点から計算するので持たない）。投稿とは同じトランザクションで書く
- **投稿の天気**（`post_weather`）：公開位置が点を持つ位置に 1 つ。状態は `pending`、`available`、`unavailable`
- **区域**（`geo_*`）：取り込みでだけ変わる。投稿からはコードで引くだけ（外部キーは張らない。データの更新でコードが消えても投稿は残る）
- 不変条件：`effective` が `country` なら `public_point` と `post_weather` はない。`fuzzed-1km` なら `public_point` と地点の距離は 1000 m 未満で、`public_point` は（会員、セル）だけで決まる

### Physical Data Model

```sql
-- 区域（取り込みでだけ書く）
geo_municipalities (
  code text PRIMARY KEY,                 -- 5 桁（政令市は市のコード）
  prefecture_code text NOT NULL,         -- 2 桁
  name text NOT NULL,                    -- 市区町村名（日本語）
  geom geometry(MultiPolygon,4326) NOT NULL,          -- GiST
  display_geom geometry(MultiPolygon,4326) NOT NULL,
  representative_point geometry(Point,4326) NOT NULL
);
geo_prefectures (code text PRIMARY KEY, name text NOT NULL, geom ..., display_geom ..., representative_point ...);  -- geom に GiST
geo_countries (code text PRIMARY KEY, name_ja text NOT NULL, name_en text NOT NULL, geom ..., display_geom ...);   -- geom に GiST
geo_datasets (name text PRIMARY KEY, version text NOT NULL, base_date date, imported_at timestamptz NOT NULL);

-- 投稿の位置
post_locations (
  post_id uuid PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  exact geometry(Point,4326) NOT NULL,
  chosen_precision text NOT NULL CHECK (chosen_precision IN (...LOCATION_PRECISIONS)),
  effective_precision text NOT NULL CHECK (effective_precision IN (...)),
  public_point geometry(Point,4326),     -- country は NULL
  area_code text,                        -- municipality、prefecture のとき
  country_code text NOT NULL,
  country_name_ja text NOT NULL, country_name_en text NOT NULL,
  prefecture_code text, prefecture_name text, municipality_name text,
  time_zone text,                        -- country は NULL
  updated_at timestamptz NOT NULL,
  CHECK ((effective_precision = 'country') = (public_point IS NULL))
);

-- 投稿の天気
post_weather (
  post_id uuid PRIMARY KEY REFERENCES post_locations(post_id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('pending','available','unavailable')),
  observed_at timestamptz NOT NULL,      -- 正時（UTC）
  requested_at timestamptz NOT NULL,
  next_attempt_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  condition text, temperature_c real, humidity_percent smallint, wind_speed_ms real,
  CHECK ((status = 'available') = (condition IS NOT NULL))
);
CREATE INDEX post_weather_due ON post_weather (next_attempt_at) WHERE status = 'pending';

-- 天気の使い回し（個人と結び付かない）
weather_observations (
  grid_lat_e2 integer, grid_lon_e2 integer,   -- 0.05° の格子 × 100
  observed_at timestamptz,
  condition text NOT NULL, temperature_c real NOT NULL, humidity_percent smallint NOT NULL, wind_speed_ms real NOT NULL,
  fetched_at timestamptz NOT NULL,
  PRIMARY KEY (grid_lat_e2, grid_lon_e2, observed_at)
);
```
- `posts` の行は消さない（070 の論理削除）ので、`ON DELETE CASCADE` はテストの後始末と、将来の物理削除のためだけに効く
- 構造の変更は `0003_post_location_weather.sql`。生成した SQL の空間の型、SRID、GiST を確かめる（手順書の規則）。staging の schema `geo_staging` は取り込みのスクリプトが作り、構造の変更には含めない

### Data Contracts & Integration
- 応答の時刻は UTC の ISO 8601（070 と同じ）。緯度経度は小数 6 桁まで（公開位置は 5 桁）
- `GET /api/posts/:id` の `visible` に `location: PostLocationView | null`、一覧の項目に `place: PlaceName | null`
- 区域の形は GeoJSON の MultiPolygon（座標は小数 5 桁）

## Error Handling

### Error Strategy
| 場面 | 扱い |
|---|---|
| 位置の範囲の外、陸から遠い | 400、`fields.location`。フォームは欄の下と要約に出す（1.13、1.14、13.3） |
| 区域の表が空（データ未取り込み） | preview と保存は 503（`error.unavailable`）。ログ `geo data missing`。起動時にも `geo_datasets` を確かめて警告 |
| 現在地を得られない | フォームの欄の下に「現在地を取得できませんでした。地点は変わっていません。」（1.5） |
| 天気の取得の失敗 | 保存は成功させ、`pending` のままやり直す（7.6–7.8、11.5） |
| 区域の形が見つからない（データの更新でコードが消えた） | 地図の代わりに文字（5.6） |
| 日月の出没を読めない | 030 の `LoadError` を節の中に出し、ほかは出す |
| 地図のスクリプトかタイルの失敗 | 文字の説明を残す（5.6） |
| `WEATHER_PROVIDER=fixed` と `NODE_ENV=production` | 起動を拒む |
| `LOCATION_FUZZ_SECRET` がないか 32 文字未満 | 起動を拒む（環境変数の検証） |

### Monitoring
- ログ：`location saved/removed { postId }`、`weather done { fetched, cached, failed, expired }`、`weather failed { err }`、`maintenance done { ..., locations }`、`geo data missing`。緯度経度、地名、本文は出さない（4.3）

## Testing Strategy

### Unit Tests
- `LocationRules`：`effectivePrecision`（国外の読み替え）、`isValidLatLon` の境界、`PREFECTURE_NAMES_EN` が 47 件
- `PublicLocationRules`：`fuzzedCenter` の中心と地点の距離が 1000 m 未満（多数の地点と鍵で。赤道、北緯 60 度、北緯 85 度以上、経度 ±180 の近く）。同じ会員の同じセルの 2 点が同じ中心になり、別の会員では別の中心になる。同じ地点で何度呼んでも同じ。`weatherGridOf` の丸め
- `weather-codes`：WMO の各符号が 8 区分になり、表にない符号は失敗
- `WeatherProvider`（Open-Meteo）：組み立てる URL（`timezone=GMT`、`start_hour=end_hour`、国内の `models`、90 日を超えたら履歴の URL、`apikey`）と、200、400、429、時間切れの写し（`fetch` を差し替える）
- `star-chart-time`：日の入りの 1 時間後の日本時間、日の入りがない日の 21 時、国外の時刻帯
- `place-format`：日英、精度ごとの地名

### Integration Tests（Compose の DB、fixture の区域）
- `GeoLookup.resolve`：千代田区の点 → 国内、海岸から 1 km の海上 → 最も近い市区町村、30 km 沖 → far、ソウル → 大韓民国、色丹村 → 国内、所属未定地の点 → 最も近い市区町村
- `PostsCommentsRoute`：位置つきの作成、精度を「約 1 km」→「市区町村」→「約 1 km」と変えても円が同じ、同じ会員の近い 2 地点の投稿が同じ円になる、地点か精度の変更で天気が作り直され、本文だけの編集では保たれる、null で外れる、省略で変わらない、far で 400 になり投稿も作られない
- 本人とほかの人：`own` は本人の詳細にだけあり、ほかの会員、未ログイン、一覧、自分の投稿の一覧に緯度経度の地点がない（4.1、4.2）
- `WeatherJob`：取得、使い回し、失敗で間隔が延びる、24 時間で `unavailable`、削除済みは選ばない、途中で地点が変わった行を上書きしない
- `LocationPurgeStep`：削除から 180 日を過ぎた投稿の位置と天気が、本文と同じ回で消える
- 会員だけ、一時非表示、削除済みの投稿の詳細に `location` がない（5.8、10.1）

### Component Tests（jsdom）
- `LocationField`：初期値オフ、オンで地図と精度、地点なしの誤り、現在地の失敗、preview の地名の読み上げ、国外の注記
- `PrecisionField`：見出しの段階、誤りで開く
- `PlaceAndSky`：精度ごとの出し分け（国では出没、天気、星図がない）、本人の注記
- `WeatherView`：3 つの状態と単位、提供元のリンク
- `PostForm`：位置の誤りが要約に並ぶ

### E2E（`e2e/post-location-weather.spec.ts`。地図の画像は 1 px の画像で返し、天気は固定の値）
- 会員が地図の中心のボタンで地点を置き、「市区町村」で投稿 → 詳細で地名、出没、天気、星図の導線を見る。未ログインでも同じ公開の表示で、地点の印がない
- 本人の詳細に「ほかの人には…として表示されています」と地点の印がある
- 精度を「国」に変えると出没、天気、星図が消える。位置を外すと節が消える
- トップと日の詳細のカードに地名が出る
- 星図の導線で、050 の画面が地点と日時の入った URL で開く
- はみ出し：`overflow.spec.ts` に、位置つきの投稿の詳細（本人と未ログイン）と、位置をオンにした作成の画面を足す（13.5）

## Security Considerations
- 地点は `own` にだけ入れ、`isAuthor` は 070 の判定（セッションの会員と投稿者の一致）を使う。管理者にも返さない
- preview は会員だけ、同じ origin だけ、POST。区域の形の窓口は公開のデータだけを返す
- 天気の提供元へは格子の点だけを送る。地図の画像は、見る人のブラウザが表示する範囲（公開の形の範囲）だけを読む。本人と入力の画面では地点の周りの画像を読む（プライバシーポリシーの「第三者への提供」に書く。12.4）
- 「約 1 km」のずらしは、サーバだけが持つ `LOCATION_FUZZ_SECRET` と会員の id からの HMAC で決める。鍵を知らなければ、円の中心から格子の原点や地点の位置を推定できない。同じ場所からの投稿は同じ円になるので、平均を取っても地点に近づかない。鍵はログに出さず、`.env.example` には開発用の値だけを置く

## Performance & Scalability
- preview と保存の判定は、GiST 索引で 1 回の検索と、最も近い区域の KNN（5 件）だけ。目標は 1 回 100 ms 以内（fixture ではなく実データで確かめる）。足りなければ `ST_Subdivide` した判定用の表を足す
- 区域の形は簡略化した列から返し、1 日キャッシュさせる
- 天気は 1 回 20 件まで、使い回しの表で同じ格子と時刻を 1 回だけ求める。無料枠（600/分、10,000/日）を超えない

## Migration Strategy
- `0003_post_location_weather.sql` で表を作る。既存の投稿は位置なしのまま
- 本番では、構造の変更のあとに区域のデータを取り込む（手順書）。取り込むまで、位置の入力の確かめは 503 になる（投稿そのものは位置なしで作れる）
- 開発と CI は `migrate` が fixture を入れる（`GEO_FIXTURE=enabled`）

## Implementation Decisions
- **Web の地点の確かめと区域の形は素の fetch のまま**：`client-api.ts`（`/api/locations/preview`）と `area-shape.ts`（`/api/geo/...`）は、窓口が `AppType` に入ったあとも同じ origin への素の `fetch` で呼び、応答の形（`PreviewResult`、`GeoJsonMultiPolygon`）を Web に写して持つ。小さな形で、呼び出しの誤りの写し方（`fields.location`、503、中断）をそれぞれのファイルで閉じているので、いまはこのままとする。再検討のきっかけ：preview か区域の形の応答の形を変えるとき（そのときに型付きのクライアント `hc<AppType>` に替える）
- **`GeoJsonMultiPolygon` は shared に移さない**：API（`apps/api/src/locations/geo-lookup.ts`）と Web（`features/post-location-weather/area-shape.ts`）にそれぞれ定義する。shared には位置の入力と応答の型だけを置き、GeoJSON の形は区域の窓口の内側に留める。形を変えるときは両方を直す
