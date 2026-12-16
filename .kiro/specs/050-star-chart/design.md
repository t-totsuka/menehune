# Design Document: star-chart

## Overview
**Purpose**: 利用者が、指定した日時（日本時間）と地点で見える星空を、天頂を中心にした全天図で確かめられるようにする。恒星、星座線、星座名、太陽、月、惑星を、その日時と地点で見える位置に描く。

**Users**: 未ログインを含むすべての利用者が「星図」（`/star-chart`）を使う。post-location-weather（080）は、投稿の地点と日時を URL に入れて星図を開く。

**Impact**: 準備中の `/star-chart` を本物の画面に置き換える。星表と星座のデータを持つ共有パッケージ `@menehune/star-catalog` と、天体の地平座標を返す `GET /api/astronomy/sky` を足す。astro-core に `computeSky` を足し、出典表示のページの「星図」の章を埋める。DB の構造は変えない。

### Goals
- 指定した日時と地点の全天図を、モック集の星図のとおりに描く（要件 1、5〜10）
- 日時、地点（緯度経度、47 地点のプリセット、現在地）、限界等級を変えて、ページを読み込み直さずに描き直す（要件 2、3、6.3）
- 日時と地点を URL で受け渡す（要件 4）
- 位置の正しさを独立した資料（JPL Horizons）と照合し、照合した範囲の外を注記する（要件 11）
- 星表のデータを公開の元データから再現できる形で作り、出典を示す（要件 12）

### Non-Goals
- プラネタリウムの機能（ドラッグ、ズーム、時間送り）、地平線より下の空
- 深宇宙天体、天の川、彗星、小惑星、人工衛星、月の満ち欠けの形、大気差
- 地名の検索、観測地点の地図（080 が星図の画面に足す）
- 利用者ごとの地点の保存（auth-users など）
- 恒星の固有運動（要件 11.1 は歳差だけ）

## Boundary Commitments

### This Spec Owns
- 共有パッケージ `packages/star-catalog`（`@menehune/star-catalog`）：BSC5 と d3-celestial から作った恒星・星座線・星座の名前の位置のデータ、データの型、読み込みの関数、元のデータ（`sources/`）、取得と前処理のスクリプト
- astro-core の `computeSky`（`src/sky.ts`）と、契約の型 `SkySnapshot`、`SkyBody`、`EqjToHorMatrix`
- API の窓口 `GET /api/astronomy/sky`（`apps/api/src/routes/astronomy-events.ts` に足す）
- 画面 `/star-chart` と Web の部品 `apps/web/src/features/star-chart/`
- 星図の URL の形（`at`、`lat`、`lon`、`mag`、`preset`、`name`）。080 との約束
- 照合の fixture（JPL Horizons の値）と取得のスクリプト、照合のテスト
- 文言のキー：星座名（`constellation.*`）、恒星の名前（`star.*`）、47 地点（`place.capital.*`）、星図の画面とエラー（`screen.star-chart.*`、`sky.*` の足りない分）、出典の星図の章（`attribution.star-chart.*`）
- 出典表示のページの `star-chart` の章の中身

### Out of Boundary
- 天体の位置の計算の基盤、日の出・日の入りの定義（030。本 spec は `computeSky` を足すだけで、`findRiseSet` の振る舞いを変えない）
- 地図の部品と、星図の画面への地図の配置（080）
- 投稿の地点の丸め（080。本 spec は URL で受けた緯度経度をそのまま使う）
- 共通レイアウト、言語とテーマ、日付の書式、エラーの形、利用回数の制限、出典表示のページの枠（020）

### Allowed Dependencies
- `packages/star-catalog` → なし（ワークスペースのパッケージにも外部のパッケージにも依存しない）。`src/` では `node:*` と Node 固有のグローバルを使わない。`scripts/` とテストは Node を使ってよい
- `packages/astro-core` → astronomy-engine だけ（変更なし）
- `apps/api` → `@menehune/astro-core`（本体）。star-catalog には依存しない
- `apps/web` → `@menehune/star-catalog`（型、定数、読み込みの関数）を足す。astro-core は今までどおり `contract` だけ
- `apps/web/src/features/star-chart` → `features/astronomy-events/LoadError.tsx` を直接読む（040 と同じ例外。入口の `index.ts` は Server の読み込みを含むため）
- 020 の共通部分：`createApp` のチェーン、`validationHook`、`ApiError`、利用回数の制限、`getServerApiClient`／`getBrowserApiClient`、`readApiErrorMessageKey`、`getT`／`useT`、`content/attribution.ts`、トークン
- 依存の向き：`star-catalog` → （なし）。`apps/web` → `star-catalog`、`astro-core/contract`、API（型付きのクライアント）。逆向きは禁止。ESLint の `no-restricted-imports` で検査する

### Revalidation Triggers
- 星図の URL の引数の名前、形、既定値の変更 → 080（投稿から星図へのリンク）
- `SkySnapshot` と `/api/astronomy/sky` の応答の形の変更 → Web の部品、080
- star-catalog のデータの形（`StarCatalog`）の変更 → Web の部品と前処理のテスト
- 030 の出没の高度の定義（`sunHorizonAltitudeDeg`）の変更 → 昼間の判定（要件 8）
- astronomy-engine の版の変更 → 本 spec の照合のテスト（`sky.horizons.test.ts`）

## Architecture

### Existing Architecture Analysis
- 030 の astro-core は、現象と出没と太陽黄経の計算を持つが、任意の時刻の天体の地平座標を返す関数はない。出没の高度は `rise-set.ts` の内部の `targetAltitudeDeg` にある
- ESLint と tech.md の方針で、Web は astro-core の本体を読めない。計算の結果は API から受け取る
- `/star-chart` は準備中のページ。ナビの項目、ページの題名、`sky.*` と `screen.star-chart.*` の文言（モック集から移したもの）、出典の章の枠（entries が空）がある
- 言語の切り替えは Server Action と `router.refresh()` で、URL を変えない。テーマの切り替えは `<html data-theme>` をその場で書き換える

### Architecture Pattern & Boundary Map

```mermaid
graph TB
    subgraph Packages
        Catalog[star-catalog]
        AstroContract[astro-core contract]
        AstroCore[astro-core sky]
    end
    subgraph Api
        SkyRoute[astronomy sky route]
    end
    subgraph Web
        Page[star chart page]
        StarChart[star chart client]
        Form[conditions form]
        SkyView[sky view]
        Scene[scene builder]
    end
    PostLocSpec[post location weather spec]

    AstroCore --> AstroContract
    SkyRoute --> AstroCore
    Page --> SkyRoute
    StarChart --> SkyRoute
    StarChart --> Form
    StarChart --> SkyView
    SkyView --> Scene
    Scene --> Catalog
    Scene --> AstroContract
    PostLocSpec --> Page
```

**Architecture Integration**:
- Selected pattern: 計算は API、恒星の変換と描画はブラウザ（research.md の案 C）。API は天体 9 つの地平座標と「J2000 の赤道座標 → 地平座標」の回転の行列を返し、ブラウザは静的な星表に行列を掛ける
- Domain/feature boundaries: 星のデータ（star-catalog）、天体の位置（astro-core と API）、描画と入力（Web）
- Existing patterns preserved: パッケージの `scripts/` と元のデータ、`AstroResult`、`.route()` のチェーン、zod と `validationHook`、`LoadResult`、Server の初期の読み込みと Client の取り直し、`features/{spec}/`、トークンだけの CSS Modules、辞書の正本
- New components rationale: 星表は計算でなくデータで、Web と前処理のテストの両方が読むので、独立したパッケージにする
- Steering compliance: astronomy-engine を Web の束に入れない（tech.md）。日時は日本時間で扱う。位置は独立した資料と照合する（product.md）

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| 計算 | astronomy-engine 2.1.19（既存） | `Rotation_EQJ_HOR`、`Equator`、`Horizon` | 新しい依存なし |
| Backend | Hono 4、zod 4（既存） | `/api/astronomy/sky` | 変更なし |
| Frontend | Next.js 16、React 19（既存）、Canvas 2D と SVG | 全天図の描画 | d3-geo は使わない（research.md の「作るか、使うか」） |
| データ | JSON（`packages/star-catalog/data/`） | 恒星 8,404 個（V 6.5 以下）、星座線 89 件、名前の位置 89 件 | 動的な import で別の束にする |
| 取り込み | Node 24 の `fetch`、`node:zlib`（既存の流儀） | BSC5、d3-celestial、JPL Horizons の取得 | 手で実行するスクリプト |
| 検査 | Vitest 5、Playwright 1.65（既存） | 単体、照合、窓口、部品、画面 | 変更なし |

## File Structure Plan

### Directory Structure
```
packages/star-catalog/                       # 新しいパッケージ @menehune/star-catalog
├── package.json                             # exports: "." → src/index.ts。依存なし
├── tsconfig.json
├── README.md                                # 元のデータ、取得と前処理の手順、出典
├── sources/                                 # 元のデータ（取得のスクリプトが書く。手で直さない）
│   ├── ybsc5.gz                             # BSC5（Harvard CfA TDC のミラー）
│   ├── bsc5.readme
│   ├── constellations.lines.json            # d3-celestial（BSD-3-Clause）
│   ├── constellations.json                  # d3-celestial（名前の位置と IAU 名だけを使う）
│   └── LICENSE.d3-celestial
├── data/                                    # 前処理の出力（コミットする。手で直さない）
│   ├── stars.json
│   └── constellations.json
├── scripts/
│   ├── fetch-sources.ts                     # sources/ を取り直す（ネットワークを使う唯一の所）(12.4)
│   ├── build-catalog.ts                     # sources/ → data/ を書く（node scripts/build-catalog.ts）
│   ├── parse-bsc.ts                         # BSC5 の固定長の行を読む（純粋）
│   ├── parse-bsc.test.ts
│   ├── catalog-builder.ts                   # 恒星と星座の配列を作り、並べ、丸める（純粋）(12.1–12.3)
│   └── catalog-builder.test.ts              # data/ が sources/ から作った結果と一致する (12.3)
└── src/
    ├── contract.ts                          # StarCatalog、CatalogStar などの型、限界等級、名前を付ける基準
    ├── index.ts                             # contract の書き出しと loadStarCatalog
    └── index.test.ts

packages/astro-core/
├── src/sky.ts                               # computeSky (7.4, 8, 11.1)
├── src/sky.test.ts
├── src/sky.horizons.test.ts                 # JPL Horizons の fixture との照合 (11.2)
├── fixtures/horizons/sky.json               # 照合の値（取得のスクリプトが書く）
└── scripts/fetch-horizons-fixtures.ts       # JPL Horizons から取る（手で実行）

apps/web/src/features/star-chart/
├── conditions.ts                            # 条件の型、既定値、URL との変換と検証（純粋）(1.1, 2, 3.7, 4)
├── conditions.test.ts
├── presets.ts                               # 47 地点の緯度経度（地理院地図で読み取った値）(3.2)
├── presets.test.ts
├── sky-math.ts                              # 行列の掛け算、地平座標、射影、点の大きさ、8 方位（純粋）(5.1, 5.4, 6.1)
├── sky-math.test.ts
├── label-layout.ts                          # 名前の置き場所（決定的な貪欲法、純粋）(9)
├── label-layout.test.ts
├── scene.ts                                 # 星表と天体の位置から描くものを組み立てる（純粋）(5.3, 6, 7, 8, 9)
├── scene.test.ts
├── describe.ts                              # 代替テキストとキャプションの文（純粋）(5.5, 8.3, 10)
├── describe.test.ts
├── load.ts                                  # Server の初期の読み込み（loadSky）
├── fetch-sky.ts                             # Client の取り直し（fetchSky）
├── StarChart.tsx                            # Client：条件、URL、取り直し、区画の組み立て (1, 2.2, 3.5, 4.3, 13.4, 14)
├── StarChart.module.css
├── StarChart.test.tsx
├── ConditionsForm.tsx                       # 日時、地点、プリセット、現在地、限界等級の入力と検証の表示 (2, 3, 6.2)
├── ConditionsForm.module.css
├── ConditionsForm.test.tsx
├── SkyView.tsx                              # Client（ssr: false で読む）：Canvas と SVG の全天図 (5, 6, 7, 8, 10, 13.3)
├── SkyView.module.css
├── SkyView.test.tsx
└── names.test.ts                            # 星表の星座と名前を付ける恒星に、ja と en の辞書のキーがある (1.5)

e2e/star-chart.spec.ts                       # 画面の E2E
```

### Modified Files
- `apps/web/src/app/star-chart/page.tsx` — 準備中のページを、URL を読んで初期の空を読み込み `StarChart` を出す Server のページに置き換える
- `packages/astro-core/src/contract.ts` — `SkyBody`、`SkySnapshot`、`EqjToHorMatrix` を足す
- `packages/astro-core/src/index.ts` — `computeSky` を書き出す
- `packages/astro-core/src/rise-set.ts` — 太陽の出没の高度を `sunHorizonAltitudeDeg(at, observer)` として内部に書き出す（振る舞いは変えない）
- `packages/astro-core/README.md` — `computeSky` と Horizons の fixture の取り直しの手順
- `apps/api/src/routes/astronomy-events.ts` — `GET /sky` と `SkyResponse` を足す
- `apps/api/src/routes/astronomy-schemas.ts` — `skyQuerySchema` を足す
- `apps/web/package.json` — `@menehune/star-catalog` を足す
- `apps/web/src/content/attribution.ts` — `star-chart` の章に 6 件と注記を足す
- `packages/i18n/messages/ja.json`、`en.json` — 文言のキーを足す（Data Models の「文言のキー」）。`screen.star-chart.place-hint` と `screen.attribution.star-chart.body` を直し、`screen.star-chart.fixed-sample` を消す
- `eslint.config.mjs`、`eslint.config.test.ts` — star-catalog の依存の向き（依存なし、`src/` で Node を使わない、Web から読んでよい）
- `tsconfig.json`（ルートの参照）、`pnpm-workspace.yaml` は `packages/*` で済むので変えない。`pnpm-lock.yaml` は依存の追加で更新する
- `docs/development.md` — 星表の取り直しの手順へのリンク
- `.kiro/steering/tech.md`、`structure.md` — 完了時に star-catalog、`/api/astronomy/sky`、依存の向きを足す

## System Flows

### 画面を開き、条件を変えて描き直す

```mermaid
sequenceDiagram
    participant User
    participant Page as StarChartPage
    participant Chart as StarChart
    participant View as SkyView
    participant Api as SkyRoute
    participant Cat as star-catalog
    User->>Page: GET star-chart with query
    Page->>Page: parseConditions
    Page->>Api: loadSky at lat lon
    Api-->>Page: SkyResponse or error key
    Page-->>Chart: initial conditions sky invalid params
    Chart->>View: dynamic import ssr false
    View->>Cat: loadStarCatalog
    Cat-->>View: StarCatalog
    View->>View: buildScene and draw
    User->>Chart: submit new conditions
    Chart->>Chart: validate
    Chart->>Api: fetchSky
    Api-->>Chart: SkyResponse
    Chart->>Chart: commit conditions and replaceState URL
    Chart->>View: sky and limit
    View->>View: buildScene and draw
```

- 限界等級の変更は API を呼ばず、`SkyView` が手元の `sky` で組み立て直す（6.3）
- 取り直しの途中で次の確定が来たら、古い要求の結果を捨てる（`AbortController`）
- 言語の切り替えは `router.refresh()` で Server のページを読み直す。URL は `replaceState` で更新済みなので、同じ条件の初期の空が新しい言語で届く（1.6）

### 前処理（手で実行する）

```mermaid
graph LR
    Fetch[fetch-sources] --> Sources[sources files]
    Sources --> Build[build-catalog]
    Build --> Data[data stars and constellations]
    Sources --> Test[catalog-builder test]
    Data --> Test
```

- 取得は `fetch-sources.ts` だけがネットワークを使う。`build-catalog.ts` とテストは `sources/` だけを読む（12.4）
- テストは `sources/` から作り直した結果と `data/` を比べ、一致しなければ失敗する（12.3。データを手で直すことを防ぐ）

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1 | 指定なしは今と東京 | Conditions、StarChartPage | `defaultConditions` | 画面を開く |
| 1.2 | 区画の順 | StarChart | — | — |
| 1.3 | 未ログインでも使える | StarChartPage、SkyRoute | 認証を見ない | — |
| 1.4 | 準備中とサンプルの注記を出さない | StarChartPage、辞書 | — | — |
| 1.5 | 選んだ言語で出す | SkyView、Describe、辞書 | `useT` | — |
| 1.6 | 言語の切り替えで条件を保つ | StarChart | URL の `replaceState` | 画面を開く |
| 2.1 | 日本時間の日時の入力 | ConditionsForm | `ChartConditions.at` | — |
| 2.2 | 読み込み直さずに描き直す | StarChart | `fetchSky` | 描き直す |
| 2.3 | 日本の外でも日本時間 | Conditions、SkyRoute | `at` は +09:00 | — |
| 2.4 | 正しくない日時 | ConditionsForm、Conditions | `validateForm` | — |
| 2.5 | 計算できない日時 | SkyRoute、StarChart | `error.astro-not-computable` | — |
| 3.1 | 緯度経度の入力 | ConditionsForm | `validateForm` | — |
| 3.2 | 47 地点のプリセット | Presets、ConditionsForm | `PREFECTURE_CAPITALS` | — |
| 3.3 | 現在地を小数 2 位に丸める | ConditionsForm | `roundCoordinate` | — |
| 3.4 | 現在地は丸めた値だけを使い、保存もログ記録もしない | ConditionsForm、StarChart、SkyRoute | URL と API の `lat`、`lon` は丸めた値だけ。API のログは経路だけ | — |
| 3.5 | 地点を変えて描き直す | StarChart | `fetchSky` | 描き直す |
| 3.6 | 描いている地点の表示 | SkyView、Describe | `placeLabel` | — |
| 3.7 | 範囲外の緯度経度 | Conditions、ConditionsForm | `validateForm` | — |
| 3.8 | 現在地を得られない | ConditionsForm | Geolocation のエラー | — |
| 4.1, 4.2 | URL の日時、地点、限界等級 | Conditions、StarChartPage | `parseConditions` | 画面を開く |
| 4.3 | 描き直すと URL に反映 | StarChart、Conditions | `toSearchParams` | 描き直す |
| 4.4 | 正しくない URL の値 | Conditions、StarChart | `ParsedConditions.invalid` | — |
| 4.5 | URL の地点の名前 | Conditions、Describe | `ChartPlace` | — |
| 5.1, 5.4 | 天頂が中心、上が北左が東、立体射影 | SkyMath | `project` | — |
| 5.2 | 方位の文字 | SkyView | — | — |
| 5.3 | 地平線より下は描かない | Scene | `buildScene` | — |
| 5.5 | 図の下の説明 | Describe、SkyView | `caption` | — |
| 5.6 | トークンの色、ライトとダーク | SkyView | `readPalette` | — |
| 6.1 | 等級で点の大きさ | SkyMath | `starRadius` | — |
| 6.2, 6.3 | 限界等級の選択と描き直し | ConditionsForm、Scene | `MagnitudeLimit` | — |
| 6.4 | 1.5 等より明るい恒星と北極星の名前 | star-catalog、Scene | `CatalogStar.named` | — |
| 6.5, 6.7 | 88 星座の星座線、両端が地平線の上 | Scene | `buildScene` | — |
| 6.6 | 星座名は控えめに | SkyView | CSS | — |
| 7.1–7.3 | 9 天体、形の区別、手前に描く | Scene、SkyView | `SkyBody` | — |
| 7.4 | 天体の位置は 030 の計算 | AstroSky、SkyRoute | `computeSky` | — |
| 8.1–8.4 | 昼間は淡く、注記 | AstroSky、Scene、SkyView、Describe | `SkySnapshot.daytime` | — |
| 9.1–9.3 | 名前の重なりの回避と順 | LabelLayout | `placeLabels` | — |
| 10.1–10.5 | 代替テキスト | Describe、SkyView | `describeSky` | — |
| 11.1 | 歳差 | AstroSky | `eqjToHor` | — |
| 11.2 | 0.5 度以内 | AstroSky の照合のテスト | Horizons の fixture | — |
| 11.3 | 照合の範囲の外の注記 | SkyRoute、StarChart | `accuracy.verified` | — |
| 11.4 | 同じ入力に同じ図 | Scene、LabelLayout | 純粋な関数 | — |
| 12.1–12.4 | 前処理 | star-catalog の scripts | `buildCatalog` | 前処理 |
| 12.5 | 出典の章 | AttributionSections | `ATTRIBUTION_SECTIONS` | — |
| 12.6 | 継承の義務のあるデータ | star-catalog の README、出典 | 運用の手順 | — |
| 13.1 | 1 秒以内 | SkyRoute、Scene、SkyView | 性能のテスト | — |
| 13.2, 13.3 | 360〜1920px、縦横比 | StarChart、SkyView | CSS | — |
| 13.4 | 読み込み中 | StarChart、SkyView | `status` | — |
| 14.1–14.3 | エラーの表示 | StarChart、SkyView | `LoadError` | — |

## Components and Interfaces

| Component | Domain/Layer | Intent | Req Coverage | Key Dependencies (P0/P1) | Contracts |
|-----------|--------------|--------|--------------|--------------------------|-----------|
| StarCatalogPackage | star-catalog | 恒星と星座のデータと型、読み込み | 6.1, 6.4, 6.5, 12.1–12.4 | なし | Service, Batch |
| AstroSky | astro-core | 時刻と地点の天体の地平座標、回転の行列、昼間 | 7.4, 8, 11.1, 11.2 | astronomy-engine (P0) | Service |
| SkyRoute | API | `GET /api/astronomy/sky` | 1.3, 2.3, 2.5, 7.4, 11.3, 13.1 | AstroSky (P0) | API |
| Conditions | Web（純粋） | 条件の型、既定値、URL、検証 | 1.1, 2.1, 2.4, 3.1, 3.7, 4 | Presets (P1) | Service |
| Presets | Web（データ） | 47 地点 | 1.1, 3.2 | — | — |
| SkyMath | Web（純粋） | 変換、射影、大きさ、方位 | 5.1, 5.4, 6.1 | astro-core/contract (P1) | Service |
| LabelLayout | Web（純粋） | 名前の置き場所 | 9, 11.4 | — | Service |
| Scene | Web（純粋） | 描くものの組み立て | 5.3, 6, 7.1–7.3, 8.1, 8.2, 11.4 | star-catalog (P0)、SkyMath、LabelLayout | Service |
| Describe | Web（純粋） | 代替テキストとキャプション | 3.6, 4.5, 5.5, 8.3, 8.4, 10 | Scene | Service |
| StarChartPage | Web（Server） | URL を読み、初期の空を読み込む | 1.1–1.4, 4.1, 4.2, 4.4 | Conditions、SkyRoute | — |
| StarChart | Web（Client） | 条件の状態、URL、取り直し、区画 | 1.2, 1.6, 2.2, 3.5, 4.3, 11.3, 13.4, 14 | SkyRoute (P0)、ConditionsForm、SkyView | State |
| ConditionsForm | Web（Client） | 入力と検証の表示、現在地 | 2.1, 2.4, 3.1–3.4, 3.7, 3.8, 6.2 | Conditions、Presets | — |
| SkyView | Web（Client、ssr: false） | Canvas と SVG の全天図 | 5, 6, 7, 8, 9, 10, 13.3, 13.4, 14.1 | Scene、Describe、star-catalog (P0) | — |
| AttributionSections | Web（データ） | 出典の星図の章 | 12.5 | 辞書 | — |

### star-catalog

#### StarCatalogPackage

| Field | Detail |
|-------|--------|
| Intent | 前処理した恒星と星座のデータを、型付きで読み込めるようにする |
| Requirements | 6.1, 6.4, 6.5, 12.1–12.4 |

**Responsibilities & Constraints**
- 恒星は BSC5 の位置のある 9,096 個のうち V 等級 6.5 以下の 8,404 個。最も暗い限界等級（6.5）より暗い 692 個（最も暗いもので 7.96）は前処理で除き、6.5 等を選ぶと星表のすべてを描く（6.2。2.1 の実装で、BSC5 に 6.5 等より暗い恒星があることが分かり、要件の「6.5 等（星表のすべて）」に合わせて決めた）。J2000 の単位ベクトル（赤道座標）、V 等級、HR 番号、名前を付けるかを持ち、等級の昇順（同じ等級は HR の昇順）に並べる。限界等級は先頭からの切り出しで済む
- 名前を付ける恒星は「V 等級 < 1.5」と北極星（HR 424）。前処理が `named: true` を付ける（6.4）
- 星座線は d3-celestial の 89 件の MultiLineString の頂点を単位ベクトルにし、線分（2 点）の配列にする。星座の ID は IAU の略号の小文字（例 `ori`）。蛇座（`ser`）は 2 か所の名前の位置を持つ
- 数値は小数 6 桁に丸める（1e-6 rad ≒ 0.2″。出力を決定的にし、大きさを抑える）
- 元のデータと出力はコミットする。`src/` は Node を使わない

**Dependencies**
- Inbound: Scene、names.test.ts — 星表の読み込み (P0)
- External: BSC5（Harvard CfA TDC）、d3-celestial（BSD-3-Clause）— 前処理の元 (P0)

**Contracts**: Service [x] / Batch [x]

##### Service Interface
```typescript
// src/contract.ts
/** J2000 の赤道座標の単位ベクトル [x, y, z]（x は春分点、z は天の北極） */
export type UnitVector = readonly [number, number, number];

export interface CatalogStar {
  readonly hr: number;
  readonly vector: UnitVector;
  readonly vmag: number;
  /** 6.4：V 等級 < 1.5 か北極星。辞書のキーは `star.hr{hr}` */
  readonly named: boolean;
}

/** 星座の ID：IAU の略号の小文字（88 個）。辞書のキーは `constellation.{id}` */
export type ConstellationId = string;

export interface CatalogConstellation {
  readonly id: ConstellationId;
  /** 線分の配列。各線分は 2 点 */
  readonly segments: readonly (readonly [UnitVector, UnitVector])[];
  /** 名前を置く位置（蛇座は 2 つ） */
  readonly labelAnchors: readonly UnitVector[];
}

export interface StarCatalog {
  /** vmag の昇順 */
  readonly stars: readonly CatalogStar[];
  readonly constellations: readonly CatalogConstellation[];
}

export type MagnitudeLimit = 4 | 5 | 6.5;
export const MAGNITUDE_LIMITS: readonly MagnitudeLimit[];   // [4, 5, 6.5]
export const DEFAULT_MAGNITUDE_LIMIT: MagnitudeLimit;       // 5（6.2）
export const NAMED_STAR_VMAG_BELOW: number;                 // 1.5
export const POLARIS_HR: number;                            // 424
/** 6.4 の名前を付ける恒星の HR（23 個）。辞書のキー `star.hr{hr}` の正本。前処理のテストが BSC5 の V < 1.5 と北極星に一致することを確かめる */
export const NAMED_STAR_HRS: readonly number[];

// src/index.ts
/** data/*.json を動的に import して組み立てる（別の束。1 度読めばキャッシュする） */
export function loadStarCatalog(): Promise<StarCatalog>;
```
- Postconditions: `stars` は `vmag` の昇順。`constellations` は 88 個（ID の重複なし）。JSON の形が違うときは例外（呼び出し側が 14.1 の警告にする）

##### Batch / Job Contract
- Trigger: 開発者が手で `node scripts/fetch-sources.ts`（取得）と `node scripts/build-catalog.ts`（前処理）を実行する
- Input / validation: `sources/ybsc5.gz`（197 バイトの固定長。HR 1-4、RAh 76-77、RAm 78-79、RAs 80-83、DE- 84、DEd 85-86、DEm 87-88、DEs 89-90、Vmag 103-107。RAh が空白の行は捨てる）、`constellations.lines.json`、`constellations.json`。形が違えば行番号と理由を出して止める
- Output / destination: `data/stars.json`（`[hr, x, y, z, vmag, named]` の配列。項目名を繰り返さず大きさを抑える）、`data/constellations.json`
- Idempotency & recovery: 同じ `sources/` から同じバイト列を作る（並び、丸め、キーの順を固定）。`catalog-builder.test.ts` が一致を確かめる

**Implementation Notes**
- Integration: `src/index.ts` は `../data/*.json` を `import()` する（パッケージの tsconfig で `resolveJsonModule` を有効にし、`package.json` の `files` に `data/` を含める）。Web の束では動的 import が別の束になる（約 9,100 行で、圧縮前 500 KB 弱、gzip で 150 KB 前後の見込み）
- Validation: 星の数 8,404（すべて V 6.5 以下）、シリウス（HR 2491）の位置と等級、`named` の恒星の集合が `NAMED_STAR_HRS`（424（北極星）、2491、2326、5340、5459、5460、7001、1708、1713、2943、472、2061、5267、7557、4730、1457、6134、5056、2990、8728、7924、4853、3982。ケンタウルス座 α の A と B を別に数える）と一致、星座が 88 個。一致しなければ前処理の読み方を確かめ、BSC5 の値が正しければ `NAMED_STAR_HRS` と辞書を直す
- Risks: d3-celestial の星座線は作者が手を入れている（research.md）。出典に明記する

### astro-core

#### AstroSky

| Field | Detail |
|-------|--------|
| Intent | 時刻と地点から、天体 9 つの地平座標、J2000 → 地平座標の回転の行列、昼間かどうかを求める |
| Requirements | 7.4, 8.1–8.4, 11.1, 11.2 |

**Responsibilities & Constraints**
- 天体の位置は、地表から見た視位置（`Equator(body, time, observer, ofdate=true, aberration=true)` → `Horizon(..., refraction なし)`）。恒星と同じく大気差を入れない
- 回転の行列は `Rotation_EQJ_HOR(time, observer)`（歳差と章動を含む、11.1）。行優先の 3×3 にして返す（`hor = M · eqj`）。地平座標の向きは astronomy-engine と同じ（x が北、y が西、z が天頂）
- 昼間は「太陽の中心の高度 > 太陽の出没の高度」。出没の高度は `rise-set.ts` の `sunHorizonAltitudeDeg`（大気差 35′8″ と視半径。030 の出没と同じ値。標高 0）で、日の出・日の入りと同じ定義（用語の「昼間」）
- 地点の検証は `findRiseSet` と同じ（緯度 −90〜90、経度 −180〜180）。ライブラリの例外は `AstroResult` に包む

**Dependencies**
- Inbound: SkyRoute (P0)
- External: astronomy-engine 2.1.19 (P0)

**Contracts**: Service [x]

##### Service Interface
```typescript
// contract.ts に足す
export interface SkyBody {
  readonly id: BodyId;
  /** 度。地平線が 0、天頂が 90 */
  readonly altitudeDeg: number;
  /** 度。北が 0、東が 90（時計回り）、0 以上 360 未満 */
  readonly azimuthDeg: number;
}

/** 行優先の 3×3。hor[i] = Σ_j m[i*3+j]·eqj[j]。hor は x 北、y 西、z 天頂 */
export type EqjToHorMatrix = readonly [number, number, number, number, number, number, number, number, number];

export interface SkySnapshot {
  /** UTC の ISO 8601（秒まで） */
  readonly at: string;
  /** 太陽、月、水星〜海王星の順で 9 つ（地平線の下のものも含む） */
  readonly bodies: readonly SkyBody[];
  readonly eqjToHor: EqjToHorMatrix;
  readonly daytime: boolean;
}

// sky.ts
export function computeSky(at: Date, observer: Observer): AstroResult<SkySnapshot>;
```
- Preconditions: `observer.heightMeters` は 0 以上（API は 0 を渡す）
- Postconditions: `bodies` は 9 つで順は固定。`azimuthDeg` は [0, 360)
- Errors: `invalid-input`（地点が範囲の外）、`not-computable`（ライブラリが計算できない日時）

**Implementation Notes**
- Integration: astronomy-engine の `RotationMatrix.rot[i][j]` は `RotateVector` で `x' = rot[0][0]·x + rot[1][0]·y + rot[2][0]·z` と使う（転置の向き）。行優先に直すときに転置する。`sky.test.ts` で `RotateVector` の結果と一致することを確かめる
- Validation: `sky.horizons.test.ts`（11.2）。(a) 東京と南半球の 1 地点、照合した年の範囲の 4 時刻で、太陽、月、惑星の高度と方位を Horizons の `APPARENT='AIRLESS'` の値と比べ、0.5 度以内。(b) 同じ時刻の惑星の J2000 の位置（Horizons の `QUANTITIES=1`、astrometric）に `eqjToHor` を掛けた方向が、Horizons の Az/El と 0.5 度以内（恒星の変換の照合。光行差の差は 20″ ほどで十分小さい）。(c) 北極星の高度が緯度と 1 度以内
- Risks: 方位は高度 90 度の近くで不安定になる。比べるのは高度が 85 度より低い場合に限る

### API

#### SkyRoute

| Field | Detail |
|-------|--------|
| Intent | 日本時間の日時と緯度経度から `SkySnapshot` と精度の印を返す |
| Requirements | 1.3, 2.3, 2.5, 7.4, 11.3, 13.1 |

**Responsibilities & Constraints**
- `at` は日本時間の `YYYY-MM-DDTHH:mm` で、`+09:00` を付けて UTC にする（地点によらない、2.3）
- 認証を見ない。利用回数の制限は既存の「読み取り」（GET）の規則に入る
- 計算を保存しない（キャッシュしない）。`accuracy.verified` は `at` の日本時間の年が `VERIFIED_YEAR_RANGE` に入るか

**Contracts**: API [x]

##### API Contract
| Method | Endpoint | Request | Response | Errors |
|--------|----------|---------|----------|--------|
| GET | /api/astronomy/sky | query：`at`（`YYYY-MM-DDTHH:mm`、日本時間、年は 0001〜9999）、`lat`（−90〜90 の 10 進）、`lon`（−180〜180 の 10 進） | `SkyResponse` | 400 `bad_request`（`error.validation`、`fields` に項目名）、400 `error.astro-not-computable`、429、500 |

```typescript
export interface SkyResponse extends SkySnapshot {
  readonly observer: { readonly latitude: number; readonly longitude: number };
  readonly accuracy: { readonly verified: boolean };
}
```

**Implementation Notes**
- Integration: `astronomyEventsRoute` に `.get('/sky', ...)` を足す（`.route()` のチェーンと `AppType` はそのまま）
- Validation: `skyQuerySchema` は `at` を正規表現と実在する日時で、`lat`／`lon` を有限の数と範囲で確かめる
- Risks: 1 回の計算は 10 ms 程度の見込み。性能のテストで 200 ms 以内を確かめる（13.1）

### Web

条件と URL の形を先に決め、ほかの部品はそれを使う。

#### Conditions

| Field | Detail |
|-------|--------|
| Intent | 星図の条件の型、既定値、URL との変換、入力の検証 |
| Requirements | 1.1, 2.1, 2.4, 3.1, 3.3, 3.7, 4.1–4.5 |

**Contracts**: Service [x]

##### Service Interface
```typescript
export type ChartPlace =
  | { readonly kind: 'preset'; readonly code: PrefectureCode }      // 3.2
  | { readonly kind: 'named'; readonly name: string }               // 4.5（URL の name、1〜40 文字）
  | { readonly kind: 'coordinates' };                               // 緯度経度だけ（手入力、現在地）

export interface ChartConditions {
  /** 日本時間 YYYY-MM-DDTHH:mm */
  readonly at: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly place: ChartPlace;
  readonly limit: MagnitudeLimit;
}

export type ConditionField = 'at' | 'lat' | 'lon' | 'mag' | 'place';

export interface ParsedConditions {
  readonly conditions: ChartConditions;
  /** URL にあったが正しくなく、既定値に置き換えた項目（4.4） */
  readonly invalid: readonly ConditionField[];
}

/** now の日本時間の分、東京（都庁のプリセット 13）、限界等級 5 (1.1, 6.2) */
export function defaultConditions(now: Date): ChartConditions;
/** URL の検索の引数を読む。値ごとに検証し、正しくない値は既定値に置き換えて invalid に挙げる */
export function parseConditions(params: URLSearchParams, now: Date): ParsedConditions;
/** 条件を URL の検索の引数にする（4.3）。place が preset なら preset、named なら name を付ける */
export function toSearchParams(conditions: ChartConditions): URLSearchParams;
/** 入力欄の文字列を検証する（2.4, 3.7）。誤りは項目ごとの文言のキー */
export function validateForm(input: ConditionsFormInput): { ok: true; conditions: ChartConditions } | { ok: false; errors: Partial<Record<ConditionField, MessageKey>> };
/** 小数第 2 位に丸める（3.3） */
export function roundCoordinate(value: number): number;
```
- URL の引数：`at=2026-11-16T20:00`、`lat=35.6895`、`lon=139.6917`、`mag=4|5|6.5`、`preset=01..47`、`name=…`。緯度経度は小数 4 桁までにそろえて書く。`lat` と `lon` は組で扱い、片方が正しくなければ両方を既定値（東京）にする。`preset` があれば緯度経度はプリセットの値を使い、`lat`／`lon` を無視する
- 080 との約束：`at`、`lat`、`lon`、`name` を付けたリンクで開く（Revalidation Triggers）

#### Presets
- `PREFECTURE_CAPITALS: readonly { code: PrefectureCode; latitude: number; longitude: number }[]`。`code` は JIS の都道府県コード `01`〜`47`、名前は辞書の `place.capital.{code}`（例：「東京都 新宿区（東京都庁）」、"Tokyo Metropolitan Government, Shinjuku")
- 値は地理院地図で各都道府県庁の庁舎を読み取り、小数 4 桁にする。出典は「地理院地図を加工して作成」（12.5）
- 東京（13）は都庁の地点（35.6895, 139.6917）。astro-core の `TOKYO_OBSERVER`（030 の出没の基準）とは別の値で、星図では使わない

#### SkyMath
```typescript
export interface Horizontal { readonly altitudeDeg: number; readonly azimuthDeg: number }
export function toHorizontal(m: EqjToHorMatrix, v: UnitVector): Horizontal;        // alt = asin(z)、az = atan2(−y, x)
/** 天頂を中心にした立体射影。r = R·tan((90° − alt)/2)。北が上、東が左 (5.1, 5.4) */
export function project(h: Horizontal, radius: number): { x: number; y: number };
export function starRadius(vmag: number): number;                                // 明るいほど大きい (6.1)
export function compass8(azimuthDeg: number): 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
```
- 射影の式と点の大きさの式はモック集の `sky.js` と同じ（モック集で承認済みの見た目）。中心は (0, 0)、北は −y、東は −x

#### LabelLayout
```typescript
export interface LabelRequest { readonly id: string; readonly text: string; readonly anchor: { x: number; y: number }; readonly anchorRadius: number; readonly kind: 'body' | 'star' | 'constellation' }
export interface PlacedLabel { readonly id: string; readonly text: string; readonly x: number; readonly y: number; readonly kind: LabelRequest['kind'] }
/** 優先順（requests の順）に候補位置を試し、何とも重ならない最初の位置に置く。置けないものは返さない (9.1, 9.2) */
export function placeLabels(requests: readonly LabelRequest[], obstacles: readonly Box[], bounds: Box, measure: (text: string, kind: LabelRequest['kind']) => number): readonly PlacedLabel[];
```
- 決定的（乱数を使わない。11.4）。障害物は方位の文字、天体の印、明るい恒星の点（モック集の `OBSTACLE_MAG` と同じ基準）
- 文字の幅は `measure` で受ける（SkyView は Canvas の `measureText`、テストは固定の幅）

#### Scene
```typescript
export interface SceneInput {
  readonly catalog: StarCatalog;
  readonly sky: SkySnapshot;
  readonly limit: MagnitudeLimit;
  readonly radius: number;
  readonly t: (key: MessageKey) => string;
  readonly measure: (text: string, kind: LabelRequest['kind']) => number;
}
export interface SkyScene {
  readonly daytime: boolean;
  readonly stars: readonly { x: number; y: number; r: number }[];                 // 地平線の上の、limit 以下の恒星 (5.3, 6.3)
  readonly segments: readonly { x1: number; y1: number; x2: number; y2: number }[]; // 両端が地平線の上の線分 (6.5, 6.7)
  readonly bodies: readonly { id: BodyId; x: number; y: number; azimuthDeg: number }[]; // 地平線の上の天体 (7.1)
  readonly cardinals: readonly { direction: 'n' | 'e' | 's' | 'w'; text: string; x: number; y: number }[]; // 方位の文字（名前の障害物にもする）(5.2)
  readonly labels: readonly PlacedLabel[];                                        // 天体、恒星（明るい順）、星座の順で配置 (9.3)
  /** 代替テキストに使う、地平線の上の全員（置けなかった名前も含む、9.2） */
  readonly visible: { readonly bodies: readonly SkyBody[]; readonly namedStars: readonly { hr: number; azimuthDeg: number }[]; readonly constellations: readonly ConstellationId[] };
}
export function buildScene(input: SceneInput): SkyScene;
```
- 純粋で決定的（11.4）。星座の名前の位置は、`labelAnchors` のうち地平線の上のもの（蛇座は 2 つのうち上のもの、両方なら 1 つ目）
- 性能：6.5 等で 8,404 個の変換、88 星座の線分、約 120 個の名前の配置。`scene.test.ts` で予算（下の Performance & Scalability）を確かめる

#### Describe
```typescript
export function describeSky(scene: SkyScene, context: { readonly dateTime: string; readonly placeLabel: string; readonly t: Translate }): string;   // 10.1–10.4, 8.3
export function captionOf(context: { readonly dateTime: string; readonly placeLabel: string; readonly t: Translate }): string;                     // 5.5（sky.caption）
export function placeLabelOf(conditions: ChartConditions, t: Translate): string;                                                                    // 3.6, 4.5
```
- 文型は既存の `sky.describe.*`。恒星は明るい順、方位は `sky.compass.*`。昼間は最後に `sky.daytime-note`
- `placeLabelOf`：プリセットと URL の名前は `sky.place.named` で「名前（北緯 35.69°、東経 139.69°）」、それ以外は「北緯 35.69°、東経 139.69°」の形（`sky.place.coordinates`、南緯と西経を含む）。緯度経度は小数 2 桁

#### StarChartPage（`app/star-chart/page.tsx`）
- `searchParams` を `parseConditions` で読み、`loadSky` で初期の空を読み込み（失敗は `LoadResult` のまま渡す）、`StarChart` に `initial`（条件、空、`invalid`）を渡す。認証を見ない（1.3）
- 見出し「星図」と、題名（既存の `screen.star-chart.title`）

#### StarChart（Client）

| Field | Detail |
|-------|--------|
| Intent | 条件の状態を持ち、URL を更新し、空を取り直し、入力の区画と全天図の区画を並べる |
| Requirements | 1.2, 1.6, 2.2, 2.5, 3.5, 4.3, 4.4, 11.3, 13.4, 14.1–14.3 |

**Contracts**: State [x]

##### State Management
- State model：`conditions: ChartConditions`、`sky: { status: 'loading' } | { status: 'ready'; data: SkyResponse } | { status: 'error'; messageKey: MessageKey }`、`invalidFromUrl: readonly ConditionField[]`
- 開いたとき（初回の描画の後）に、初期の条件を `toSearchParams` で URL に書き込む（`replaceState`）。URL に指定がなくても、言語の切り替え（`router.refresh()`）で同じ日時と地点が届く（1.6）
- 確定（フォームの submit、プリセットの選択、現在地の取得の成功）のうち、日時か地点が変わるものは `fetchSky` を呼び、**成功してから** `conditions`、`sky`、URL（`replaceState`、4.3）を替える。失敗したら条件、URL、前の全天図を残し、全天図の区画の上にエラーを出す（2.5, 14.2）。取り直しの間は前の全天図の上に読み込み中を出す（13.4）
- 限界等級だけの変更は取り直さず、すぐに `conditions` と URL を替える（6.3）
- 取り直しの途中の新しい確定は、古い要求を `AbortController` で止める
- 初期の読み込み（Server）が失敗したときは、全天図の代わりに `LoadError` を出す。取り直しの失敗は上のとおり前の全天図を残す。どちらも入力の区画は操作できるままにする（14.1, 14.2）
- `sky` の状態は `{ status: 'ready'; data; refreshing: boolean; error?: MessageKey } | { status: 'error'; messageKey }` にする（前の図を残したままのエラーと読み込み中を表せる形）
- `accuracy.verified` が false なら全天図の近くに `sky.accuracy-unverified` を出す（11.3）
- URL の値を使わなかった項目があれば、入力の区画の上に `screen.star-chart.url-invalid` を出す（4.4）

#### ConditionsForm（Client）
- 日時は `<input type="datetime-local" step="60">`（2.1。ヒントは既存の `screen.star-chart.datetime-hint`）。緯度と経度は `inputmode="decimal"` の文字の欄。プリセットは `<select>`（47 地点と「指定なし」）。現在地はボタン。限界等級は `<select>`（4 等、5 等、6.5 等）
- 確定は「この条件で描く」のボタン（フォームの submit）。プリセットと限界等級は選ぶとすぐ確定する
- 検証の誤りは欄ごとに `aria-describedby` で結び、`aria-invalid` を付ける（2.4, 3.7）
- 現在地：`navigator.geolocation.getCurrentPosition`（高精度を求めない、10 秒で打ち切る）。成功は `roundCoordinate` して `place: coordinates` で確定。拒否、取得の失敗、打ち切り、API がないときは `screen.star-chart.geolocation-failed` を出し、地点を変えない（3.8）。得た値は丸めた後の値しか状態、URL、API に渡さない（3.4）

#### SkyView（Client、`next/dynamic` の `ssr: false`）
- 入力：`sky: SkySnapshot`、`limit`、`placeLabel`、`dateTime`（表示用の書式済み）。`loadStarCatalog` を 1 度だけ呼ぶ（読み込み中は `sky.loading`、失敗は `LoadError` の `error.fetch`、13.4, 14.1）
- 描画：正方形の枠に、下から Canvas（空の円、星座線、恒星）と SVG（地平線の円、方位の文字、天体の印、名前）を重ねる。天体と名前は恒星と線より手前（7.3）
- 色はトークンを `getComputedStyle` で読む（Canvas に CSS が効かないため、5.6）。空 `--color-bg`、恒星 `--color-text`、星座線 `--color-border`、地平線 `--color-border-strong`、太陽 `--color-event-sun`、月 `--color-event-moon`、惑星 `--color-event-planet`。`<html data-theme>` の変化（MutationObserver）と `prefers-color-scheme` の変化で描き直す
- 昼間（8.1, 8.2）：恒星、星座線、恒星と星座の名前は、夜と同じ色のまま不透明度 `DAYTIME_OPACITY`（0.45、SkyView の定数）で描く（Canvas は `globalAlpha`、SVG は名前のまとまりの `opacity`）。太陽、月、惑星と方位の文字は淡くしない。2026-12-16 に利用者の判断で決めた（`--color-text-muted` に替える案は、両テーマとも星座線が夜より濃くなり 8.1 に合わないため。トークンの正本 `tokens.css` はモック集と 1 バイトずつ一致させるので、不透明度のトークンは足さない）
- 大きさ：枠の幅に合わせ、`ResizeObserver` で描き直す。Canvas は `devicePixelRatio` を掛けた解像度（13.3）
- 読み上げ：枠に `role="img"` と `aria-label={describeSky(...)}`。Canvas と SVG は `aria-hidden`（10.1）。図の下に `<figcaption>`（5.5）と、昼間なら注記（8.3）
- 名前の文字は SVG の `<text>`（E2E で確かめられる）。星座名は `--color-text-muted` と小さい字（6.6）

#### AttributionSections
- `star-chart` の章の entries（6 件）：
  1. Yale Bright Star Catalogue, 5th Revised Ed. — Hoffleit & Warren (1991), Yale University Observatory（配布：Harvard CfA TDC）。license `Citation: Hoffleit & Warren (1991)`
  2. d3-celestial のデータ（星座線、名前の位置） — license `BSD-3-Clause, Copyright (c) 2015, Olaf Frohn`
  3. IAU WGSN の恒星の名前の一覧 — license `IAU`（英語の恒星の名前）
  4. 国立天文台 暦計算室「星座の一覧」— license `(C) 国立天文台`（星座の和名）
  5. 国土地理院「地理院地図」— license `公共データ利用規約 第1.0版`（47 地点の緯度経度。加工した旨を注記）
  6. JPL Horizons — license `NASA/JPL`（位置の照合に使った資料）
- 注記 `attribution.star-chart.note`：天体の位置は「天文」の章の天文計算（astronomy-engine）で求めること、星座線は d3-celestial の作者が整えた線であること、47 地点は地理院地図で読み取って加工したこと、恒星の和名は慣用の表記であること
- 要件 12.6：CC BY-SA などの継承の義務のあるデータ（Wikipedia 由来の d3-celestial の `ja`、Stellarium の skyculture）は使わない。使うデータを足すときの確認の手順を `packages/star-catalog/README.md` に書く

## Data Models

### Domain Model
- 値オブジェクト：`ChartConditions`（Web の状態と URL）、`SkySnapshot`（ある時刻・地点の天体）、`StarCatalog`（不変の星表）
- 不変条件：星表は時刻と地点によらない（J2000）。時刻と地点に依存するものは `SkySnapshot` だけで、ブラウザは星表に行列を掛けるだけ
- DB は使わない。保存するものはない

### Data Contracts & Integration
- `GET /api/astronomy/sky` の応答は SkyRoute の `SkyResponse`（JSON、数値は丸めない）
- `data/stars.json`：`readonly [hr: number, x: number, y: number, z: number, vmag: number, named: 0 | 1][]`。`data/constellations.json`：`{ id, segments: [[x,y,z],[x,y,z]][], labelAnchors: [x,y,z][] }[]`。`loadStarCatalog` が `StarCatalog` に組み立てる

### 文言のキー（本 spec が足すもの、ja と en）
- `constellation.{id}`（88 個）：ja は国立天文台 暦計算室の一覧の和名（例「オリオン座」）、en は IAU の名前（例 "Orion"）
- `star.hr{hr}`（`NAMED_STAR_HRS` の 23 個）：ja は慣用のカタカナ（例「シリウス」、HR 5460 は「トリマン」）、en は IAU WGSN の名前（例 "Sirius"、"Toliman"）
- `place.capital.{01..47}`：47 地点の名前
- `screen.star-chart.*`：`latitude`、`longitude`、`coordinates-hint`、`preset`、`preset-none`、`current-location`、`geolocation-failed`、`limit`、`limit.4`、`limit.5`、`limit.6-5`、`submit`、`url-invalid`、`invalid-datetime`、`invalid-latitude`、`invalid-longitude`。`place-hint` は「緯度と経度を 10 進の度で指定します。」に直し、`fixed-sample` は消す（1.4）
- `sky.*`：`loading`、`accuracy-unverified`（「この年の天体の位置は、精度を確かめていません。」）、`place.coordinates`（北緯・南緯、東経・西経の 4 通り）、`place.named`（「{name}（{coordinates}）」。プリセットと URL の名前の地点の表示。`coordinates` は `place.coordinates` の文。2026-12-16 に 4.5 の前に足した）
- `attribution.star-chart.*`：6 件の名前と提供元、注記。`screen.attribution.star-chart.body` の「パブリックドメイン」を直す

## Error Handling

### Error Strategy
- 入力の誤りは送る前に Web で止め、欄の近くに出す（2.4, 3.7）。API の検証は最後の守り
- 取得の失敗は全天図の区画だけに出し、ページ全体を `error.tsx` にしない。入力の区画は使えるままにする（14.2）

### Error Categories and Responses
| 状況 | 表示 | 要件 |
|---|---|---|
| 日時、緯度、経度の入力の誤り | 欄ごとの文言、描き直さない | 2.4, 3.7 |
| URL の値の誤り | 既定値で描き、`url-invalid` を出す | 4.4 |
| 現在地の拒否、取得の失敗 | `geolocation-failed`、地点を変えない | 3.8 |
| API の 400 `error.astro-not-computable` | 前の全天図と URL を残し、計算できない日時である旨を出す | 2.5 |
| API の 400 `error.validation` | 入力を直すよう案内 | 2.4 |
| API の 429 | `error.rate-limited` | 14.3 |
| API の 500、通信の失敗、星表の読み込みの失敗 | `LoadError`（`role="alert"`） | 14.1 |

### Monitoring
- API は既存の要求のログ（020）に任せる。Web の星表の読み込みの失敗は `LoadError` に落とす。Canvas の 2D の文脈が得られないときは恒星と線を描かず（SVG の地平線、方位、天体、名前と代替テキストは出す）、描画の例外を受ける境界は置かない（実装で決めた。2026-12-16 の検証で確認）。E2E はコンソールの警告とエラーを失敗にする

## Testing Strategy

### Unit Tests（star-catalog の scripts）
- `parse-bsc.test.ts`：シリウス（HR 2491）の行から赤経 06h45m08.9s、赤緯 −16°42′58″、V −1.46 を読む。B1900 の列を読まない。位置のない 14 行を捨てる
- `catalog-builder.test.ts`：`sources/` から作った結果が `data/` と同じバイト列（12.3）。星の数 8,404（V 6.5 より暗い恒星を除く）、等級の昇順、`named` が V < 1.5 と北極星。星座 88 個、各線分の両端が単位ベクトル。ネットワークに出ない（12.4）

### Unit Tests（astro-core）
- `sky.test.ts`：9 天体が固定の順、方位が [0, 360)、行列が `RotateVector` と一致、地点が範囲の外で `invalid-input`。日の出の 1 分前は昼間でなく 1 分後は昼間（030 の `findRiseSet` の時刻と整合、8.1）
- `sky.horizons.test.ts`：Horizons の fixture と 0.5 度以内（11.2、AstroSky の Validation）

### Unit Tests（Web の純粋な関数）
- `conditions.test.ts`：既定値（東京、今の分、5 等）。URL の往復（`toSearchParams` → `parseConditions` で同じ条件）。`lat=91`、`at=2026-13-01T00:00`、`mag=3` を既定値に置き換えて `invalid` に挙げる。`preset` があれば `lat`／`lon` を無視。`name` が 40 文字を超えると捨てる。丸め
- `sky-math.test.ts`：天頂が中心、高度 0 が半径 R、方位 0 が上、90 が左。`compass8` の境界
- `label-layout.test.ts`：重なる 2 つ目は別の候補に移る。置けないものは返さない。同じ入力で同じ結果
- `scene.test.ts`：地平線の下の恒星、線分、天体を除く。限界等級で数が変わる。昼間の印。名前の順。6.5 等で予算以内（13.1。`perf 13.1` の名前で `test:perf` に入る）
- `describe.test.ts`：日時、地点、天体と方位、恒星の明るい順、星座、昼間の注記（10.1–10.4, 8.3）。置けなかった名前も含む（9.2）
- `names.test.ts`：星表のすべての星座と名前を付ける恒星、47 地点に、ja と en のキーがある（1.5）

### API Tests（`astronomy-events.test.ts` に足す）
- 東京の既知の日時で 200、天体 9 つ、行列の 9 要素、`accuracy.verified`。`at` が日本時間として読まれる（`2026-11-16T20:00` → `2026-11-16T11:00:00Z`、2.3）
- `lat=100`、`at=2026-02-30T00:00` で `bad_request` と `fields`。計算できない日時で `error.astro-not-computable`
- 未ログインで 200（1.3）。応答が 200 ms 以内（13.1）

### Component Tests（`*.test.tsx`、jsdom）
- `ConditionsForm.test.tsx`：誤りの欄に `aria-invalid` と文言。プリセットの選択で緯度経度が入る。現在地の成功で丸めた値、拒否で `geolocation-failed` と地点そのまま（`navigator.geolocation` を差し替える）
- `StarChart.test.tsx`：開いたときに初期の条件が URL に入る。確定で `fetchSky` の引数、成功後に `replaceState` の URL。`error.astro-not-computable` で URL と前の図が残る。限界等級だけの変更で `fetchSky` を呼ばない。429 で `error.rate-limited`、失敗でも入力が使える。`verified: false` で注記
- `SkyView.test.tsx`：星表の読み込み中の表示、失敗で `LoadError`。`role="img"` の `aria-label` が `describeSky` の結果。昼間の注記（Canvas は jsdom の代わりの空の実装にする）

### E2E Tests（`e2e/star-chart.spec.ts`）
- URL なしで開くと東京と今の日時が入り、全天図の `role="img"` と方位の文字が出る（1.1）
- `?at=2026-11-16T20:00&lat=35.6895&lon=139.6917` で開き、代替テキストに、その時刻に地平線の上にある天体（実装のときに API の応答で確かめ、期待値として書く）が入る。日時を 12:00 に変えると昼間の注記が出て、URL が変わる（2.2, 4.3, 8.3）
- プリセットで「北海道」を選ぶと地点の表示と URL が変わる（3.2）。限界等級を 6.5 等にすると、要求なしで描き直す（6.3）
- URL なしで開いてから言語を英語に切り替えても、日時と地点が変わらず、方位と天体の名前が英語になる（1.6）
- 360〜1920px、日英、ライトとダークではみ出さない（既存の `layout-checks.ts`、13.2）。コンソールの警告なし

## Security Considerations
- 現在地は小数第 2 位に丸めてから使い、サーバに保存しない（3.4）。API の要求のログは `path` だけで検索の引数を残さない（020 の `http/logger.ts` で確認済み）。`sky` の窓口で引数をログに書かない
- URL の `name` は 40 文字までの文字として表示するだけ（React が逃がす）。リンクや HTML にしない

## Performance & Scalability
- 予算（13.1、確定から描き終わりまで 1 秒）：API 200 ms 以内、星表の読み込みは最初の 1 度だけ（gzip 150 KB 前後）、`buildScene` と描画で 300 ms 以内（中位のスマートフォンを想定）
- 性能のテストは既存の `PERF_SKIP` で飛ばせるようにするが、共通の `PERF_BUDGET_MS`（CI では 030 と 040 の要件の 3 秒）は使わない。星図の予算はテストの中の定数（API 200 ms、`buildScene` 300 ms）にする。要件の 1 秒の中の内訳なので、3 秒に緩めない
- 星表は等級の昇順なので、限界等級は先頭から切り出すだけ。Canvas は 1 回の `fill` を等級ごとにまとめる
