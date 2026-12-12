# Design Document: astronomy-events

## Overview
**Purpose**: 日本在住の利用者に、惑星現象、月の満ち欠けと軌道上の現象、日月の出没を、日本時間で一か所にまとめて見せる。あわせて、暦（040）、星図（050）、投稿の地点の情報（080）が使う天文計算を、共有パッケージ `@menehune/astro-core` として提供する。

**Users**: 未ログインを含むすべての利用者が「天文現象」の画面（`/astro-events`）を使う。トップと日の詳細を作る spec の開発者は、本 spec の部品をそれぞれの画面に置く。040、050、080 の開発者は astro-core の計算を使う。

**Impact**: platform-foundation の準備中のページ `/astro-events` を本物の画面に置き換え、API に `/api/astronomy/*` を足し、出典表示のページの「天文」の章を埋める。DB の構造は変えない。

### Goals
- 8 種類の天文現象と日月の出没を、国立天文台の定義と値に合わせて計算する（要件 1〜5、10）
- 期間と種類で絞り込める一覧の画面と、トップと日の詳細に置く部品を作る（要件 6、7）
- 計算の結果を API と共有パッケージの両方から、型の付いた契約で提供する（要件 5、8）
- 時刻の精度と、照合で確かめた範囲を利用者に示す（要件 9）

### Non-Goals
- 暦注（六曜、旧暦、月齢、二十四節気、七十二候、雑節、祝日）の算出（040）
- トップと日の詳細のページの組み立て（040 と、トップを作る spec）
- 星図の描画と、天体の位置の API（050 が astro-core を使って足す）
- 利用者ごとの地点の設定（当面は東京に固定）
- 星食、日食・月食、流星群、彗星、小惑星
- 計算の結果の保存（DB、事前計算）

## Boundary Commitments

### This Spec Owns
- 共有パッケージ `packages/astro-core`（`@menehune/astro-core`）。天文現象の探索、日月の出没、太陽黄経と朔の探索、時刻と日付の扱い、計算の失敗の型
- 天文の契約 `@menehune/astro-core/contract`（天体、現象の種類と名前、現象と出没の型、東京の地点、照合で確かめた年の範囲）。計算ライブラリを含まない
- API の窓口 `GET /api/astronomy/events` と `GET /api/astronomy/rise-set`（`apps/api/src/routes/astronomy-events.ts`）
- 「天文現象」の画面 `/astro-events` と、Web の部品 `apps/web/src/features/astronomy-events/`（直近の天文現象、日月の出没と 0〜24 時の図、その日の天文現象、精度の注記）
- 国立天文台の資料の fixture と、その取り込みのスクリプト、照合のテスト
- 文言のキー：`astro.*`（本 spec が足すもの）、`event-list.*`、`error.astro-*`、出典表示の天文の章のキー
- 出典表示のページの `astronomy` の章の中身（`content/attribution.ts` の 1 つの章）

### Out of Boundary
- 暦注の計算と、日の詳細・月のカレンダーの画面（040）。本 spec は 040 のために、太陽黄経と朔の探索を提供するだけ
- トップのページの組み立てと、トップ・日の詳細へ部品を置くこと。本 spec は `app/page.tsx` を変えない
- 星図の描画、恒星のデータ、天体の位置を返す API（050）
- 投稿の地点の日月の出没を投稿に添えること、地図（080）。本 spec は任意の地点とタイムゾーンでの出没の計算と API を提供するだけ
- 利用者の地点の設定（auth-users など）
- 共通レイアウト、言語、日時の書式、エラーの形、利用回数の制限、出典表示のページの枠（020 のものを使い、作り直さない）

### Allowed Dependencies
- `packages/astro-core` → `astronomy-engine@2.1.19` だけ。ワークスペースのほかのパッケージと `apps/*` には依存しない。サーバとブラウザで同じに動くよう（5.3）、`src/` では `node:*` の import と Node 固有のグローバル（`process`、`Buffer`）を使わない（ESLint で禁止。`scripts/` は対象外）
- `apps/api` → `@menehune/astro-core`（本体）、`@menehune/shared`、`@menehune/i18n`（型だけ）
- `apps/web` → `@menehune/astro-core/contract`（型と定数）だけ。`@menehune/astro-core`（本体）は import しない。計算の結果は API から得る
- 020 の共通部分：`createApp` の `.route()` のチェーン、`validationHook`、`ApiError`、`errorBody`、利用回数の制限、`getServerApiClient`／`getBrowserApiClient`、`readApiErrorMessageKey`、`getT`／`useT`、`getFormatDate`／`useFormatDate`、`content/attribution.ts`、トークン
- 依存の向き：`astro-core/contract` → `astro-core`（計算）→ `apps/api`（窓口）→ `apps/web`（型付きのクライアント経由）→ Web の部品 → 画面。逆向きは禁止

### Revalidation Triggers
- `@menehune/astro-core` の関数の引数と戻り値の形の変更 → 040、050、080
- `@menehune/astro-core/contract` の型（`AstroEvent`、`RiseSetDay`、`BodyId`、`AstroEventKind`、`AstroEventType`）の変更 → 040、050、080 と Web の部品
- API の窓口の入力と応答の形の変更 → Web の部品と、部品を置く 040・トップの spec
- 部品の props（`UpcomingEvents`、`RiseSetSection`、`DayEventsSection`）の変更 → 040 とトップの spec
- 出没の定義（大気差、太陽の上縁と月の中心）や時刻の丸めの変更 → 040（日の詳細）、080（投稿の地点の出没）
- 太陽黄経と朔の探索の定義の変更 → 040（二十四節気、七十二候、雑節、旧暦）
- 東京の地点、照合で確かめた年の範囲の変更 → 040、トップの spec
- astronomy-engine の版の変更 → 照合のテストのやり直し（要件 10.6）と 040、050

## Architecture

### Existing Architecture Analysis
- 020 で、API（Hono、`/api` の下の `.route()` のチェーン）、Web（Next.js 16 の App Router、型付きのクライアント）、共有パッケージ（ビルドせず `src/*.ts` を公開）、文言の辞書、E2E（Compose の中の Playwright）ができている
- `/astro-events` は準備中のページで、メインメニューの項目（`nav-items.ts`）はすでにある
- 既存の文言のキー（`astro.kind.*`、`astro.event.*`、`astro.riseset.*`、`astro.body.*`、`event-list.*`、`almanac.riseset-none`、`almanac.riseset-chart.describe`、`empty.events`、`screen.astro-events.*`）はモック集から移したもので、本 spec はこれを使い、足りないものだけを足す
- DB には触れない

### Architecture Pattern & Boundary Map

```mermaid
graph TB
    subgraph Packages
        Contract[astro-core contract]
        Core[astro-core]
        Engine[astronomy-engine]
    end
    subgraph Api
        Route[astronomy events route]
    end
    subgraph Web
        Loaders[server loaders]
        Page[astro events page]
        Parts[feature components]
        ClientList[event list client]
    end
    Downstream[almanac calendar and top spec]
    Later[star chart and post location]

    Core --> Contract
    Core --> Engine
    Route --> Core
    Loaders --> Route
    ClientList --> Route
    Page --> Loaders
    Page --> Parts
    Parts --> ClientList
    Parts --> Contract
    Downstream --> Parts
    Downstream --> Core
    Later --> Core
```

**Architecture Integration**:
- Selected pattern: 計算は共有パッケージの純粋な関数、提供は API、表示は Web（research.md の案 A）。Web は API を呼ぶだけで、計算ライブラリを Client の束に入れない
- Domain/feature boundaries: 計算（astro-core）、窓口（API のルート）、表示（Web の部品）の 3 つ。040 とトップの spec は部品と astro-core を使うだけで、本 spec のファイルを変えない
- Existing patterns preserved: 020 の `.route()` のチェーン、zod の検証と `validationHook`、エラーの共通の形、型付きのクライアント、`features/{spec}/`、トークンだけの CSS、辞書の正本
- New components rationale: 計算を 1 か所にまとめるため astro-core を、Web の束に計算を入れないため contract のサブパスを足す
- Steering compliance: 天文計算はライブラリを使い国立天文台と照合する（product.md）。時刻は日本時間・24 時間表記（tech.md）。依存の版は固定する

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| 計算 | astronomy-engine 2.1.19（MIT） | 天体の位置と、月相・近地点・太陽黄経などの探索 | 新しい依存。`packages/astro-core` だけが持つ。2023-12-14 公開で、これより新しい版はない |
| Backend | Hono 4、zod 4、@hono/zod-validator 0.9.1（既存） | `/api/astronomy/*` の窓口と入力の検証 | 変更なし |
| Frontend | Next.js 16、React 19（既存） | 一覧の画面と部品 | 変更なし |
| 検査 | Vitest 5、Playwright 1.65（既存） | 単体、照合、窓口、画面 | 変更なし |

## File Structure Plan

### Directory Structure
```
packages/astro-core/                    # 新規。@menehune/astro-core
├── package.json                        # exports: "." → src/index.ts、"./contract" → src/contract.ts。依存は astronomy-engine 2.1.19 だけ
├── tsconfig.json                       # ../../tsconfig.base.json を継ぐ
├── README.md                           # 公開する関数、定義（国立天文台との対応）、fixture の更新の手順
├── src/
│   ├── contract.ts                     # 型と定数だけ（astronomy-engine を import しない）：BodyId、AstroEventKind、AstroEventType、AstroEvent、RiseSetDay、Observer、UtcWindow、ASTRO_EVENT_KINDS、PLANETS、TOKYO_OBSERVER、VERIFIED_YEAR_RANGE
│   ├── result.ts                       # AstroResult<T>（成功か AstroError の判別共用体）と、文字列の例外を包む attempt()
│   ├── time.ts                         # 日付の検証、タイムゾーンの日の始まりと終わり（Intl で計算）、分への丸め、日本時間の日付
│   ├── search.ts                       # 汎用の探索：粗い走査と astronomy-engine の Search で、極値と 0 を横切る点を求める
│   ├── moon.ts                         # 朔弦望、近地点と遠地点、最北と最南
│   ├── planets.ts                      # 合、衝、外合と内合、最大離角、留
│   ├── approaches.ts                   # 月と惑星、惑星どうしの接近
│   ├── sun.ts                          # 太陽黄経の探索、朔の一覧（040 向け）
│   ├── rise-set.ts                     # 日月の出没（国立天文台の定義）と、日の始まりに地平線の上にあるか
│   ├── events.ts                       # findEvents：期間と種類から各探索を呼び、時刻の順に並べる
│   ├── index.ts                        # 公開する関数と型を書き出す
│   └── *.test.ts                       # 各ファイルの単体テスト（隣に置く）
├── fixtures/naoj/
│   ├── {year}.json                     # 国立天文台の値（年ごと。朔弦望、二至二分、天象、東京の出没）。各項目に出典の URL
│   └── README.md                       # 出典、利用条件、取り込みの日付
├── scripts/
│   ├── check-verified-range.ts         # 照合で確かめた範囲の終わりが近いときの警告（pnpm check から呼ぶ。失敗にしない）
│   ├── fetch-naoj-fixtures.ts          # 手で実行する取り込み（Shift_JIS、EUC-JP を読み、JSON に直す）。テストからは呼ばない
│   └── naoj-parse.ts                   # 取り込みのページの解析（純粋な関数。単体テストあり）
└── src/naoj.test.ts                    # 照合のテスト（要件 10）。fixture の年ごとに誤差を確かめる

apps/api/src/routes/
├── astronomy-events.ts                 # astronomyEventsRoute()：/events と /rise-set。入力の検証、astro-core の呼び出し、丸め、応答の形
├── astronomy-events.test.ts            # app.request() での窓口の単体テスト（DB なし）
└── astronomy-schemas.ts                # zod の入力のスキーマ（期間、種類、日付、緯度経度、タイムゾーン）

apps/web/src/features/astronomy-events/
├── load.ts                             # サーバの読み込み：loadEvents()、loadRiseSet()。結果は LoadResult（データか文言のキー）
├── dates.ts                            # 日本時間の今日、今月の範囲、2 週間後、日数の数え方（relativeDays）、期間の検証（validatePeriod）
├── event-text.ts                       # 現象の名前の文言のキーと引数（eventTitle）、行の色の区分（eventTone）
├── EventList.tsx                       # Client：絞り込み、件数、一覧、空、エラー。絞り込みでブラウザ用のクライアントを呼ぶ
├── EventList.module.css                # 絞り込み、件数、一覧の枠、空
├── EventItem.tsx                       # 1 行（日時、過去の印、日数、種類のアイコンと名前、現象の名前）
├── EventItem.module.css                # 1 行の見た目（DayEvents も使う）
├── EventKindIcon.tsx                   # 8 種類のアイコン（装飾、aria-hidden）
├── RiseSetTimes.tsx                    # 4 行の時刻（起こらない行を含む）
├── RiseSetChart.tsx                    # 0〜24 時の図（role="img"）
├── RiseSet.module.css
├── DayEvents.tsx                       # その日の天文現象（空なら何も描かない）
├── AccuracyNote.tsx                    # 照合で確かめた範囲の外の注記（要件 9.2）
├── LoadError.tsx                       # 取得の失敗の警告（role="alert"）
├── UpcomingEvents.tsx                  # 置くための部品：今日から 2 週間後の一覧（絞り込みは閉じる）
├── RiseSetSection.tsx                  # 置くための部品：日付の出没（東京）、図の有無
├── DayEventsSection.tsx                # 置くための部品：日付の天文現象
├── index.ts                            # 置くための部品と型だけを書き出す（040 とトップの spec の入口）
└── *.test.tsx / *.test.ts              # 部品と関数の単体テスト

e2e/
└── astro-events.spec.ts                # 一覧の画面（既定の今月、絞り込み、過去の印と日数、空、エラーの表示、日英）
```

### Modified Files
- `apps/api/src/app.ts` — `.route('/astronomy', astronomyEventsRoute({ logger: deps.logger }))` をチェーンに足す
- `apps/api/package.json`、`apps/web/package.json` — `"@menehune/astro-core": "workspace:*"` を足す
- `pnpm-lock.yaml` — astronomy-engine 2.1.19 と astro-core を足す（コンテナの中の pnpm で更新する）
- `eslint.config.mjs` — `packages/astro-core/**` の規則（`APPS_BY_PATH` と、ワークスペースのパッケージへの依存の禁止）と、`apps/web/**` から `@menehune/astro-core`（本体）の import の禁止（`/contract` は可）。冒頭の依存の向きのコメントも直す
- `eslint.config.test.ts` — 上の規則のテスト
- `vitest.config.ts` — 変更しない（glob で `packages/astro-core/**/*.test.ts` を拾う）。拾わなければ unit のプロジェクトの include に足す
- `apps/web/src/app/astro-events/page.tsx` — 準備中のページを本物の画面に置き換える
- `apps/web/src/content/attribution.ts` — `astronomy` の章に astronomy-engine と国立天文台の 2 件を足し、`AttributionSection` に任意の `noteKey` を足す
- `apps/web/src/components/legal/AttributionView.tsx`（とテスト）— 章に `noteKey` があれば章の末尾に注記を出す（020 の部品への小さな追加。ほかの章の表示は変わらない）
- `apps/web/src/components/shell/Pages.test.tsx` — `PENDING_ROUTES` から `/astro-events` を外す
- `e2e/layout.spec.ts` — `PENDING` から `/astro-events` を外す
- `e2e/preferences.spec.ts` — `/astro-events` を準備中として確かめている所を、画面の題名で確かめる形に直す
- `e2e/overflow.spec.ts` — `PAGES` に `{ name: 'astro-events', path: '/astro-events' }` を足す
- `packages/i18n/messages/ja.json`、`en.json` — 足すキー（「Data Contracts」の文言の表）
- `docs/development.md` — 「共有パッケージ」の例に astro-core を足し、fixture の更新の手順へのリンクを置く
- `.kiro/steering/tech.md`、`structure.md` — astro-core の版と依存の向き（実装の最後に steering を直す）

## System Flows

### 一覧の画面を開き、絞り込む

```mermaid
sequenceDiagram
    participant User
    participant Page as AstroEventsPage
    participant List as EventList
    participant Api as AstronomyRoute
    participant Core as AstroCore
    User->>Page: open astro events
    Page->>Api: GET events this month
    Api->>Core: findEvents
    Core-->>Api: events
    Api-->>Page: events and accuracy
    Page->>List: initial events and today
    User->>List: change period or kinds
    List->>List: validatePeriod
    List->>Api: GET events with filters
    Api->>Core: findEvents
    Api-->>List: events or error body
    List-->>User: list count or message
```

- 期間の検証（1 年以内、開始日が終了日以前）は、Web で送る前に確かめ（要件 6.4）、API でも同じ規則で確かめる（要件 8.3）
- 最初の一覧はサーバで読み込んで HTML に入れる。読み込みに失敗したら、一覧の場所に警告を出す（要件 11.1）。絞り込みでの失敗は、それまでの一覧を消して警告を出す
- 絞り込みの要求が重なったら、最後の要求の結果だけを表示する（前の要求は `AbortController` で止める）

### 現象の探索（astro-core）

```mermaid
graph TB
    Input[period and kinds] --> Validate[validate dates]
    Validate --> Window[UTC window from JST dates]
    Window --> Moon[moon searches]
    Window --> Planets[planet searches]
    Window --> Approaches[approach searches]
    Moon --> Merge[merge and sort]
    Planets --> Merge
    Approaches --> Merge
    Merge --> Output[events in UTC]
```

- astro-core は UTC の窓（開始の時刻を含み、終わりの時刻を含まない）を受け取り、秒以下まで求める。日本時間の日付から窓を作り、分に丸めて日付を決めるのは API（research.md「時刻は API で分に丸める」）
- 窓の端の近くの現象を落とさないため、各探索は窓の前後を 1 日ずつ広げて探し、丸めたあとの時刻で窓に入るものだけを API が残す

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1 | 朔・上弦・望・下弦 | MoonSearch | `findEvents`（`moon-phase`） | 現象の探索 |
| 1.2 | 近地点・遠地点 | MoonSearch | `findEvents`（`moon-apsis`） | 現象の探索 |
| 1.3 | 最北・最南 | MoonSearch、SearchKit | `findEvents`（`moon-declination`） | 現象の探索 |
| 1.4 | UTC で計算、表示で変換 | ZonedTime、AstronomyRoute、Web の部品 | `AstroEvent.at`（UTC）、`formatDate` | — |
| 2.1 | 外惑星の合と衝 | PlanetSearch | `findEvents`（`planet-conjunction`、`planet-opposition`） | 現象の探索 |
| 2.2 | 水星・金星の外合・内合 | PlanetSearch | `findEvents`（`planet-conjunction`） | 現象の探索 |
| 2.3 | 最大離角 | PlanetSearch | `findEvents`（`planet-elongation`） | 現象の探索 |
| 2.4 | 留（逆行へ・順行へ） | PlanetSearch、SearchKit | `findEvents`（`planet-station`） | 現象の探索 |
| 2.5 | 対象の 7 惑星 | AstroContract | `PLANETS` | — |
| 3.1 | 月と惑星の接近 5° | ApproachSearch | `findEvents`（`close-approach`） | 現象の探索 |
| 3.2 | 惑星どうしの接近 2° | ApproachSearch | 同上 | 現象の探索 |
| 3.3 | 接近の対象の惑星 | ApproachSearch、AstroContract | `PLANETS` | — |
| 4.1 | 日付・地点・タイムゾーンの出没 | RiseSetCalc、ZonedTime | `findRiseSet` | — |
| 4.2 | 国立天文台の定義 | RiseSetCalc | `findRiseSet` | — |
| 4.3 | 月の出・入りが起こらない | RiseSetCalc | `RiseSetDay`（`null`） | — |
| 4.4 | 日の出・入りが起こらない | RiseSetCalc | 同上 | — |
| 4.5 | 緯度経度の範囲の外 | RiseSetCalc、AstronomySchemas | `AstroError`（`invalid-input`） | — |
| 5.1 | 太陽黄経に達する日時 | SunSearch | `findSunLongitudeTimes` | — |
| 5.2 | 朔の日時 | SunSearch、MoonSearch | `findNewMoons` | — |
| 5.3 | サーバとブラウザで同じ結果 | astro-core 全体 | 純粋な関数、環境の API は `Intl` だけ | — |
| 6.1 | 開いたときに今月の全種類 | AstroEventsPage、WebDates | `monthRange` | 一覧の画面 |
| 6.2 | 行の内容 | EventItem、EventKindIcon、EventText | `eventTitle` | — |
| 6.3 | 読み込み直さずに更新 | EventList | `getBrowserApiClient` | 一覧の画面 |
| 6.4 | 期間の誤りの案内 | EventList、WebDates | `validatePeriod` | 一覧の画面 |
| 6.5 | 過去の印 | EventItem、WebDates | `relativeDays` | — |
| 6.6 | 今日からの日数 | EventItem、WebDates | `relativeDays` | — |
| 6.7 | 当てはまる現象がない | EventList | `empty.events` | — |
| 6.8 | 未ログインでも表示 | AstroEventsPage、AstronomyRoute | 認証なしの GET | — |
| 6.9 | 日英の文言 | すべての Web の部品 | `getT`、`useT` | — |
| 7.1 | 今日と直近の天文現象の部品 | UpcomingEvents、EventList | `UpcomingEventsProps` | — |
| 7.2 | 日月の出没の 4 行 | RiseSetSection、RiseSetTimes | `RiseSetSectionProps` | — |
| 7.3 | 0〜24 時の図 | RiseSetChart | `chart` の指定 | — |
| 7.4 | 東京を基準にする注記 | RiseSetSection | `TOKYO_OBSERVER`、`astro.riseset.basis-tokyo` | — |
| 7.5 | その日の天文現象 | DayEventsSection、DayEvents | `DayEventsSectionProps` | — |
| 7.6 | 現象がない日は何も出さない | DayEvents | `null` を返す | — |
| 8.1 | 現象の窓口 | AstronomyRoute | `GET /api/astronomy/events` | 一覧の画面 |
| 8.2 | 出没の窓口 | AstronomyRoute | `GET /api/astronomy/rise-set` | — |
| 8.3 | 入力の誤り | AstronomyRoute、AstronomySchemas | `bad_request` | — |
| 8.4 | 未ログインでも返す | AstronomyRoute | 認証なし | — |
| 8.5 | 1 年を 3 秒以内 | AstronomyRoute、astro-core | — | — |
| 9.1 | 年の範囲を制限しない | ZonedTime、AstronomySchemas | 4 桁の年（0001〜9999） | — |
| 9.2 | 確かめた範囲の外の注記 | AccuracyNote、AstronomyRoute、EventList、置くための部品 | `accuracy.verified`、`VERIFIED_YEAR_RANGE` | — |
| 9.3 | 計算できない日付 | AstroResult、AstronomyRoute | `AstroError`（`not-computable`）→ `bad_request` | — |
| 9.4 | 分の単位で表示 | AstronomyRoute、Web の部品 | 分に丸めた `at`、`formatDate` | — |
| 9.5 | 出典と精度の注記 | Attribution の章 | `content/attribution.ts` | — |
| 10.1 | 朔弦望 2 分 | NaojVerification | `fixtures/naoj/*.json` | — |
| 10.2 | 東京の出没 1 分 | NaojVerification | 同上 | — |
| 10.3 | 二至二分 2 分 | NaojVerification | 同上 | — |
| 10.4 | 近地点など 1 時間 | NaojVerification | 同上 | — |
| 10.5 | 留 1 日 | NaojVerification | 同上 | — |
| 10.6 | 版を変えたら照合 | NaojVerification、README | `pnpm test` | — |
| 11.1 | 取得の失敗の警告 | LoadError、EventList、各 Section | `LoadResult`、`readApiErrorMessageKey` | 一覧の画面 |
| 11.2 | 利用回数の制限 | EventList、各 Section | `error.rate-limited` | — |
| 11.3 | 入力の誤り | EventList | `error.validation` | — |

## Components and Interfaces

| Component | Domain/Layer | Intent | Req Coverage | Key Dependencies (P0/P1) | Contracts |
|-----------|--------------|--------|--------------|--------------------------|-----------|
| AstroContract | astro-core | 型と定数の正本 | 2.5, 3.3, 7.4, 9.2 | なし | State |
| AstroResult | astro-core | 計算の失敗を型にする | 4.5, 9.3 | なし | Service |
| ZonedTime | astro-core | 日付、タイムゾーン、丸め | 1.4, 4.1, 9.1 | Intl (P0) | Service |
| SearchKit | astro-core | 極値と 0 の探索 | 1.3, 2.4, 3.1, 3.2 | astronomy-engine (P0) | Service |
| MoonSearch | astro-core | 月の現象 | 1.1, 1.2, 1.3, 5.2 | astronomy-engine (P0) | Service |
| PlanetSearch | astro-core | 惑星現象 | 2.1–2.5 | astronomy-engine (P0), SearchKit (P0) | Service |
| ApproachSearch | astro-core | 接近 | 3.1–3.3 | SearchKit (P0) | Service |
| SunSearch | astro-core | 太陽黄経と朔 | 5.1, 5.2 | astronomy-engine (P0) | Service |
| RiseSetCalc | astro-core | 日月の出没 | 4.1–4.5 | astronomy-engine (P0), ZonedTime (P0) | Service |
| EventFinder | astro-core | 現象をまとめて並べる | 1.x, 2.x, 3.x, 8.5 | 各 Search (P0) | Service |
| NaojVerification | astro-core（テスト） | 国立天文台との照合 | 10.1–10.6, 9.2 | fixtures (P0) | Batch |
| AstronomyRoute | API | 窓口 | 8.1–8.5, 9.2–9.4, 6.8 | astro-core (P0), errors (P0) | API |
| WebLoaders | Web | サーバの読み込み | 6.1, 11.1 | getServerApiClient (P0) | Service |
| WebDates / EventText | Web | 日付と文言の純粋な関数 | 6.4–6.6, 6.2 | contract (P1) | Service |
| EventList | Web（Client） | 一覧と絞り込み | 6.1–6.7, 7.1, 11.x | getBrowserApiClient (P0) | State |
| EventItem、EventKindIcon | Web | 1 行の表示 | 6.2, 6.5, 6.6 | EventText (P1) | — |
| RiseSetTimes、RiseSetChart | Web | 出没の表示 | 7.2, 7.3 | useFormatDate (P1) | — |
| DayEvents | Web | その日の現象 | 7.5, 7.6 | EventItem (P1) | — |
| AccuracyNote、LoadError | Web | 注記と警告 | 9.2, 11.1 | — | — |
| UpcomingEvents、RiseSetSection、DayEventsSection | Web（置くための部品） | 040 とトップの spec の入口 | 7.1–7.6 | WebLoaders (P0) | State |
| AstroEventsPage | Web（ページ） | `/astro-events` | 6.1, 6.8, 6.9 | WebLoaders (P0), EventList (P0) | — |
| Attribution の章 | Web（content） | 出典と精度の注記 | 9.5 | content/attribution.ts (P0) | — |

### astro-core

#### AstroContract

| Field | Detail |
|-------|--------|
| Intent | 天文の型と定数の正本。計算ライブラリを含まず、Web からも読める |
| Requirements | 2.5, 3.3, 7.4, 9.2 |

**Responsibilities & Constraints**
- `src/contract.ts` だけに置き、astronomy-engine も `src/` のほかのファイルも import しない（ESLint でなく、ファイルの冒頭のコメントと単体テスト「contract は依存を持たない」で守る）
- 種類の順（`ASTRO_EVENT_KINDS`）は、絞り込みの並びと文言の並びの正本

**Contracts**: State [x]

```typescript
export type PlanetId = 'mercury' | 'venus' | 'mars' | 'jupiter' | 'saturn' | 'uranus' | 'neptune';
export type BodyId = 'sun' | 'moon' | PlanetId;
export const PLANETS: readonly PlanetId[];          // 水星から海王星の順 (2.5)
export const INNER_PLANETS: readonly ['mercury', 'venus'];
export const OUTER_PLANETS: readonly ['mars', 'jupiter', 'saturn', 'uranus', 'neptune'];

export type AstroEventKind =
  | 'moon-phase' | 'moon-apsis' | 'moon-declination'
  | 'planet-conjunction' | 'planet-opposition' | 'planet-elongation' | 'planet-station'
  | 'close-approach';
export const ASTRO_EVENT_KINDS: readonly AstroEventKind[]; // 上の順

export type AstroEventType =
  | 'new-moon' | 'first-quarter' | 'full-moon' | 'last-quarter'   // moon-phase
  | 'perigee' | 'apogee'                                          // moon-apsis
  | 'max-north' | 'max-south'                                     // moon-declination
  | 'conjunction' | 'superior-conjunction' | 'inferior-conjunction' // planet-conjunction
  | 'opposition'                                                  // planet-opposition
  | 'greatest-elongation-east' | 'greatest-elongation-west'       // planet-elongation
  | 'station-retrograde' | 'station-prograde'                     // planet-station
  | 'close-approach';                                             // close-approach

/** astro-core が返す現象。at は UTC の ISO 8601（秒以下を含む） */
export interface AstroEvent {
  readonly kind: AstroEventKind;
  readonly type: AstroEventType;
  readonly at: string;                 // 例 '2027-01-15T03:24:31.512Z'
  readonly bodies: readonly BodyId[];  // 名前の引数の順。例 ['moon','jupiter']、外惑星の合は ['sun','jupiter']
  readonly separationDeg?: number;     // close-approach だけ。極小のときの角距離
}

export interface Observer {
  readonly latitude: number;   // -90..90
  readonly longitude: number;  // -180..180
  readonly heightMeters: number; // >= 0
}
export const TOKYO_OBSERVER: Observer; // 35.6581, 139.7414, 0（国立天文台の東京） (7.4)

/** 計算の窓。start を含み end を含まない（040 も findSunLongitudeTimes などに渡す） */
export interface UtcWindow { readonly start: Date; readonly end: Date }

export interface BodyRiseSet {
  readonly rise: string | null;        // UTC の ISO。起こらないときは null (4.3, 4.4)
  readonly set: string | null;
  readonly aboveHorizonAtStart: boolean; // 日の始まりに地平線の上にあるか（0〜24 時の図のため）
}
export interface RiseSetDay {
  readonly date: string;       // YYYY-MM-DD（timeZone の日付）
  readonly timeZone: string;   // IANA のタイムゾーン名
  readonly sun: BodyRiseSet;
  readonly moon: BodyRiseSet;
}

/** 国立天文台の資料と照合で確かめた年（両端を含む）(9.2) */
export const VERIFIED_YEAR_RANGE: { readonly from: number; readonly to: number }; // 初めは 2019〜2027（暦要項の HTML がある年）
```

- Invariants: `bodies` は `type` ごとに決まった数（月相・近地点・最北は `['moon']`、衝・最大離角・留は惑星 1 つ、合と接近は 2 つ）

#### AstroResult と ZonedTime

| Field | Detail |
|-------|--------|
| Intent | 計算の失敗を判別共用体で返す。日付とタイムゾーンを扱う |
| Requirements | 1.4, 4.1, 4.5, 9.1, 9.3 |

**Contracts**: Service [x]

```typescript
export type AstroErrorCode = 'invalid-input' | 'not-computable';
export interface AstroError { readonly code: AstroErrorCode; readonly detail: string } // detail は英語。ログ用
export type AstroResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: AstroError };

/** astronomy-engine は文字列を投げるので、例外を not-computable に包む */
export function attempt<T>(fn: () => T): AstroResult<T>;

/** タイムゾーンの日付の範囲（両端を含む）を UTC の窓にする。タイムゾーン名が不正なら invalid-input */
export function zonedDateRangeToUtc(from: string, to: string, timeZone: string): AstroResult<UtcWindow>;
/** UTC の時刻を、そのタイムゾーンの YYYY-MM-DD にする */
export function zonedDate(at: Date, timeZone: string): string;
/** 最も近い分に丸める（30 秒以上は切り上げ） */
export function roundToMinute(at: Date): Date;
/** YYYY-MM-DD（年は 0001〜9999）で、実在する日付か */
export function isCalendarDate(value: string): boolean;
```

- 年の範囲：入力の形（4 桁の年）で 0001〜9999 年に限る。ほかの制限は付けない（9.1）。計算が例外を投げたら `not-computable`（9.3）
- タイムゾーンのオフセットは `Intl.DateTimeFormat` で求める（サーバとブラウザで同じ。5.3）。夏時間の切り替わりの日は、その日の 0 時から翌日の 0 時までの実際の長さを使う

#### SearchKit

| Field | Detail |
|-------|--------|
| Intent | 位置の関数から、極値と 0 を横切る点を探す共通の道具 |
| Requirements | 1.3, 2.4, 3.1, 3.2 |

**Contracts**: Service [x]

```typescript
export type TimeFn = (t: AstroTime) => number; // astronomy-engine の AstroTime
/** 窓の中で f が 0 を横切る時刻（上向きと下向きの両方）を、step ごとの走査と Search の絞り込みで求める */
export function findZeroCrossings(f: TimeFn, window: UtcWindow, stepDays: number): readonly { at: AstroTime; rising: boolean }[];
/** 窓の中の f の極小（kind='min'）か極大（'max'）を、数値微分の 0 として求める */
export function findExtrema(f: TimeFn, window: UtcWindow, stepDays: number, kind: 'min' | 'max'): readonly { at: AstroTime; value: number }[];
```

- `Search` は上向きの 0 だけを探すので、下向きは関数の符号を反転して呼ぶ。探索の時刻の許容は 1 秒
- 刻み：月の関数は 0.25 日、惑星の関数は 1 日（極値が 1 刻みに 2 つ入らない長さ）

#### MoonSearch、PlanetSearch、ApproachSearch、SunSearch

| Field | Detail |
|-------|--------|
| Intent | 種類ごとの探索。国立天文台の定義に合わせる |
| Requirements | 1.1–1.3, 2.1–2.5, 3.1–3.3, 5.1, 5.2 |

**Responsibilities & Constraints**（定義の根拠は research.md）
- 月相：`SearchMoonQuarter`／`NextMoonQuarter`。近地点と遠地点：`SearchLunarApsis`／`NextLunarApsis`
- 最北と最南：`GeoMoon` を分点（その日）の赤道座標に回した赤緯の極大と極小（`findExtrema`）
- 合と衝：見かけの地心黄経の差 `λ(惑星) − λ(太陽)`（`Ecliptic(GeoVector(body, t, true))` と `SunPosition`）が 0° と 180° になる時刻。外惑星の 0° は `conjunction`（bodies は `['sun', 惑星]`）、180° は `opposition`。水星と金星の 0° は、地心距離が太陽より近ければ `inferior-conjunction`、遠ければ `superior-conjunction`
- 最大離角：`SearchMaxElongation`。`visibility` が `evening` なら東方、`morning` なら西方
- 留：見かけの地心赤経（その日の分点）の変化率が 0 になる時刻。変化率が正から負へは `station-retrograde`、負から正へは `station-prograde`。外惑星だけ（2.4）
- 接近：見かけの地心の方向の角距離の極小のうち、月と惑星は 5° 以内、惑星どうしは 2° 以内（3.1, 3.2）。組は月と 7 惑星、7 惑星の 21 組
- 太陽黄経：`SearchSunLongitude` を窓の中で繰り返す（5.1）。朔：月相の `new-moon` と同じ関数を使う（5.2）

**Contracts**: Service [x]

```typescript
export function findMoonEvents(window: UtcWindow, kinds: ReadonlySet<AstroEventKind>): AstroResult<readonly AstroEvent[]>;
export function findPlanetEvents(window: UtcWindow, kinds: ReadonlySet<AstroEventKind>): AstroResult<readonly AstroEvent[]>;
export function findCloseApproaches(window: UtcWindow): AstroResult<readonly AstroEvent[]>;
/** 太陽の視黄経が longitudeDeg（0 以上 360 未満）に達するすべての時刻 (5.1) */
export function findSunLongitudeTimes(longitudeDeg: number, window: UtcWindow): AstroResult<readonly string[]>;
/** 窓の中の朔の時刻 (5.2) */
export function findNewMoons(window: UtcWindow): AstroResult<readonly string[]>;
```

#### RiseSetCalc

| Field | Detail |
|-------|--------|
| Intent | 任意の地点とタイムゾーンでの日月の出没 |
| Requirements | 4.1–4.5 |

**Responsibilities & Constraints**
- 定義（4.2）：`SearchAltitude`（中心の幾何学的な高度）に、太陽は −(35′8″ + その時刻の視半径)、月は −35′8″ を与える。高さの補正（伏角）は `heightMeters` が 0 より大きいときだけ加える
- 日の範囲は `timeZone` の 0 時から翌日の 0 時。範囲の中の最初の出と最初の入りを返し、なければ `null`（4.3, 4.4）
- `aboveHorizonAtStart` は、日の始まりの時刻の高度が上の閾値より高いか
- 緯度経度が範囲の外、`heightMeters` が負、タイムゾーン名が不正なら `invalid-input`（4.5）

**Contracts**: Service [x]

```typescript
export function findRiseSet(date: string, observer: Observer, timeZone: string): AstroResult<RiseSetDay>;
```

#### EventFinder

| Field | Detail |
|-------|--------|
| Intent | 期間と種類から各探索を呼び、時刻の順に並べる |
| Requirements | 1.x, 2.x, 3.x, 8.1, 8.5 |

**Contracts**: Service [x]

```typescript
/** window の前後を 1 日ずつ広げて探し、at の昇順で返す（同じ時刻は ASTRO_EVENT_KINDS の順） */
export function findEvents(window: UtcWindow, kinds: ReadonlySet<AstroEventKind>): AstroResult<readonly AstroEvent[]>;
```
- Postconditions: 返す現象は広げた窓に入る。窓の端の扱いは API が丸めたあとに決める
- 性能：1 年の窓、全種類で約 0.5 秒（実測。そのうち接近の走査が約 0.38 秒。astro-core の README）。要件 8.5 の 3 秒に収まる

#### NaojVerification

| Field | Detail |
|-------|--------|
| Intent | 国立天文台の値との照合（要件 10）と、確かめた年の範囲の保証（9.2） |
| Requirements | 9.2, 10.1–10.6 |

**Contracts**: Batch [x]
- Trigger：`pnpm test`（unit のプロジェクト。fixture だけを読み、ネットワークに出ない）
- Input：`fixtures/naoj/{year}.json`

```typescript
interface NaojFixtureYear {
  readonly year: number;
  readonly sources: readonly { readonly section: NaojSection; readonly url: string; readonly fetchedAt: string }[];
  readonly moonPhases: readonly { readonly type: 'new-moon' | 'first-quarter' | 'full-moon' | 'last-quarter'; readonly jst: string }[]; // 'YYYY-MM-DDTHH:mm'
  readonly solsticesEquinoxes: readonly { readonly longitude: 0 | 90 | 180 | 270; readonly jst: string }[];
  readonly phenomena: readonly { readonly type: AstroEventType; readonly bodies: readonly BodyId[]; readonly jst: string; readonly precision: 'minute' | 'hour' }[];
  readonly tokyoRiseSet?: readonly { readonly date: string; readonly sunrise: string | null; readonly sunset: string | null; readonly moonrise: string | null; readonly moonset: string | null }[];
}
type NaojSection = 'yoko-phases' | 'yoko-sekki' | 'phenomena' | 'dni-tokyo';
```
- 誤差（10.1–10.5）：月相・二至二分は 2 分、東京の出没は 1 分、近地点・遠地点・最北・最南・合・衝・外合・内合・最大離角は 1 時間（`precision: 'hour'` の値は、その時の中にあれば 1 時間以内とみなす）、留は 1 日
- 範囲の保証：`VERIFIED_YEAR_RANGE` のすべての年に、`moonPhases`、`solsticesEquinoxes`、`phenomena` のそろった fixture があることを確かめる
- 出典：朔弦望と二至二分は暦要項（HTML のある 2019 年以降。2018 年以前は PDF しかないので使わない）、近地点・遠地点・最北・最南・惑星現象は暦象年表「天象」の同じ年、東京の出没は日の出入り・月の出入りのページ（2025〜2027 年）
- 照合で比べるのは astro-core の計算の値を分に丸めたもの（API と同じ）

**Implementation Notes**
- 取り込み：`scripts/fetch-naoj-fixtures.ts {year}` を手で実行する。ページは Shift_JIS（暦要項）と EUC-JP（暦象年表、日の出入り・月の出入り）なので `TextDecoder` で読む。解析は `naoj-parse.ts` の純粋な関数で、保存したページの断片で単体テストする
- 国立天文台の資料の年が増えたら、取り込んで `VERIFIED_YEAR_RANGE` を広げる（README に手順）
- 範囲の期限の警告：`scripts/check-verified-range.ts` を astro-core の `check` から呼ぶ。`VERIFIED_YEAR_RANGE.to` が「今年の翌年」より前なら、取り込みを促す警告を stderr に出す。終了コードは 0（CI を落とさない）。今日の日付は引数で差し替えられ、単体テストで警告の有無を確かめる
- 10.6：astronomy-engine の版を変えるときの確認として、README と手順書に「照合のテストを含む `pnpm test` が通ること」を書く

### API

#### AstronomyRoute

| Field | Detail |
|-------|--------|
| Intent | 天文現象と日月の出没の窓口 |
| Requirements | 6.8, 8.1–8.5, 9.1–9.4 |

**Responsibilities & Constraints**
- 認証を求めない（6.8, 8.4）。GET なので、020 の読み取りの利用回数の制限が効く
- 期間の日付は日本時間（`Asia/Tokyo`）の暦の日付として扱う。日本時間の窓で astro-core を呼び、分に丸めた時刻の日本時間の日付が期間に入る現象だけを返す
- 出没の `tz` の既定は `Asia/Tokyo`。`lat`、`lon` は必須（東京を既定にしない。地点を決めるのは画面の側）
- `accuracy.verified`：期間（または日付）のすべての年が `VERIFIED_YEAR_RANGE` に入るとき `true`
- astro-core の `AstroError` は `bad_request` にする（`invalid-input` は `error.validation`、`not-computable` は `error.astro-not-computable`）。そのほかの例外は 020 の `errorHandler` に任せる（`internal`）

**Dependencies**
- Outbound: AstronomySchemas（`astronomy-schemas.ts`。本ルートだけが使う入力のスキーマ）— 検証 (P0)
- Outbound: astro-core — 計算 (P0)
- Outbound: `http/errors.ts`（`ApiError`、`validationHook`）— エラーの形 (P0)

**Contracts**: API [x]

| Method | Endpoint | Request（query） | Response | Errors |
|--------|----------|------------------|----------|--------|
| GET | /api/astronomy/events | `from`、`to`（YYYY-MM-DD、両端を含む、1 年以内）、`kinds`（カンマ区切りの `AstroEventKind`。省略はすべて） | `EventsResponse` | 400（`bad_request`）、429、500 |
| GET | /api/astronomy/rise-set | `date`（YYYY-MM-DD）、`lat`、`lon`（10 進の度）、`tz`（IANA 名、省略は `Asia/Tokyo`） | `RiseSetResponse` | 400、429、500 |

```typescript
interface EventDto {
  readonly id: string;           // `${type}:${bodies.join('-')}:${at}`（期間によらず同じ現象は同じ id）
  readonly kind: AstroEventKind;
  readonly type: AstroEventType;
  readonly at: string;           // 分に丸めた UTC。例 '2027-01-15T03:25:00Z'
  readonly date: string;         // at の日本時間の日付 YYYY-MM-DD
  readonly bodies: readonly BodyId[];
}
interface EventsResponse {
  readonly from: string;
  readonly to: string;
  readonly events: readonly EventDto[];        // at の昇順
  readonly accuracy: { readonly verified: boolean };
}
interface RiseSetResponse {
  readonly date: string;
  readonly timeZone: string;
  readonly sun: { readonly rise: string | null; readonly set: string | null; readonly aboveHorizonAtStart: boolean }; // 時刻は分に丸めた UTC
  readonly moon: { readonly rise: string | null; readonly set: string | null; readonly aboveHorizonAtStart: boolean };
  readonly accuracy: { readonly verified: boolean };
}
```

- 入力の検証（`astronomy-schemas.ts`、zod）：日付は `isCalendarDate`、`from ≤ to`、`to` は「`from` の 1 年後の前日」以前、`kinds` は既知の値だけで重複可、`lat` は −90〜90、`lon` は −180〜180、`tz` は `Intl` が受け付ける名前。誤りは `validationHook` で `bad_request`（`fields` に項目名）（8.3）
- 性能（8.5）：1 年の全種類の計算を結合なしの単体テストで測り、基準の時間未満を確かめる（`PERF_BUDGET_MS`、既定 1 秒）。カバレッジを測る `pnpm test:coverage` は計測で遅くなるので性能のテストを飛ばし（`PERF_SKIP=1`）、CI は計測なしの `pnpm test:perf` で要件そのものの 3 秒（`PERF_BUDGET_MS=3000`）を確かめる。手元の既定の 1 秒は、3 秒の要件に余裕があることを見るため

**Implementation Notes**
- `app.ts` のチェーンに `.route('/astronomy', astronomyEventsRoute({ logger: deps.logger }))` を足す。ルートは DB を使わないので DB は受け取らず、`logger` だけを受け取る（計算できなかったときの warn のログ。Monitoring）
- 丸めと日付の決定は API だけで行い、Web は返った `at` と `date` をそのまま使う

### Web

#### WebLoaders（`load.ts`）

| Field | Detail |
|-------|--------|
| Intent | Server の部品から API を呼び、データか文言のキーを返す |
| Requirements | 6.1, 7.1, 7.2, 7.5, 11.1, 11.2 |

**Contracts**: Service [x]

```typescript
import type { InferResponseType } from 'hono/client';
export type EventsData = /* GET /api/astronomy/events の 200 の応答の型（ApiClient から推論） */;
export type RiseSetData = /* GET /api/astronomy/rise-set の 200 の応答の型 */;
export type LoadResult<T> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly messageKey: MessageKey };

export function loadEvents(query: { from: string; to: string; kinds?: readonly AstroEventKind[] }): Promise<LoadResult<EventsData>>;
export function loadRiseSet(query: { date: string; observer: Observer; timeZone?: string }): Promise<LoadResult<RiseSetData>>;
```
- 失敗（通信の失敗、4xx、5xx）は例外にせず、`readApiErrorMessageKey`（通信の失敗は `error.fetch`）で文言のキーにする。ページ全体を `error.tsx` にしない（部分の失敗で画面を止めない）

#### WebDates と EventText（純粋な関数）

```typescript
/** 日本時間の今日 YYYY-MM-DD（サーバで 1 回求め、部品に渡す） */
export function todayInTokyo(now?: Date): string;
export function monthRange(today: string): { from: string; to: string };       // 今月の 1 日から月末 (6.1)
export function upcomingRange(today: string): { from: string; to: string };    // 今日から 14 日後まで (7.1)
/** 日付で数えた差。過去は 'past'、今日は 0 (6.5, 6.6) */
export function relativeDays(date: string, today: string): 'past' | number;
export type PeriodProblem = 'from-after-to' | 'longer-than-year' | 'invalid-date';
export function validatePeriod(from: string, to: string): PeriodProblem | null; // API と同じ規則 (6.4)

/** 現象の名前のキーと引数。body は最初の天体、body1, body2 は順の天体の名前 (6.2) */
export function eventTitle(event: Pick<EventDto, 'type' | 'bodies'>, t: Translator): string;
/** 行の色の区分。月の種類か、天体に月を含めば moon */
export function eventTone(event: Pick<EventDto, 'kind' | 'bodies'>): 'moon' | 'planet';
```

#### EventList（Client）

| Field | Detail |
|-------|--------|
| Intent | 期間と種類の絞り込み、件数、一覧、空とエラーの表示 |
| Requirements | 6.1–6.7, 7.1, 9.2, 11.1–11.3 |

**Contracts**: State [x]

```typescript
interface EventListProps {
  readonly initial: LoadResult<EventsData>;    // サーバで読み込んだ最初の結果
  readonly initialFrom: string;
  readonly initialTo: string;
  readonly today: string;                      // 日本時間の今日（サーバで決める）
  readonly filters: 'open' | 'collapsed';      // collapsed は閉じた details の中に置く (7.1)
  readonly headingId?: string;                 // 一覧の領域の名前に使う見出しの id
}
```
- State model：`{ from, to, kinds, status: 'ready' | 'loading' | 'invalid' | 'error', events, accuracy, messageKey }`。最初は全種類が選ばれた状態
- 期間の誤り（6.4）：`validatePeriod` が誤りを返したら送らず、期間の欄の下に `event-list.period-invalid`（開始日が後）、`event-list.period-too-long`（1 年より長い）、または `error.required`（日付が空か正しくない `invalid-date`。欄の名前を入れて案内する）を出し、入力に `aria-invalid` と `aria-describedby` を付ける。一覧と件数はそのまま
- 取得：`getBrowserApiClient().api.astronomy.events.$get({ query })`。前の要求は止める。失敗は `readApiErrorMessageKey` のキーで `LoadError` を出す（11.1、11.2、11.3）
- 件数は `role="status"`。一覧は `ol`。空は `empty.events`（6.7）。範囲の外の注記は `AccuracyNote`（9.2）
- 構造と CSS のクラスの意味は、モック集の `mk-event-list`（絞り込みの 2 つの fieldset、件数、`ol`、各行の 3 つの欄、過去の印は文字、日数は日時の後ろ）に合わせる

#### 表示の部品（要約）
- **EventItem**：`li` に日時（`<time datetime>`、`formatDate(at, 'datetime')`）、過去なら日時の前に `event-list.past`、今日以降なら後ろに `event-list.today`／`event-list.days-later(-one)`、種類のアイコンと `astro.kind.*`、`eventTitle`。過去は破線と淡い文字（色だけに頼らず文字の印を付ける）（6.2, 6.5, 6.6）
- **EventKindIcon**：8 種類の SVG（装飾で `aria-hidden`）。7 種類はモック集の形、`planet-station` は新しい形（止まって向きが変わる矢印）。色は `--color-event-moon`／`--color-event-planet`
- **RiseSetTimes**：`dl` の 4 行（日の出、日の入り、月の出、月の入り）。`null` は `almanac.riseset-none`（7.2）
- **RiseSetChart**：0〜24 時の帯。太陽と月が地平線の上にある区間を、`aboveHorizonAtStart` と出と入りの時刻から作る。`role="img"` と `almanac.riseset-chart.describe` の `aria-label`（時刻を文字で並べる）（7.3）
- **DayEvents**：その日の現象を `EventItem` と同じ形（日数と過去の印なし）で並べる。0 件なら `null` を返す（7.5, 7.6）
- **AccuracyNote**：`accuracy.verified` が `false` のとき、`astro.accuracy.unverified` を出す（9.2）
- **LoadError**：`role="alert"` の `p` に、渡された文言のキーの文（11.1）

#### 置くための部品（040 とトップの spec の入口）

| Field | Detail |
|-------|--------|
| Intent | Server の部品として、読み込みと表示をまとめて提供する |
| Requirements | 7.1–7.6, 11.1 |

**Contracts**: State [x]

```typescript
/** 今日から 14 日後までの一覧。絞り込みは閉じた状態 (7.1) */
export function UpcomingEvents(props: { readonly headingId?: string }): Promise<JSX.Element>;
/** date（省略は日本時間の今日）の出没。地点は当面 TOKYO_OBSERVER に固定し、注記を添える (7.2–7.4) */
export function RiseSetSection(props: { readonly date?: string; readonly chart?: boolean }): Promise<JSX.Element>;
/** date の天文現象。0 件なら null を返す (7.5, 7.6) */
export function DayEventsSection(props: { readonly date: string }): Promise<JSX.Element | null>;
```
- 置く側が見出しと領域を持つ（モック集の画面の見出し `screen.top.events` などは置く側の文言）。部品は見出しを持たない
- 地点：`RiseSetSection` は東京に固定し、`astro.riseset.basis-tokyo` を添える（7.4）。利用者の地点を使えるようになったら、props に `observer` を足す（改訂の引き金）
- 失敗は部品の場所に `LoadError` を出し、置いた画面のほかの部分は表示を続ける（11.1）。`DayEventsSection` も、失敗したときは `null` ではなく `LoadError` を出す
- 応答の `accuracy.verified` が `false` なら、3 つの部品とも `AccuracyNote` を添える（9.2。`DayEventsSection` は現象が 1 件以上のときだけ）

#### AstroEventsPage と出典の章（要約）
- **AstroEventsPage**（`app/astro-events/page.tsx`、Server）：`generateMetadata` は `screen.astro-events.title`。`h1`、`screen.astro-events.lead`、見出し `screen.astro-events.list` の `section` の中に `EventList`（`filters: 'open'`、今月）。認証を見ない（6.8）
- **出典の章**：`content/attribution.ts` の `astronomy` の章に、astronomy-engine（MIT、GitHub の URL）と国立天文台 暦計算室（照合の資料、URL、「(C) 国立天文台」）の 2 件を足す。章の注記として `attribution.astronomy.accuracy`（時刻は分まで、月の現象は数分ずれることがある、接近は地心で求める）を出す（9.5）。注記を出す欄が `AttributionSection` にないので、任意の `noteKey?: MessageKey` を足し、`AttributionView` で章の末尾に出す（020 の部品への小さな追加。ほかの章は変わらない）

## Data Models

### Domain Model
- 保存するデータはない。値はすべて入力（期間、種類、日付、地点、タイムゾーン）から決まる
- 現象の同一性は `type`、`bodies`、丸めた `at` で決まる（`EventDto.id`）

### Data Contracts & Integration
- API の応答は JSON。時刻は UTC の ISO 8601（`Z`）で、分に丸める。日付は `YYYY-MM-DD`
- Web は応答の型を `AppType` から推論し、astro-core の型は `@menehune/astro-core/contract` から読む

**足す文言のキー**（ja と en の両方）

| Key | ja | en |
|-----|----|----|
| `astro.kind.planet-station` | 留 | Stationary Point |
| `astro.event.station-retrograde` | {body}が留（逆行へ） | {body} Stationary (Turning Retrograde) |
| `astro.event.station-prograde` | {body}が留（順行へ） | {body} Stationary (Turning Prograde) |
| `astro.riseset.basis-tokyo` | 東京を基準にした時刻です。 | Times are for Tokyo. |
| `astro.accuracy.unverified` | この期間には、国立天文台の資料で精度を確かめていない年が含まれます。時刻が数分以上ずれることがあります。 | This period includes years whose accuracy we have not checked against the National Astronomical Observatory of Japan. Times may be off by several minutes or more. |
| `event-list.period-invalid` | 開始日は終了日より前の日付にしてください。 | The start date must be on or before the end date. |
| `event-list.period-too-long` | 期間は 1 年以内にしてください。 | Choose a period of one year or less. |
| `error.astro-not-computable` | この日付は計算できません。別の日付を選んでください。 | We can't calculate this date. Please choose another date. |
| `attribution.astronomy.engine.name` / `.provider` | Astronomy Engine / Don Cross | Astronomy Engine / Don Cross |
| `attribution.astronomy.naoj.name` / `.provider` | 暦計算室（照合の資料） / 国立天文台 | Ephemeris Computation Office (reference data) / National Astronomical Observatory of Japan |
| `attribution.astronomy.accuracy` | 時刻は分の単位で表示します。計算の精度は約 1 分角で、月の現象の時刻は数分ずれることがあります。接近は地球の中心から見た角距離で求めます。 | Times are shown to the minute. The calculation is accurate to about one arcminute, so times of lunar events may be off by a few minutes. Close approaches use the angular separation seen from the Earth's centre. |

- 既存のキー（`astro.kind.*`、`astro.event.*`、`astro.body.*`、`astro.riseset.*`、`event-list.*`、`almanac.riseset-none`、`almanac.riseset-chart.describe`、`empty.events`、`error.*`、`screen.astro-events.*`）はそのまま使う。文言の最終的な言い回しは、画面に出すタスクで確かめる

## Error Handling

### Error Strategy
- astro-core は例外を投げず `AstroResult` を返す。astronomy-engine の文字列の例外は `attempt` で `not-computable` に包む
- API は入力の誤りと `AstroError` を `bad_request` にし、予期しない例外は 020 の `errorHandler`（`internal`、ログ）に任せる
- Web は API の失敗を部品の場所の警告にし、ページ全体を止めない

### Error Categories and Responses
- **入力の誤り**（400 `bad_request`）：日付の形、期間の向きと長さ、種類、緯度経度、タイムゾーン → `error.validation`（`fields` に項目名）。画面は送る前に期間を確かめるので、通常は API まで届かない（6.4、11.3）
- **計算できない日付**（400 `bad_request`）：`error.astro-not-computable`（9.3）
- **利用回数の制限**（429）：020 の仕組みのまま。画面は `error.rate-limited` を出す（11.2）
- **通信の失敗、サーバのエラー**（5xx）：`error.fetch` または `error.server` を `role="alert"` で出す（11.1）

### Monitoring
- 020 の要求のログ（経路、状態、時間）をそのまま使う。`not-computable` は `warn` で入力と `detail` をログに出す（利用者の情報を含まない）

## Testing Strategy

### Unit Tests（`*.test.ts`、外部なし）
- ZonedTime：日本時間の日付の窓、夏時間のあるタイムゾーン（`America/New_York` の切り替えの日）の日の長さ、`roundToMinute` の 29 秒と 30 秒、`isCalendarDate` の 0001 年と 9999 年と 2 月 30 日（1.4, 4.1, 9.1）
- MoonSearch・PlanetSearch・ApproachSearch：1 年の件数と種類（朔弦望 49〜51 件など）、内合と外合の区別、留の向き、接近の閾値の内と外の境界の例、窓の前後の広げ方（1.x, 2.x, 3.x）
- RiseSetCalc：白夜（北緯 70° の夏至）と極夜の `null`、月の出のない日、`aboveHorizonAtStart`、範囲の外の緯度で `invalid-input`（4.3–4.5）
- AstroResult：文字列の例外が `not-computable` になる（9.3）
- WebDates：`relativeDays` の今日・明日・昨日、`validatePeriod` の 365 日と 366 日（閏年を含む）、`monthRange` の 2 月（6.4–6.6）
- contract は astro-core のほかのファイルと astronomy-engine を import しない（境界）

### Verification Tests（`src/naoj.test.ts`、fixture だけを読む）
- 年ごとの朔弦望、二至二分（2 分）、天象（1 時間、留は 1 日）、東京の出没（1 分）（10.1–10.5）
- `VERIFIED_YEAR_RANGE` のすべての年に fixture がそろっている（9.2）

### API Tests（`astronomy-events.test.ts`、`app.request()`、DB なし）
- 1 か月の期間で 200、`at` の昇順、`at` が分に丸められ `date` が日本時間（8.1, 9.4）
- 期間の向き、366 日、未知の種類、不正な緯度とタイムゾーンで 400 と `fields`（8.3）
- 範囲の外の年で `accuracy.verified: false`（9.2）。計算できない日付の `bad_request`（9.3）
- 認証なしで 200（8.4）。1 年の全種類が基準の時間（既定 1 秒、CI は 3 秒）未満（8.5）

### Component Tests（`*.test.tsx`、jsdom）
- EventList：全種類の初期の選択、期間の誤りの案内と `aria-invalid`、種類を外すと件数が変わる、取得の失敗・429・400 の文言、空の表示（6.3–6.7, 11.1–11.3）
- EventItem：過去の印と日数の出し分け、`eventTitle` の引数（6.2, 6.5, 6.6）
- RiseSetTimes と RiseSetChart：`null` の行、図の `aria-label`、地平線の上の区間（7.2, 7.3）
- DayEvents：0 件で何も描かない（7.6）。置くための部品：失敗で `LoadError`（11.1）
- AccuracyNote：`verified: false` で注記（9.2）

### E2E Tests（`e2e/astro-events.spec.ts`）
- 開くと今月の現象が並び、件数が出る。日英の切り替えで種類と現象の名前が変わる（6.1, 6.9）
- 期間と種類を変えると、ページを読み込み直さずに一覧が変わる。366 日を選ぶと案内が出て一覧は変わらない（6.3, 6.4）
- 開始日を今日より前にすると「過去」の印が出て、日数は出ない（6.5, 6.6）
- 絞り込みの要求を `page.route` で 429 と 500 に差し替えると、表示中の言語の文言が警告として出る（11.1, 11.2。020 から持ち越した「API のエラーを画面に出す」の E2E）
- 未ログインで全体が見える（6.8）。`overflow.spec.ts` の `PAGES` に足し、はみ出しがない

## Security Considerations
- 入力はすべて zod で検証し、計算の引数の範囲を限る。期間は 1 年以内に限り、1 回の要求の計算量を抑える。利用回数の制限は 020 のもの
- 個人の情報を扱わない。地点の値はログに出さない（要求のログは経路だけで、クエリを含めない 020 の形のまま）

## Performance & Scalability
- 目標：1 年の全種類の計算が API の中で 1 秒未満（要件 8.5 の 3 秒。CI のマシンは遅いので、CI では 3 秒を確かめる）。実測は findEvents が約 0.46〜0.54 秒、動いている API で約 0.46〜0.49 秒（astro-core の README）
- 保存しない。同じ期間の要求が多いときの負荷は、利用回数の制限で抑える。必要になったら、計算の結果をメモリに置くことを、改訂として検討する
- Web の Client の束に計算ライブラリを入れない（contract のサブパスだけを読む）
