# Design Document: almanac-calendar

## Overview
**Purpose**: 日本在住の利用者に、日付ごとの暦の情報（六曜、旧暦、月齢、二十四節気、七十二候、雑節、祝日）を、月のカレンダーと日の詳細で、日本語と英語で見せる。暦の情報は、030 の太陽黄経と朔の計算から求め、国立天文台の暦要項と内閣府の祝日の表で正しさを確かめる。

**Users**: 未ログインを含むすべての利用者が「月のカレンダー」（`/calendar`）と「日の詳細」（`/calendar/YYYY-MM-DD`）を使う。トップを作る spec は暦の API で今日の暦を得る。posts-comments（070）は日の詳細に投稿を足す。

**Impact**: 準備中の `/calendar` を本物の画面に置き換え、日の詳細の画面を新しく作る。共有パッケージ `@menehune/almanac-core` と API の `/api/almanac/days` を足し、出典表示のページの「暦」と「祝日」の章を埋める。030 の部品に任意の props を 1 つと、書き出しを 2 つ（`eventTitle`、`LoadError`）足す。DB の構造は変えない。

### Goals
- 暦の情報を、天保暦の方式と国立天文台の定義で、1900〜2100 年について求める（要件 1〜6）
- 月のカレンダーと日の詳細の画面を、モック集のとおりに作る（要件 7、8）
- 暦の情報を、型の付いた API で提供する（要件 9）
- 照合した範囲と 2033 年問題を利用者に示し、照合のテストで正しさを保つ（要件 10、11）

### Non-Goals
- 天文現象、太陽黄経、朔、日月の出没の計算（030。使うだけ）
- 日の詳細の投稿の一覧と「投稿する」（070）
- トップのページ
- 週の始まりの設定、利用者ごとの地点
- 計算の結果の保存（DB、キャッシュ）
- 1900 年より前と 2100 年より後、1948-07-20 より前の祝日

## Boundary Commitments

### This Spec Owns
- 共有パッケージ `packages/almanac-core`（`@menehune/almanac-core`）。旧暦、六曜、月齢と月の相、二十四節気、七十二候、雑節、祝日の計算と、1 年分・期間の組み立て
- 暦の契約 `@menehune/almanac-core/contract`（暦の情報の型、ID の一覧、対象期間、照合した範囲、2033 年問題の期間）。計算を含まない
- 暦の照合の fixture（暦要項 2004〜2027 年、内閣府の祝日の表、正午月齢の書き写し、2033 年の月の並び）と、その取り込みのスクリプト、照合のテスト
- API の窓口 `GET /api/almanac/days`（`apps/api/src/routes/almanac.ts`）
- 画面 `/calendar` と `/calendar/[date]`、Web の部品 `apps/web/src/features/almanac-calendar/`
- 文言のキー：本 spec が足すもの（一度きりの祝日、暦の注記、月のカレンダーの案内、出典の暦と祝日の章）
- 出典表示のページの `almanac` と `holidays` の章の中身

### Out of Boundary
- 天文の計算と、天文現象・日月の出没の表示（030）。本 spec は 030 の API と部品を使う
- 日の詳細の投稿の列（070）。本 spec の日の詳細は 1 列で、070 が投稿の列を足して 2 列にする
- トップのページ（`app/page.tsx` は変えない）
- 共通レイアウト、言語、日付の書式、エラーの形、利用回数の制限、見つからないページ、出典表示のページの枠（020）

### Allowed Dependencies
- `packages/almanac-core` → `@menehune/astro-core`（本体と契約）だけ。ほかのワークスペースのパッケージと `apps/*` には依存しない。`src/` では `node:*` と Node 固有のグローバルを使わない（astro-core と同じ ESLint の規則。`scripts/` とテストは対象外）
- `apps/api` → `@menehune/almanac-core`（本体）を足す
- `apps/web` → `@menehune/almanac-core/contract`（型と定数）だけ。本体は import しない
- `apps/web/src/features/almanac-calendar` → `features/astronomy-events` の `index.ts` が書き出すもの（`DayEventsSection`、`RiseSetSection`、`eventTitle`、`LoadError`）だけ
  - 例外（実装で確定）：030 の入口は Server の部品の先で `next/headers` を読むので、Client で使うものは 030 の純粋なファイルと部品のファイルから直接読む。`dates`（`todayInTokyo`）、`event-text`（`eventTitle`、`eventTone`）、`LoadError`。Server のページは入口から読む
- 020 の共通部分：`createApp` のチェーン、`validationHook`、`ApiError`、利用回数の制限、`getServerApiClient`／`getBrowserApiClient`、`readApiErrorMessageKey`、`getT`／`useT`、`getFormatDate`／`useFormatDate`、`content/attribution.ts`、トークン、`notFound()`
- 依存の向き：`almanac-core/contract` → `almanac-core` → `astro-core` → （なし）。`apps/api` → `almanac-core`。`apps/web` → API（型付きのクライアント）と `almanac-core/contract`。逆向きは禁止

### Revalidation Triggers
- `@menehune/almanac-core/contract` の型（`AlmanacDay` など）と API の応答の形の変更 → Web の部品、トップの spec、070
- 日の詳細の URL（`/calendar/YYYY-MM-DD`）とページの組み立ての変更 → 070（投稿の列を足す）、トップの spec（日の詳細へのリンク）
- 対象期間、照合した範囲、2033 年問題の期間の変更 → 画面の注記と照合のテスト
- 祝日の規則の表の変更（法律の改正） → 照合の fixture の取り直しと照合のテスト（要件 11.8）
- 030 の `findSunLongitudeTimes`、`findNewMoons`、`findEvents` の定義の変更 → 本 spec の照合のテスト
- 030 の `DayEventsSection` の `heading`、`eventTitle`、`LoadError` の変更 → 本 spec の日の詳細と月のカレンダー

## Architecture

### Existing Architecture Analysis
- 020 の API と Web の規約、030 の astro-core（太陽黄経と朔、`AstroResult`）、030 の部品と `/api/astronomy/events` がある
- `/calendar` は準備中のページ（`app/calendar/page.tsx`）。メニューの「カレンダー」の項目はある。日の詳細のルートはない
- 文言のキー（`calendar.*`、`almanac.*`、`rokuyo.*`、`sekki.*`、`kou.k01`〜`k72`、`zassetsu.*`、`lunar-month.*`、`moon-phase.*`、`holiday.*`、`screen.calendar-month.*`、`screen.day-detail.*`）はモック集から移してある。本 spec はこれを使い、足りないものだけを足す
- 030 の `DayEventsSection` は 0 件で null を返すが見出しを持たない。現象の名前の文 `eventTitle` と読み込みの失敗の警告 `LoadError` は書き出していない

### Architecture Pattern & Boundary Map

```mermaid
graph TB
    subgraph Packages
        AlmContract[almanac-core contract]
        AlmCore[almanac-core]
        AstroCore[astro-core]
    end
    subgraph Api
        AlmRoute[almanac route]
        AstroRoute[astronomy route]
    end
    subgraph Web
        Loaders[almanac loaders]
        CalPage[calendar page]
        DayPage[day detail page]
        MonthCal[month calendar client]
        Summary[almanac summary]
        AstroParts[astronomy parts]
    end
    PostsSpec[posts comments spec]
    TopSpec[top page spec]

    AlmCore --> AlmContract
    AlmCore --> AstroCore
    AlmRoute --> AlmCore
    Loaders --> AlmRoute
    Loaders --> AstroRoute
    MonthCal --> AlmRoute
    MonthCal --> AstroRoute
    CalPage --> Loaders
    CalPage --> MonthCal
    DayPage --> Loaders
    DayPage --> Summary
    DayPage --> AstroParts
    Summary --> AlmContract
    PostsSpec --> DayPage
    TopSpec --> AlmRoute
```

**Architecture Integration**:
- Selected pattern: 030 と同じ。計算は共有パッケージの純粋な関数、提供は API、表示は Web（research.md）
- Domain/feature boundaries: 暦の計算（almanac-core）、窓口（API）、表示（Web）。天文は 030 の API と部品を使うだけ
- Existing patterns preserved: `.route()` のチェーン、zod と `validationHook`、`LoadResult`、Server の読み込みと Client の取り直し、`features/{spec}/`、トークンだけの CSS Modules、辞書の正本、性能のテストの `PERF_SKIP`／`PERF_BUDGET_MS`
- New components rationale: 暦の計算を 1 か所にまとめるため almanac-core を、Web の束に計算を入れないため contract のサブパスを足す
- Steering compliance: 暦は国立天文台と照合する。翌年以降の祝日は確定していないとわかるように出す（product.md）。旧暦 2033 年問題を明示して回帰テストで確かめる（tech.md）

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| 計算 | `@menehune/astro-core`（ワークスペース） | 太陽黄経、朔、月の相 | 新しい外部の依存はない |
| Backend | Hono 4、zod 4（既存） | `/api/almanac/days` | 変更なし |
| Frontend | Next.js 16、React 19（既存） | 2 つの画面 | 変更なし |
| 検査 | Vitest 5、Playwright 1.65（既存） | 単体、照合、窓口、画面 | 変更なし |
| 取り込み | Node 24 の `fetch` と `TextDecoder('shift_jis')`（既存） | 暦要項と内閣府の CSV を fixture にする | 手で実行するスクリプト |

## File Structure Plan

### Directory Structure
```
packages/almanac-core/
├── package.json                        # @menehune/almanac-core。exports は "." と "./contract"。依存は @menehune/astro-core だけ
├── tsconfig.json
├── README.md                           # 定義、対象期間、照合、法律が変わったときの手順、性能
├── src/
│   ├── contract.ts                     # 型と定数（AlmanacDay、ID の一覧、ALMANAC_RANGE、ALMANAC_VERIFIED_YEAR_RANGE、LUNAR_2033_PERIOD）。何も import しない
│   ├── index.ts                        # 書き出し：contract のすべて、computeAlmanacYear、findAlmanacDays、isInAlmanacRange
│   ├── calendar-date.ts                # 日付の文字列の加減、曜日、日の干支、年の日の一覧、瞬間を含む日本時間の日付と時、分に丸めた天文現象の日と時（純粋な関数）
│   ├── solar-terms.ts                  # 二十四節気と七十二候、雑節の黄経の日付（findSunLongitudeTimes を使う）
│   ├── lunar.ts                        # 朔と中気から旧暦の月を組み、日ごとの旧暦の日付を求める。LUNAR_2033_MONTHS の表
│   ├── rokuyo.ts                       # 旧暦の月と日から六曜
│   ├── moon.ts                         # 正午月齢と月の相の日（findNewMoons と findEvents の moon-phase）
│   ├── zassetsu.ts                     # 雑節（節分、彼岸の入り、社日、八十八夜、入梅、半夏生、土用の入り、二百十日、二百二十日）
│   ├── holidays.ts                     # 祝日の規則の表、一度きりの祝日、振替休日、国民の休日
│   ├── almanac.ts                      # computeAlmanacYear（1 年の全日）と findAlmanacDays（期間）
│   ├── *.test.ts                       # 各ファイルの単体テスト（境界の日、2033 年、201 年分の矛盾のなさ）
│   └── naoj.test.ts                    # 照合のテスト（fixture だけを読む）
├── scripts/
│   ├── fetch-fixtures.ts               # 暦要項 2004〜2027 年の 3 ページと内閣府の CSV を取り込み、fixture を書く（手で実行）
│   ├── yoko-parse.ts                   # 暦要項の HTML（祝日、二十四節気と雑節、朔弦望）と内閣府の CSV の解析
│   └── yoko-parse.test.ts              # 解析の単体テスト（snippets を入力にする）
└── fixtures/
    ├── README.md                       # 出典、取得日、形、利用条件
    ├── yoko/{year}.json                # 2004〜2027 年。二十四節気（分）、雑節の日付、朔の日時（分）、祝日の日付と名前
    ├── yoko/snippets/*.html            # 解析のテストの入力（各ページの一部）
    ├── cao-holidays.json               # 内閣府の「国民の祝日」1955〜2027 年（UTF-8 の JSON に直したもの）
    ├── moon-age-samples.json           # 暦象年表（2021、2024〜2027 年）から書き写した正午月齢
    └── lunar-2033.json                 # 2033 年問題の案 1 の月の並び（暦Wiki）

apps/api/src/routes/
├── almanac.ts                          # almanacRoute({ logger })：GET /days。検証、findAlmanacDays、予定の印、照合の範囲
├── almanac-schemas.ts                  # almanacDaysQuerySchema（日付、from ≤ to、1 年以内、対象期間の中）
└── almanac.test.ts                     # app.request() で確かめる（DB なし）。性能のテスト（perf 9.4）

apps/web/src/features/almanac-calendar/
├── load.ts                             # loadAlmanac、loadMonthEvents（Server と Client の両方で使う形）、LoadResult
├── month.ts                            # 月の文字列の検証、今日の月、前後の月、月の格子（月曜始まりの週）、範囲の端
├── day-text.ts                         # 暦の情報の文言（旧暦の日付、月齢、印の一覧、読み上げの文）
├── MonthCalendar.tsx                   # Client：月の移動、URL の更新、取り直し、PC の格子と狭い幅の格子と要約
├── MonthCalendar.module.css
├── DayCell.tsx                         # 1 日のマス（full と compact）
├── DayCell.module.css
├── CalendarLegend.tsx                  # 印の凡例
├── MoonIcon.tsx                        # 月齢から描く月の形（装飾）と、相の印
├── AlmanacSummary.tsx                  # 日の詳細の暦の要約（dl。値のない項目は出さない）
├── AlmanacSummary.module.css
├── AlmanacNotes.tsx                    # 照合した範囲の外、2033 年問題の注記
└── *.test.ts(x)                        # 各ファイルの単体・部品のテスト

apps/web/src/app/calendar/
├── page.tsx                            # 月のカレンダー（準備中を置き換える）
└── [date]/page.tsx                     # 日の詳細（新規）

e2e/
└── almanac-calendar.spec.ts            # 月のカレンダーと日の詳細の主な流れ
```

### Modified Files
- `apps/api/src/app.ts` — `.route('/almanac', almanacRoute({ logger: deps.logger }))` をチェーンに足す
- `apps/api/package.json` — `"@menehune/almanac-core": "workspace:*"` を足す
- `apps/web/package.json` — `"@menehune/almanac-core": "workspace:*"` を足す（contract の型と定数のため）
- `pnpm-lock.yaml` — almanac-core を足す（コンテナの中の pnpm で更新する）
- `package.json`（ルート）— `test:perf` の対象を `-t "perf [0-9]"` に広げる（030 の 8.5 と本 spec の 9.4）
- `eslint.config.mjs` — `packages/almanac-core/**` のブロック（`APPS_BY_PATH`、`@menehune/astro-core` 以外のワークスペースの禁止、`src/` の Node の禁止）と、`apps/web/**` から `@menehune/almanac-core` 本体の禁止（`/contract` は可）。冒頭の依存の向きのコメント
- `eslint.config.test.ts` — 上の規則のテスト
- `apps/web/src/features/astronomy-events/DayEventsSection.tsx` — 任意の `heading?: ReactNode` を足す（現象があるときと失敗のときだけ、内容の前に出す）。既存の使い方は変わらない
- `apps/web/src/features/astronomy-events/index.ts` — `eventTitle`（`event-text.ts`）と `LoadError`（読み込みの失敗の警告）を書き出す
- `apps/web/src/features/astronomy-events/DayEventsSection` のテスト（`sections.test.tsx`）— `heading` の有無のテストを足す
- `apps/web/src/content/attribution.ts` — `almanac` と `holidays` の章の項目と注記
- `apps/web/src/components/legal/Legal.test.tsx` — 中身のある章に almanac と holidays を足す
- `apps/web/src/components/shell/Pages.test.tsx` — `/calendar` を `PENDING_ROUTES` から外し、準備中のページの例をほかのページに差し替え、2 つのページのテストを足す
- `e2e/layout.spec.ts` — `PENDING` から `/calendar` を外す
- `e2e/overflow.spec.ts` — `/calendar` と `/calendar/2027-03-20` を足す
- `e2e/preferences.spec.ts` — 変えない（初めの表示では URL に月を書かないので、`/calendar` の URL の検査はそのまま通る）
- `packages/i18n/messages/ja.json`、`en.json` — 足すキー（下の「文言のキー」）
- `packages/i18n/scripts/import-mock-messages.test.ts` — `LATER_SPEC_KEYS` に本 spec のキーを足す
- `docs/development.md`、`.kiro/steering/tech.md`、`.kiro/steering/structure.md` — almanac-core と依存の向き

## System Flows

### 月のカレンダーを開き、月を移る

```mermaid
sequenceDiagram
    participant User
    participant Page as CalendarPage
    participant Api as AlmanacRoute
    participant Astro as AstronomyRoute
    participant Client as MonthCalendar
    User->>Page: GET calendar with optional month
    Page->>Page: validate month or fall back to this month
    par
        Page->>Api: days from first to last day
    and
        Page->>Astro: events of the month
    end
    Page->>Client: initial almanac and events and notice
    User->>Client: previous or next or this month
    Client->>Client: replaceState month and abort the previous request
    par
        Client->>Api: days of the new month
    and
        Client->>Astro: events of the new month
    end
    Client->>User: redraw grid and announce the month
```

- 暦の取得が失敗したら、前の月の格子を残して警告を出す（12.1）。天文現象だけが失敗したら、暦は描き、印を出せなかったことを出す（12.3）
- 初めの表示では URL を変えない。移ったときだけ `?month=YYYY-MM` を書き、ほかのパラメータは残す（7.6）

### 1 年の暦を組み立てる（almanac-core）

```mermaid
graph TB
    Year[year] --> Terms[sun longitude times for 72 kou angles and 6 zassetsu angles]
    Year --> Moons[new moons and moon phases]
    Terms --> Sekki[sekki and kou of each day]
    Terms --> Zassetsu[zassetsu dates]
    Terms --> Lunar[lunar months]
    Moons --> Lunar
    Moons --> MoonAge[noon moon age and phase day]
    Lunar --> Rokuyo[rokuyo]
    Terms --> Holidays[holidays with equinox days]
    Sekki --> Days[almanac days of the year]
    Zassetsu --> Days
    Lunar --> Days
    Rokuyo --> Days
    MoonAge --> Days
    Holidays --> Days
```

- 1 年の計算の窓は、前の年の 11 月 1 日から次の年の 5 月 1 日まで（旧暦の月の始まりと番号、年をまたぐ候を決めるため。年末の月の番号は次の年の春分の月で決まるので、窓は次の年の春分の月の終わりまで要る。2.3 の実装で見つけて直した）
- どの瞬間も、分に丸めてから日本時間の日付に直して日に割り当てる（「ある瞬間を含む日」）。030 の天文現象の窓口と同じ `roundToMinute` を使い、暦の相の日と 030 の現象の日をそろえる（レビューで見つけて直した）

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1 | 朔を含む日を月の 1 日 | LunarCalc | `buildLunarMonths` | 1 年の暦 |
| 1.2 | 中気で月の番号 | LunarCalc、SolarTerms | 同上 | 1 年の暦 |
| 1.3 | 中気のない月は閏月 | LunarCalc | 同上 | 1 年の暦 |
| 1.4 | 二分二至の規則を優先 | LunarCalc | `LUNAR_2033_MONTHS`、矛盾の検出 | 1 年の暦 |
| 1.5 | 2033 年問題は閏 11 月の案 | LunarCalc | `LUNAR_2033_MONTHS`、`LUNAR_2033_PERIOD` | 1 年の暦 |
| 1.6 | 旧暦の日付（月、閏、日） | LunarCalc、AlmanacContract | `LunarDate` | — |
| 2.1 | 六曜の規則 | RokuyoCalc | `rokuyoOf` | — |
| 2.2 | 閏月の六曜 | RokuyoCalc | 同上 | — |
| 2.3 | 2033 年問題の期間の六曜 | RokuyoCalc、LunarCalc | 同上 | — |
| 3.1 | 正午月齢 | MoonCalc | `noonMoonAge` | 1 年の暦 |
| 3.2 | 月の相の日 | MoonCalc | `AlmanacDay.moonPhase` | 1 年の暦 |
| 3.3 | 相の名前と印 | DayCell、AlmanacSummary、MoonIcon | `day-text.ts` | — |
| 3.4 | 日の詳細の月の形の図 | AlmanacSummary、MoonIcon | `MoonIcon` | — |
| 4.1 | 二十四節気 | SolarTerms | `AlmanacDay.sekki` | 1 年の暦 |
| 4.2 | 七十二候の始まり | SolarTerms | `AlmanacDay.kou.start` | 1 年の暦 |
| 4.3 | 候と n 日目 | SolarTerms | `AlmanacDay.kou.day` | 1 年の暦 |
| 4.4 | 節気は節気の日だけ | DayCell、AlmanacSummary | — | — |
| 4.5 | 候を「名前（n日目）」 | AlmanacSummary | `almanac.kou-period-day` | — |
| 5.1–5.6 | 雑節の定義 | ZassetsuCalc | `AlmanacDay.zassetsu` | 1 年の暦 |
| 6.1 | 祝日、振替、国民の休日、一度きり | HolidayRules | `holidaysOfYear` | 1 年の暦 |
| 6.2 | 1948-07-20 より前は祝日なし | HolidayRules | 同上 | — |
| 6.3 | 今年より後は「予定」 | AlmanacRoute、DayCell、AlmanacSummary | `HolidayDto.provisional` | — |
| 6.4 | 春分・秋分の日は計算と一致 | HolidayRules、SolarTerms | 同上 | — |
| 6.5 | 祝日の名前を日英で | DayCell、AlmanacSummary | `holiday.*` | — |
| 7.1 | 既定は今月 | CalendarPage、MonthMath | `thisMonth` | 月のカレンダー |
| 7.2 | URL の月 | CalendarPage、MonthMath | `parseMonth` | 月のカレンダー |
| 7.3 | 月曜始まり、土日祝の印 | MonthCalendar、DayCell、MonthMath | `monthGrid` | — |
| 7.4 | 各日の内容 | DayCell | `DayCellProps` | — |
| 7.5 | 印と凡例 | DayCell、CalendarLegend、DayText | `marksOf` | — |
| 7.6 | 読み込み直さずに移る、URL に残す | MonthCalendar | `MonthCalendarState` | 月のカレンダー |
| 7.7 | 日の詳細へ | DayCell、MonthCalendar | `/calendar/YYYY-MM-DD` | — |
| 7.8 | 狭い幅の格子と要約 | MonthCalendar、DayCell | compact | — |
| 7.9 | 不正・範囲外の月は今月と案内 | CalendarPage、MonthMath | `parseMonth` | 月のカレンダー |
| 7.10 | 範囲の端で移動を選べない | MonthCalendar、MonthMath | `canMove` | — |
| 8.1 | 日付の見出しと暦 | DayDetailPage | — | — |
| 8.2 | 毎日の項目 | AlmanacSummary | `AlmanacSummaryProps` | — |
| 8.3 | 値のない項目は出さない | AlmanacSummary、DayEventsSection | `heading` | — |
| 8.4 | 日月の出没の 4 行 | DayDetailPage、RiseSetSection（030） | — | — |
| 8.5 | 月のカレンダーへ戻る | DayDetailPage | `/calendar?month=` | — |
| 8.6 | 不正・範囲外の日付は 404 | DayDetailPage | `notFound()` | — |
| 8.7 | 未ログインにも表示 | CalendarPage、DayDetailPage、AlmanacRoute | 認証を見ない | — |
| 9.1 | 期間の各日を昇順で | AlmanacRoute、AlmanacAssembler | `GET /api/almanac/days` | — |
| 9.2 | 入力の誤りは `bad_request` | AlmanacSchemas | `almanacDaysQuerySchema` | — |
| 9.3 | 未ログインにも返す | AlmanacRoute | — | — |
| 9.4 | 1 年を 3 秒以内 | AlmanacAssembler、AlmanacRoute | 性能のテスト | — |
| 9.5 | 同じ期間は同じ結果 | AlmanacAssembler | 純粋な関数 | — |
| 10.1 | 照合した範囲の外の注記 | AlmanacNotes、AlmanacRoute | `accuracy.verified` | — |
| 10.2 | 2033 年問題の注記 | AlmanacNotes | `AlmanacDay.lunar.ambiguous` | — |
| 10.3 | 出典表示の暦の章 | AttributionSections | `content/attribution.ts` | — |
| 10.4 | 文言を日英で | すべての Web の部品 | `useT`／`getT` | — |
| 11.1–11.7 | 国立天文台・内閣府との照合 | AlmanacVerification | fixtures | — |
| 11.8 | 変えたときに照合を通す | AlmanacVerification、README | `pnpm test` | — |
| 12.1 | 月を移って失敗 | MonthCalendar | `LoadError`（030 の部品） | 月のカレンダー |
| 12.2 | 利用回数の制限 | MonthCalendar、DayDetailPage | `error.rate-limited` | — |
| 12.3 | 天文現象だけ失敗 | MonthCalendar、CalendarPage | `calendar.events-unavailable` | 月のカレンダー |

## Components and Interfaces

| Component | Domain/Layer | Intent | Req Coverage | Key Dependencies (P0/P1) | Contracts |
|-----------|--------------|--------|--------------|--------------------------|-----------|
| AlmanacContract | almanac-core | 型と定数の正本 | 1.6, 9.1, 10.1, 10.2 | なし | State |
| CalendarDate | almanac-core | 日付の文字列の計算 | 5.3, 7.3 | なし | Service |
| SolarTerms | almanac-core | 節気、候、黄経の日 | 4.1–4.3, 5.5, 5.6 | astro-core (P0) | Service |
| LunarCalc | almanac-core | 旧暦 | 1.1–1.6 | astro-core (P0), SolarTerms (P0) | Service |
| RokuyoCalc | almanac-core | 六曜 | 2.1–2.3 | LunarCalc (P0) | Service |
| MoonCalc | almanac-core | 正午月齢と相の日 | 3.1, 3.2 | astro-core (P0) | Service |
| ZassetsuCalc | almanac-core | 雑節 | 5.1–5.6 | SolarTerms (P0), CalendarDate (P0) | Service |
| HolidayRules | almanac-core | 祝日 | 6.1, 6.2, 6.4 | SolarTerms (P0), CalendarDate (P0) | Service |
| AlmanacAssembler | almanac-core | 1 年と期間の組み立て | 9.1, 9.4, 9.5 | 上のすべて (P0) | Service |
| AlmanacVerification | almanac-core（テスト） | 照合 | 11.1–11.8 | fixtures (P0) | Batch |
| AlmanacRoute | API | 窓口 | 6.3, 8.7, 9.1–9.5, 10.1 | almanac-core (P0) | API |
| AlmanacLoaders | Web | 読み込み | 7.1, 12.1–12.3 | API クライアント (P0) | Service |
| MonthMath、DayText | Web | 月と文言の純粋な関数 | 7.2, 7.3, 7.5, 7.9, 7.10 | contract (P1) | Service |
| MonthCalendar | Web（Client） | 格子、移動、要約 | 7.3–7.10, 12.1–12.3 | AlmanacLoaders (P0) | State |
| DayCell、CalendarLegend、MoonIcon | Web | 1 日のマス、凡例、月の形 | 3.3, 3.4, 4.4, 6.3, 6.5, 7.4, 7.5 | DayText (P1) | — |
| AlmanacSummary、AlmanacNotes | Web | 日の詳細の暦と注記 | 4.5, 8.2, 8.3, 10.1, 10.2 | DayText (P1) | — |
| CalendarPage、DayDetailPage | Web（ページ） | `/calendar`、`/calendar/[date]` | 7.1, 7.2, 7.9, 8.1–8.7 | AlmanacLoaders (P0), 030 の部品 (P0) | — |
| AttributionSections | Web（content） | 出典と注記 | 10.3 | content/attribution.ts (P0) | — |

### almanac-core

#### AlmanacContract

| Field | Detail |
|-------|--------|
| Intent | 暦の情報の型と、ID・期間の定数の正本。Web が読める唯一の入口 |
| Requirements | 1.6, 9.1, 10.1, 10.2 |

**Contracts**: State [x]

```typescript
export type RokuyoId = 'sensho' | 'tomobiki' | 'sakimake' | 'butsumetsu' | 'taian' | 'shakko';
export const ROKUYO_IDS: readonly RokuyoId[];             // 先勝から赤口の順
export type SekkiId = 'risshun' | 'usui' | /* … 24 個、辞書の sekki.* と同じ */ 'daikan';
export const SEKKI_IDS: readonly SekkiId[];               // 立春（315°）から大寒（300°）の順
export type KouId = 'k01' | 'k02' | /* … */ 'k72';      // 辞書の kou.k01〜k72 と同じ 72 個
export const KOU_IDS: readonly KouId[];                   // k01（315°、東風解凍）から 5° ごと
export type ZassetsuId = 'setsubun' | 'higan-spring' | 'higan-autumn' | 'shanichi-spring' | 'shanichi-autumn'
  | 'hachijuhachiya' | 'nyubai' | 'hangesho' | 'doyo-winter' | 'doyo-spring' | 'doyo-summer' | 'doyo-autumn'
  | 'nihyakutoka' | 'nihyakuhatsuka';
export type HolidayId = 'ganjitsu' | 'seijin-no-hi' | /* 既存の holiday.* と同じ 16 個 */ 'kinro-kansha-no-hi'
  | 'taiiku-no-hi' | 'furikae-kyujitsu' | 'kokumin-no-kyujitsu'
  | 'kekkon-no-gi-1959' | 'taiso-no-rei' | 'sokuirei-seiden-no-gi' | 'kekkon-no-gi-1993' | 'sokui-no-hi';
export type MoonPhaseId = 'new-moon' | 'first-quarter' | 'full-moon' | 'last-quarter'; // 辞書の moon-phase.* と同じ

export interface LunarDate {
  readonly month: number;      // 1〜12
  readonly leap: boolean;
  readonly day: number;        // 1〜30
  readonly ambiguous: boolean; // 2033 年問題の期間（10.2）
}

export interface AlmanacDay {
  readonly date: string;                         // YYYY-MM-DD（日本時間）
  readonly weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6;   // 0 は日曜
  readonly lunar: LunarDate;
  readonly rokuyo: RokuyoId;
  readonly moonAge: number;                      // 正午月齢。小数第 1 位に丸めた値
  readonly moonPhase: MoonPhaseId | null;        // 相の瞬間を含む日だけ
  readonly sekki: SekkiId | null;                // 節気の日だけ
  readonly kou: { readonly id: KouId; readonly day: number; readonly start: boolean };
  readonly zassetsu: readonly ZassetsuId[];      // 0 個以上。辞書の順（ZASSETSU_IDS）
  readonly holiday: HolidayId | null;
}

export const ALMANAC_RANGE: { readonly from: '1900-01-01'; readonly to: '2100-12-31' };
export const HOLIDAY_LAW_START = '1948-07-20';
export const ALMANAC_VERIFIED_YEAR_RANGE: { readonly from: 2004; readonly to: 2027 };
export const LUNAR_2033_PERIOD: { readonly from: '2033-08-25'; readonly to: '2034-03-19' };
```
- 祝日の「予定」は日付と今日で決まるので `AlmanacDay` に含めず、API が付ける（9.5）
- 一度きりの祝日の ID と辞書のキー：`kekkon-no-gi-1959`（皇太子明仁親王の結婚の儀）、`taiso-no-rei`（昭和天皇の大喪の礼）、`sokuirei-seiden-no-gi`（即位礼正殿の儀。1990 年と 2019 年）、`kekkon-no-gi-1993`（皇太子徳仁親王の結婚の儀）、`sokui-no-hi`（天皇の即位の日。2019 年）。`taiiku-no-hi`（体育の日、1966〜2019 年）も足す

#### CalendarDate、SolarTerms、MoonCalc、LunarCalc、RokuyoCalc、ZassetsuCalc、HolidayRules

| Field | Detail |
|-------|--------|
| Intent | 暦の情報の要素を求める純粋な関数 |
| Requirements | 1.1–1.6, 2.1–2.3, 3.1, 3.2, 4.1–4.3, 5.1–5.6, 6.1, 6.2, 6.4 |

**Contracts**: Service [x]

```typescript
// calendar-date.ts（YYYY-MM-DD の文字列だけを扱う。Date は内部で UTC として使う）
export function addDays(date: string, days: number): string;
export function daysBetween(from: string, to: string): number;
export function weekdayOf(date: string): 0 | 1 | 2 | 3 | 4 | 5 | 6;
export function sexagenaryDayIndex(date: string): number; // 0〜59。0 が甲子。戊は index % 10 === 4
export function datesOfYear(year: number): readonly string[];
export function jstDateOf(iso: string): string;           // ある瞬間を含む日（日本時間）
export function jstHourOf(iso: string): number;           // ある瞬間の日本時間の時
export function eventDateOf(iso: string): string;         // 天文現象の日（分に丸めてから jstDateOf）
export function eventHourOf(iso: string): number;         // 天文現象の時（分に丸めてから。社日の午前・午後）

// solar-terms.ts
export interface TermTimes { readonly [longitudeDeg: number]: readonly string[] } // UTC の ISO の昇順
export function findTermTimes(window: UtcWindow, longitudes: readonly number[]): AstroResult<TermTimes>;
export function sekkiAndKouByDate(dates: readonly string[], terms: TermTimes): ReadonlyMap<string, { sekki: SekkiId | null; kou: AlmanacDay['kou'] }>;

// moon.ts
export function noonMoonAge(date: string, newMoons: readonly string[]): number; // 直前の朔から日本時間の正午まで
export function moonPhaseByDate(phases: readonly AstroEvent[]): ReadonlyMap<string, MoonPhaseId>;

// lunar.ts
export interface LunarMonth { readonly start: string; readonly month: number; readonly leap: boolean }
export function buildLunarMonths(newMoonDates: readonly string[], chukiDates: readonly { date: string; month: number }[]): AstroResult<readonly LunarMonth[]>;
export function lunarDateOf(date: string, months: readonly LunarMonth[]): LunarDate;
export const LUNAR_2033_MONTHS: readonly LunarMonth[];   // 2033-08-25〜2034-03-20 の月（案 1）

// rokuyo.ts
export function rokuyoOf(lunar: Pick<LunarDate, 'month' | 'day'>): RokuyoId; // (month + day) % 6

// zassetsu.ts
export function zassetsuOfYear(year: number, terms: TermTimes): ReadonlyMap<string, readonly ZassetsuId[]>;

// holidays.ts
export function holidaysOfYear(year: number, equinoxDates: { spring: string; autumn: string }): ReadonlyMap<string, HolidayId>;
```
- **二十四節気・七十二候**（4.1–4.3）：七十二候は 315° から 5° ごとの 72 の角度。そのうち 15° の倍数が二十四節気。各日の候は、その日以前で最も近い候の始まりの日で決め、日数は始まりの日を 1 日目に数える
- **旧暦**（1.1–1.5）：朔の日付で月を区切る。中気（30° の倍数。雨水 330° が 1 月、春分 0° が 2 月、……、冬至 270° が 11 月、大寒 300° が 12 月）を含む月にその番号、含まない月は前の月の番号の閏月。二分二至を含む月を 2・5・8・11 月に固定し（1.4）、固定した 2 つの月の間の月の数で番号を付ける。間の月が要る番号の数より 1 つ多ければ、中気のない月がちょうど 1 つのときそれを閏月にする。1 つの月に中気が 2 つ入る月は 2033 年のほかに 1965、1984、2052 年にもあるが、この規則で解ける（国立天文台の朔・中気と暦Wiki「定気法の影響」の 1984〜85 年の表で照合した。1984 年は閏 10 月、2052 年は閏 8 月）。2033 年問題の期間（`LUNAR_2033_PERIOD`）にかかる月は `LUNAR_2033_MONTHS` で決め、その日の `ambiguous` を true にする。それ以外でこの規則でも番号が決まらないと `not-computable`（対象期間では起こらないことをテストで確かめる）
- **六曜**（2.1–2.3）：`ROKUYO_IDS[(month + day + 4) % 6]`（先勝を 0 とした並びで、1 月 1 日が先勝になる式）。閏月は同じ番号で計算する
- **正午月齢**（3.1）：日本時間の正午（UTC 03:00）と直前の朔の差を日の単位で求め、小数第 1 位に四捨五入する
- **月の相の日**（3.2）：030 の `findEvents(window, {'moon-phase'})` の時刻を日本時間の日付に直す
- **雑節**（5.1–5.6）：節分は立春の前日。彼岸の入りは春分・秋分の日の 3 日前。社日は春分・秋分の日に最も近い戊の日で、前後が同じだけ離れていれば、春分・秋分の瞬間の日本時間の時が 12 未満なら前、12 以上なら後。八十八夜・二百十日・二百二十日は立春の日に 87・209・219 日を足した日。入梅 80°、半夏生 100°、土用の入りは 297°（冬）・27°（春）・117°（夏）・207°（秋）の日
- **祝日**（6.1、6.2、6.4）：規則の表を期間つきで持つ。

| 規則 | 期間 | 日付 |
|---|---|---|
| 元日 | 1949〜 | 1/1 |
| 成人の日 | 1949〜1999 / 2000〜 | 1/15 / 1 月の第 2 月曜 |
| 建国記念の日 | 1967〜 | 2/11 |
| 天皇誕生日 | 1949〜1988 / 1989〜2018 / 2020〜 | 4/29 / 12/23 / 2/23 |
| 春分の日、秋分の日 | 1949〜 / 1948〜 | SolarTerms の 0°、180° の日 |
| みどりの日 | 1989〜2006 / 2007〜 | 4/29 / 5/4 |
| 昭和の日 | 2007〜 | 4/29 |
| 憲法記念日、こどもの日 | 1949〜 | 5/3、5/5 |
| 海の日 | 1996〜2002 / 2003〜 | 7/20 / 7 月の第 3 月曜 |
| 山の日 | 2016〜 | 8/11 |
| 敬老の日 | 1966〜2002 / 2003〜 | 9/15 / 9 月の第 3 月曜 |
| 体育の日 | 1966〜1999 / 2000〜2019 | 10/10 / 10 月の第 2 月曜 |
| スポーツの日 | 2020〜 | 10 月の第 2 月曜 |
| 文化の日、勤労感謝の日 | 1948〜 | 11/3、11/23 |
| 五輪の年の移動 | 2020、2021 | 海の日 7/23・7/22、スポーツの日 7/24・7/23、山の日 8/10・8/8 |
| 一度きりの祝日 | — | 1959-04-10、1989-02-24、1990-11-12、1993-06-09、2019-05-01、2019-10-22 |
| 振替休日 | 1973-04-12〜2006 / 2007〜 | 日曜の祝日の翌日 / 日曜の祝日の後の最初の祝日でない日 |
| 国民の休日 | 1985-12-27〜 | 前日と翌日が祝日で、日曜でも祝日でもない日（2006 年までは振替休日の日も除く） |

  - 1948 年は 7 月 20 日以降の秋分の日、文化の日、勤労感謝の日だけ（6.2）
  - 表の正しさは照合のテスト（11.4）で確かめ、食い違いは表を直して解く。法律の改正では表に行を足す（README の手順）

**Implementation Notes**
- どの関数も例外を投げず、astro-core の失敗は `AstroResult` のまま返す
- 日付の比較と加減は文字列と UTC の `Date` だけで行い、実行環境のタイムゾーンに頼らない
- 一時の時刻（朔、節気の瞬間）は astro-core の ISO（UTC）。日本時間の日付への変換は `eventDateOf`（分に丸めてから `jstDateOf`）だけで行う

#### AlmanacAssembler（`almanac.ts`）

| Field | Detail |
|-------|--------|
| Intent | 1 年の全日と、期間の暦の情報を組み立てる |
| Requirements | 9.1, 9.4, 9.5 |

**Contracts**: Service [x]

```typescript
export function isInAlmanacRange(date: string): boolean;
/** 1 年の全日（1 月 1 日〜12 月 31 日）。year は 1900〜2100 */
export function computeAlmanacYear(year: number): AstroResult<readonly AlmanacDay[]>;
/** from〜to（両端を含む）。呼ぶ側で範囲と 1 年以内を確かめる */
export function findAlmanacDays(from: string, to: string): AstroResult<readonly AlmanacDay[]>;
```
- Preconditions：`from` と `to` が `ALMANAC_RANGE` の中の正しい日付で、`from ≤ to`。外れたら `invalid-input`
- Postconditions：日付の昇順で、`from` から `to` までの全日がそろう。同じ入力には同じ結果（9.5）
- 性能（9.4）：1 年の計算は約 30〜50ms の見込み（research.md の測定から）。期間は最大 2 年分を計算して切り出す

#### AlmanacVerification（`src/naoj.test.ts` と fixtures）

| Field | Detail |
|-------|--------|
| Intent | 国立天文台と内閣府の表との照合 |
| Requirements | 11.1–11.8 |

**Contracts**: Batch [x]

- Trigger：`pnpm test` のたび（fixture だけを読み、ネットワークに触れない）
- 入力：`fixtures/yoko/{2004..2027}.json`、`cao-holidays.json`、`moon-age-samples.json`、`lunar-2033.json`
- 照合の項目：
  - 11.1：二十四節気の日付が全年で一致
  - 11.2：暦要項にある雑節（節分、彼岸の入り、八十八夜、入梅、半夏生、二百十日、土用の入り）の日付が一致。社日と二百二十日は `zassetsu.test.ts` で定義どおりであることを確かめる
  - 11.3：朔の日付が一致し、旧暦の各月の 1 日がその日付
  - 11.4：祝日と休日の日付が暦要項（注記の休日を含む）と一致し、表の祝日の名前が一致。内閣府の表（1955〜2027 年）と日付と名前（振替休日・国民の休日・2019 年の 2 日は「休日」「休日（祝日扱い）」に対応づける）が一致
  - 11.5：各日の月齢が、暦要項の朔の時刻から求めた正午月齢と 0.1 日以内。書き写した日の正午月齢と一致
  - 11.6：暦要項の朔・二十四節気・時刻つきの雑節の時刻が日本時間の 0 時の前後 10 分にある日を fixture から選び、その日付が一致することを個別のテストとして並べる（0 件なら失敗にする）
  - 11.7：2033 年問題の期間の月の並びが `lunar-2033.json` と一致
- fixture の年が `ALMANAC_VERIFIED_YEAR_RANGE` とそろうことも確かめる
- 11.8：README の手順に「計算、規則の表、一度きりの祝日を変えたら `pnpm test` で照合を通す」を書く

### API

#### AlmanacRoute（`routes/almanac.ts`、`almanac-schemas.ts`）

| Field | Detail |
|-------|--------|
| Intent | 期間の暦の情報を返す窓口 |
| Requirements | 6.3, 8.7, 9.1–9.5, 10.1 |

**Contracts**: API [x]

| Method | Endpoint | Request | Response | Errors |
|--------|----------|---------|----------|--------|
| GET | `/api/almanac/days` | `from`、`to`（YYYY-MM-DD、両端を含む） | `AlmanacDaysResponse` | 400 `bad_request`（`error.validation`、`error.almanac-not-computable`）、429 |

```typescript
interface HolidayDto { readonly id: HolidayId; readonly provisional: boolean }
type AlmanacDayDto = Omit<AlmanacDay, 'holiday'> & { readonly holiday: HolidayDto | null };
interface AlmanacDaysResponse {
  readonly days: readonly AlmanacDayDto[];
  readonly accuracy: { readonly verified: boolean };   // すべての日が ALMANAC_VERIFIED_YEAR_RANGE の中か
}
```
- 検証：`from`、`to` は `isCalendarDate`、`from ≤ to`、`to` は 030 の `lastDayOfYearFrom(from)` 以前（同じ規則を `almanac-schemas.ts` で使う）、両端が `ALMANAC_RANGE` の中（9.2）。誤りは `validationHook` で `bad_request`
- 予定の印（6.3）：日付の年が「今日（日本時間）の年」より大きければ `provisional: true`。今日は `almanacRoute({ logger, now })` の `now`（既定は `() => new Date()`）から求め、テストで差し替える
- `not-computable` は `logger.warn` と `error.almanac-not-computable`（030 と同じ扱い）
- 認証を見ない（8.7、9.3）。保存しない（9.5）

**Implementation Notes**
- `app.ts` のチェーンに `.route('/almanac', almanacRoute({ logger: deps.logger }))` を足す
- Web の型は `InferResponseType<ApiClient['api']['almanac']['days']['$get'], 200>`

### Web

#### AlmanacLoaders（`load.ts`）、MonthMath（`month.ts`）、DayText（`day-text.ts`）

| Field | Detail |
|-------|--------|
| Intent | 読み込みと、月・文言の純粋な関数 |
| Requirements | 7.1–7.3, 7.5, 7.9, 7.10, 12.1–12.3 |

**Contracts**: Service [x]

```typescript
// load.ts
export type AlmanacData = InferResponseType<AlmanacApi['days']['$get'], 200>;
export type MonthEventsData = InferResponseType<AstronomyApi['events']['$get'], 200>;
export type LoadResult<T> = { ok: true; data: T } | { ok: false; messageKey: MessageKey };
export function loadAlmanac(client: ApiClient, from: string, to: string, signal?: AbortSignal): Promise<LoadResult<AlmanacData>>;
export function loadMonthEvents(client: ApiClient, from: string, to: string, signal?: AbortSignal): Promise<LoadResult<MonthEventsData>>;

// month.ts（YYYY-MM）
export function thisMonthInTokyo(now?: Date): string;
export function parseMonth(value: string | undefined): { month: string; problem: 'invalid' | 'out-of-range' | null };
export function shiftMonth(month: string, delta: -1 | 1): string;
export function canMove(month: string, delta: -1 | 1): boolean;      // 1900-01 と 2100-12 の外へは false
export function monthDays(month: string): { from: string; to: string };
export function monthGrid(month: string): readonly (readonly (string | null)[])[]; // 月曜始まりの週。月の外は null

// day-text.ts
export type Mark = { readonly kind: 'sekki' | 'kou' | 'zassetsu' | 'event'; readonly text: string; readonly tone?: 'moon' | 'planet' };
export function marksOf(day: AlmanacDayDto, events: readonly EventDto[], t: T): readonly Mark[]; // 節気、候（始まりの日だけ）、雑節、現象の順
export function lunarText(lunar: LunarDate, t: T): string;
export function moonAgeText(age: number, t: T): string;
export function dayLabel(day: AlmanacDayDto, marks: readonly Mark[], today: string, t: T, formatDate: FormatDate): string; // 狭い幅のマスの読み上げ
```
- `parseMonth`：未指定は今月で `problem: null`。形が `YYYY-MM` でなければ `invalid`、対象期間の外なら `out-of-range`。どちらも今月を返す（7.9）
- `loadAlmanac` と `loadMonthEvents` は、Server では `getServerApiClient()`、Client では `getBrowserApiClient()` を受け取る。失敗は `readApiErrorMessageKey`、例外は `error.fetch`
- 天文現象の名前の文は 030 の `eventTitle` を使う

#### MonthCalendar（Client、`MonthCalendar.tsx`）

| Field | Detail |
|-------|--------|
| Intent | 月の格子、月の移動、狭い幅の格子と選んだ日の要約 |
| Requirements | 7.3–7.10, 12.1–12.3 |

**Contracts**: State [x]

```typescript
interface MonthCalendarProps {
  readonly initialMonth: string;                          // YYYY-MM
  readonly initialAlmanac: LoadResult<AlmanacData>;
  readonly initialEvents: LoadResult<MonthEventsData>;
  readonly today: string;                                 // 日本時間の今日（サーバで決める）
  readonly notice: 'invalid' | 'out-of-range' | null;    // 7.9 の案内
}
// State: { month, almanac: AlmanacData | null, events: MonthEventsData | null, loading, almanacError, eventsError, selected }
```
- 移動（7.6）：「前の月」「今月」「次の月」。押すと前の要求を止め、`history.replaceState` で `?month=` を書き（ほかのパラメータは残す）、暦と天文現象を並行して取り直す。取得できたら描き直し、`calendar.nav.shown` を読み上げの領域に出す
- 範囲の端（7.10）：`canMove` が false のボタンは `disabled`
- 暦の取得の失敗（12.1、12.2）：前の月の格子と月を残し、格子の上に 030 の `LoadError`（`role="alert"`）。URL は失敗した月を書かない
- 天文現象だけの失敗（12.3）：格子は描き、現象の印を出さず、`calendar.events-unavailable` を格子の上に出す
- 表示（7.3、7.8）：PC は `table`（caption は見えなくし、曜日の見出しは月曜から）。600px 未満は CSS で小さなマスの `table[role=grid]` に切り替え、矢印キー（±1 日、±7 日）と Home／End で選び、選んだ日の要約（`DayCell` の full と日の詳細へのリンク）を格子の下に出す。最初に選ぶ日は、今日がその月にあれば今日、なければ 1 日
- 土日・祝日（7.3）：マスに `data-weekday` と `data-holiday` を付け、色に加えて曜日の文字と祝日の名前（狭い幅では「祝」の文字）で示す
- 構造と CSS のクラスの意味は、モック集の `mk-month-calendar`、`mk-day-cell`、`mk-calendar__legend` に合わせる（値はトークンだけ）

#### 表示の部品（要約）
- **DayCell**（3.3, 4.4, 6.3, 6.5, 7.4, 7.5, 7.7）：full は日付（日の詳細へのリンク）、曜日、今日の印、祝日の名前と「予定」、六曜、旧暦の日付、相の印と名前（相の日だけ）、月齢、印の一覧。compact は日付、「祝」、相の印、印の記号だけで、全体を `dayLabel` で読み上げる
- **CalendarLegend**（7.5）：祝日、予定の祝日、◆ 二十四節気、◇ 七十二候（始まりの日）、■ 雑節、★ 天文現象、4 つの相
- **MoonIcon**（3.3, 3.4）：相の印（● ◐ ○ ◑）と、月齢から描く月の形（SVG、装飾として `aria-hidden`。月齢は文字で出す）
- **AlmanacSummary**（4.5, 8.2, 8.3）：`dl` で六曜、旧暦、月齢（相の日は相の印と名前、それ以外は月の形）、二十四節気（節気の日だけ）、七十二候（「名前（n日目）」）、雑節（ある日だけ）、祝日（ある日だけ、予定の印）
- **AlmanacNotes**（10.1, 10.2）：`accuracy.verified` が false なら `almanac.note.unverified`、表示する日に `lunar.ambiguous` があれば `almanac.note.lunar-2033`

#### CalendarPage と DayDetailPage（要約）
- **CalendarPage**（`app/calendar/page.tsx`。7.1, 7.2, 7.9, 8.7）：`searchParams.month` を `parseMonth` で読み、月の 1 日〜月末の暦と天文現象を Server で並行して読み込み、`MonthCalendar` に渡す。h1 は `screen.calendar-month.title`、h2 は表示中の年月。title はこれまでどおり `screen.calendar-month.title`
- **DayDetailPage**（`app/calendar/[date]/page.tsx`。8.1–8.7, 12.2）：
  - `date` が `isCalendarDate` でない、または `ALMANAC_RANGE` の外なら `notFound()`（8.6）
  - h1 は日付（`date-long`）、title は `screen.day-detail.title`
  - 「月のカレンダーに戻る」は `/calendar?month=YYYY-MM`（8.5）
  - 「暦」の見出しの下に `AlmanacNotes`、`AlmanacSummary`、030 の `DayEventsSection`（`heading` に「天文現象」の h3 を渡す。現象がない日は見出しごと出ない。8.3）
  - 「日の出・日の入り、月の出・月の入り」の見出しの下に 030 の `RiseSetSection`（`date`、図なし。8.4）
  - 暦の取得の失敗は「暦」の場所に `LoadError`（12.2 を含む）
  - 1 列で並べ、070 が投稿の列を足せるよう、暦と出没を 1 つの `section` にまとめる

#### AttributionSections（`content/attribution.ts`。10.3）
- `almanac` の章：国立天文台 暦計算室「暦要項」「暦象年表」（自由に利用、出典の表示）。注記に「暦の日付と暦の情報は日本時間を基準にしています」と「旧暦 2033 年問題の期間は、閏 11 月を置く案に合わせています」
- `holidays` の章：内閣府「国民の祝日について」（公共データ利用規約 第1.0版）。注記に「祝日は祝日法の規則から求め、この表と照らし合わせています」

## Data Models

### Domain Model
- 値は `AlmanacDay`（1 日）だけで、保存しない。年の境目をまたぐ旧暦の月と候は、1 年の計算の窓を前後に広げて決める
- 不変条件：期間の全日がそろう。旧暦の日は 1〜30。候の日数は 1〜6。`moonPhase` は 1 日に最大 1 つ（同じ日に 2 つの相は起こらない）

### Data Contracts & Integration
- API の応答は `AlmanacDaysResponse`（上）。日付は日本時間の `YYYY-MM-DD`、ID は辞書のキーの末尾と同じ（`rokuyo.{id}`、`sekki.{id}`、`kou.{id}`、`zassetsu.{id}`、`holiday.{id}`、`moon-phase.{id}`）
- 月のカレンダーの天文現象は 030 の `/api/astronomy/events?from&to` の応答をそのまま使い、`date` で日に割り当てる

### 文言のキー（本 spec が足すもの、ja と en）
- `holiday.taiiku-no-hi`、`holiday.kekkon-no-gi-1959`、`holiday.taiso-no-rei`、`holiday.sokuirei-seiden-no-gi`、`holiday.kekkon-no-gi-1993`、`holiday.sokui-no-hi`
- `almanac.note.unverified`（この期間の暦は国立天文台の資料で確かめていない）、`almanac.note.lunar-2033`（旧暦と六曜がひとつに定まらない期間で、閏 11 月の案に合わせている）
- `calendar.month-invalid`（指定された月を表示できないので今月を表示）、`calendar.events-unavailable`（天文現象の印を出せなかった）、`calendar.legend.kou-start`（七十二候の始まりの日）
- `error.almanac-not-computable`
- 出典の章の項目と注記：`attribution.almanac.*`、`attribution.holidays.*`
- すべて `import-mock-messages.test.ts` の `LATER_SPEC_KEYS` に登録する。英訳は glossary の方針（祝日は内閣府の英語の名称に合わせた意訳）

## Error Handling

### Error Strategy
- 入力の誤りは API で `bad_request`。日の詳細の不正な日付は 404。月のカレンダーの不正な月は今月に戻して案内する
- 計算の失敗（`not-computable`）は、対象期間では起こらない想定だが、API で `bad_request` と warn のログにする

### Error Categories and Responses
- 400 `error.validation`／`error.almanac-not-computable`、429 `error.rate-limited`、通信の失敗 `error.fetch`：月のカレンダーと日の詳細で `LoadError`（読み上げられる警告）
- 天文現象の取得だけの失敗：`calendar.events-unavailable`（暦は表示したまま）。日の詳細では 030 の部品がそれぞれの場所に `LoadError` を出す

### Monitoring
- `not-computable` を `logger.warn`（030 と同じ）。それ以外は 020 の要求のログ

## Testing Strategy

### Unit Tests（almanac-core）
- `lunar.test.ts`：朔が 0 時の前後にある月の 1 日、閏月の位置（2023 年の閏 2 月、2025 年の閏 6 月など）、2033 年問題の期間の並びと `ambiguous`、1900〜2100 年で矛盾が起こらないこと（1.1–1.6）
- `rokuyo.test.ts`：各月の 1 日の六曜、閏月、日ごとの進み方（2.1–2.3）
- `moon.test.ts`：正午月齢の丸め、朔の日の月齢、相の日の割り当て（3.1、3.2）
- `solar-terms.test.ts`：節気が 0 時の前後にある日の日付、候の始まりと日数（年をまたぐ候を含む）、節気の候の始まりと節気の日の一致（4.1–4.3）
- `zassetsu.test.ts`：各雑節の定義、社日の同点（午前と午後の両方の例）、二百二十日（5.1–5.6）
- `holidays.test.ts`：規則の各期間の境目、振替休日（2006 年までと 2007 年から）、国民の休日、五輪の年、一度きりの祝日、1948-07-20 より前（6.1、6.2、6.4）
- `almanac.test.ts`：期間の全日がそろい昇順、年をまたぐ期間、範囲の外は `invalid-input`、同じ入力に同じ結果（9.1、9.5）

### Verification Tests（`src/naoj.test.ts`）
- 11.1〜11.7 の各項目（AlmanacVerification）

### API Tests（`almanac.test.ts`）
- 1 か月の応答の形と昇順（9.1）、入力の誤り（from > to、1 年超、不正な日付、範囲の外。9.2）、未ログイン（9.3）、予定の印が `now` で変わる（6.3）、`accuracy.verified`（10.1）、not-computable の扱い（vi.mock）、1 年の応答が基準の時間未満（`perf 9.4`、`PERF_SKIP`／`PERF_BUDGET_MS`）

### Component Tests（`*.test.tsx`、jsdom）
- `DayCell`：full と compact の内容、予定の印、土日・祝日の属性、印の順（3.3、4.4、6.3、6.5、7.4、7.5）
- `MonthCalendar`：月曜始まりの格子、移動と URL、範囲の端の無効、暦の失敗で前の格子を残す、天文現象だけの失敗、狭い幅の選択とキー操作（7.3、7.6–7.10、12.1–12.3）
- `AlmanacSummary`：毎日の項目、値のない項目を出さない、七十二候の形、月の形（3.4、4.5、8.2、8.3）
- `AlmanacNotes`：範囲の外と 2033 年問題（10.1、10.2）
- `month.test.ts`、`day-text.test.ts`：月の検証と格子、文言（7.2、7.9、7.10）
- ページ（`Pages.test.tsx`）：月の指定、不正な月の案内、日の詳細の 404、日英（7.1、7.2、7.9、8.1、8.5、8.6、10.4）
- 030 の `sections.test.tsx`：`heading` を渡したとき、現象がある日だけ見出しが出る

### E2E Tests（`e2e/almanac-calendar.spec.ts`）
- `/calendar` で今月が月曜始まりで出て、次の月に移ると URL に `?month=` が付き、読み込み直さない（7.1、7.3、7.6）
- `/calendar?month=2027-03` で春分の日の祝日と「予定」の印、二十四節気・雑節の印（6.3、7.2、7.5）
- `/calendar?month=1899-12` で今月と案内（7.9）
- 日付から日の詳細に移り、見出しが日付で、七十二候の「n日目」、日月の出没の 4 行、戻るリンク（7.7、8.1–8.5）
- `/calendar/2033-12-25` で 2033 年問題の注記（10.2）、`/calendar/2101-01-01` で 404（8.6）
- 狭い幅で日を選ぶと要約が出る（7.8）。英語の表示（10.4）
- API の 429 と 500 を差し替えて警告を出す（12.1、12.2）

## Security Considerations
- 入力は zod で検証し、期間は 1 年以内に限る。利用回数の制限は 020 のもの。個人の情報を扱わない

## Performance & Scalability
- 目標：1 年の暦の応答が 3 秒以内（9.4）。テストの基準は手元 1 秒、CI 3 秒（030 と同じ `PERF_BUDGET_MS`）。見込みは 100ms 程度（2 年分の計算）
- 月のカレンダーは、最初の月を Server で描き、移動は 1 か月分（暦と天文現象）だけを取り直す
- 保存しない。必要になったら年ごとのメモリのキャッシュを改訂として検討する
