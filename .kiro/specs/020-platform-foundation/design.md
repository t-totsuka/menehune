# Design Document: platform-foundation

## Overview
**Purpose**: 後続のすべての機能の仕様が載るモノレポの土台を作る。開発の側（起動、検査、DB の構造の変更）と、利用者に見える共通の部分（日英の切り替え、テーマ、共通レイアウト、出典表示とプライバシーポリシー、エラーのページ、利用回数の制限）を提供する。

**Users**: 後続の 8 つの spec の開発者は、決まった場所にページ・API の窓口・DB の構造の変更・文言のキーを足す。サイトの利用者は、どのページでも同じヘッダー、フッター、言語とテーマの切り替えを使う。

**Impact**: リポジトリには今、モック集（`mockups/`、npm、ビルドなし）だけがある。本 spec で `apps/`、`packages/`、Docker Compose、pnpm のワークスペースを足す。`mockups/` は変えない（確定版の参照元として残す）。

### Goals
- `docker compose up` の 1 つのコマンドで Web・API・DB が起動し、トップページが日英とライト・ダークで表示される
- 後続の spec が、共通部分を作り直さずに、ページ、API の窓口、DB の変更、文言のキーを足せる
- モック集で承認した見た目（トークン、共通レイアウト、装飾）と辞書を、値を変えずに取り込む
- 文言のキー、トークン、コントラストの取り決めを、検査のコマンドで守る

### Non-Goals
- ログイン、セッション、管理者ロール、ユーザ設定（auth-users）
- 各機能のページの中身、暦・天文の計算、お知らせの仕組み
- 出典表示とプライバシーポリシーの確定した文面
- クラウドへのデプロイ、本番用のコンテナイメージ、監視
- 日英以外の言語の文言

## Boundary Commitments

### This Spec Owns
- リポジトリの構成（pnpm のワークスペース、`apps/web`、`apps/api`、`packages/*`）と、共通の tsconfig、ESLint、Vitest、Playwright の設定、ルートの検査のコマンド
- 開発環境（Docker Compose の `db`、`migrate`、`api`、`web`）、環境変数の読み込みと検証、`.env.example`
- DB の接続、DB の構造の変更の生成と適用の仕組み、記録の表 `platform.schema_migrations`、PostGIS の拡張機能を作る最初の変更
- i18n（辞書、キーの規約と検査、`t`、日付の書式、言語の一覧、言語の決定と保存）
- デザイントークン（`tokens.css`）とコントラスト・トークンの検査
- 共通レイアウト（ヘッダー、スキップリンク、未ログインの案内の帯、フッター、装飾）と、テーマの決定と保存
- ログイン状態とお知らせの件数の**差し込み口**（型と既定の実装）
- 準備中のページ、見つからないページ、サーバのエラーのページ
- 出典表示とプライバシーポリシーのページと、その章立てのデータ
- API の土台（アプリの組み立て、共通のエラーの形、利用回数の制限、稼働の確認の窓口）と、Web から API を呼ぶ型付きのクライアント

### Out of Boundary
- ログイン状態、管理者か、表示名を**求める処理**（auth-users が差し込み口の中身を書き換える）
- お知らせの未読の件数を**数える処理**（posts-comments が差し込み口の中身を書き換える）
- 機能のページ（`/calendar` などの準備中のページを置き換える）、機能の API の窓口、機能の表
- 出典表示の各項目とプライバシーポリシーの各章の文面（各 spec が章立てのデータに書き足す）
- 設定画面での言語とテーマの選択（auth-users。本 spec の保存の仕組みを呼ぶ）
- 暦と天文の計算のパッケージ（astronomy-events が `packages/astro-core` を作る）

### Allowed Dependencies
- 上流：ui-mockups の成果（`mockups/assets/css/tokens.css`、`mockups/assets/i18n/messages.*.js`、`mockups/tools/contrast-pairs.json`、画面の構成と文言）。**読んで移すだけで、`mockups/` を書き換えない**
- 外部：Technology Stack の表の版に固定したライブラリ、Docker イメージ `postgis/postgis:18-3.7`、`node:24-bookworm-slim`
- 依存の向き（違反は誤りとして扱う）：
  - `packages/shared` → なし
  - `packages/i18n`、`packages/design-tokens` → `packages/shared` だけ
  - `packages/db` → `packages/shared`
  - `apps/api` → `packages/shared`、`packages/i18n`（型だけ）、`packages/db`
  - `apps/web` → `packages/shared`、`packages/i18n`、`packages/design-tokens`、`apps/api`（`import type` で `AppType` だけ）
  - `packages/*` から `apps/*` への依存と、`apps/api` から `apps/web` への依存は禁止

### Revalidation Triggers
- 差し込み口 `Viewer`、`getViewer()`、`getUnreadNoticeCount(viewer)` の型の変更 → auth-users、posts-comments
- 共通のエラーの形（`ApiErrorBody`、`ErrorCode`）の変更 → API を持つすべての spec
- 辞書のキーの規約、`MessageKey` の作り方、`t` の差し込みの書式の変更 → すべての spec
- トークンの名前の削除と改名 → UI を持つすべての spec
- ルートの URL（`/calendar` など）と、準備中のページの置き換えの規約の変更 → 機能のページを持つ spec
- DB の変更の適用の仕組み、スキーマの名前、記録の表の変更 → DB を使うすべての spec
- 環境変数の名前、Compose のサービス名、ポートの変更 → すべての spec の開発者
- 章立てのデータ（`AttributionSection`、`PrivacySection`）の形の変更 → 外部データまたは個人の情報を使う spec

## Architecture

### Architecture Pattern & Boundary Map

```mermaid
graph TB
    Browser --> Web
    subgraph Compose
        Web[web Next.js]
        Api[api Hono]
        Migrate[migrate one shot]
        Db[db PostgreSQL PostGIS]
    end
    Web -->|rewrite api path| Api
    Web -->|server side fetch with forwarded ip| Api
    Api --> Db
    Migrate --> Db
    subgraph Packages
        Shared[shared]
        I18n[i18n]
        Tokens[design tokens]
        DbPkg[db]
    end
    Web --> I18n
    Web --> Tokens
    Web --> Shared
    Api --> DbPkg
    Api --> Shared
    Migrate --> DbPkg
    DbPkg --> Shared
    I18n --> Shared
```

**Architecture Integration**:
- **Selected pattern**: 画面（Next.js）と API（Hono）を分け、共有のコードを `packages/` に置くモノレポ。roadmap の決定どおり
- **Domain boundaries**: `apps/web` は描画と利用者の状態（言語、テーマ）、`apps/api` は HTTP の窓口と横断の処理（エラー、利用回数の制限）、`packages/db` は DB の接続と変更、`packages/i18n` は文言と日付。機能の spec は、各 app の `features/` か `app/` の下と、自分の `packages/*` に足す
- **Existing patterns preserved**: モック集の依存の向き（型 → データ → 基盤 → 部品 → 画面）、正本を 1 つにする（辞書、トークン、画面の登録）、取り決めを検査で守る
- **Steering compliance**: TypeScript strict、トークン以外の値の禁止、日英のキーの一致、日本時間の 24 時間表記、WSL の Linux 側と named volume。**steering との違い**：next-intl を使わない（理由は research.md と後述の i18n の項）。設計の承認後に tech.md を直す

**通信の経路**:
- ブラウザ → Web：ページ。ブラウザ → Web の `/api/*` → API：Next.js の rewrites で同じ origin に見せる（後続の auth-users の Cookie を同じ origin で扱うため）
- Web のサーバ → API：`API_INTERNAL_URL` へ直接。利用者の IP を `X-Forwarded-For` で渡す
- API は、`TRUSTED_PROXIES` に入っている転送元からの `X-Forwarded-For` だけを送り手の判定に使う

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| Runtime | Node.js 24（LTS） | すべての app とツール | WSL の Node v24 と、イメージ `node:24-bookworm-slim` を合わせる |
| Package manager | pnpm 12.28 | ワークスペース | `packageManager` で固定。`mockups/` はワークスペースに入れない（npm のまま） |
| Language | TypeScript 6.0.x | 型 | typescript-eslint が `<6.1` のため 7.x は使わない |
| Frontend | Next.js 16.5、React 19.3 | 画面、SSR、rewrites | App Router。middleware（proxy）は使わない |
| i18n | 自前 `@menehune/i18n` | 辞書、`t`、日付の書式 | next-intl を採らない理由は research.md |
| Backend | Hono 4.13.x、@hono/node-server 2.1 | API | hono 5 は hono-rate-limiter が未対応のため見送る |
| Validation | zod 4.6、@hono/zod-validator 0.9 | 環境変数と API の入力の検証 | |
| Rate limit | hono-rate-limiter 0.5 | 利用回数の制限 | 保存先はメモリ |
| Data | PostgreSQL 18 + PostGIS 3.7、drizzle-orm 0.45、drizzle-kit 0.31、postgres（postgres.js）4.3 | DB、変更の生成 | 変更の適用は自前の仕組み |
| Lint | ESLint 10、typescript-eslint 8.75 | 静的解析 | flat config |
| Test | Vitest 5.1、@playwright/test 1.65 | 単体・結合、E2E | |
| Dev runner | tsx | API の開発時の起動（watch） | |
| Infrastructure | Docker Compose（WSL2） | 開発環境 | `db` の PGDATA は named volume。ホストに要るのは Docker だけ（Node と pnpm はコンテナの中） |
| E2E runtime | `mcr.microsoft.com/playwright:v1.65.2-noble` | E2E を Compose の中で実行する | ブラウザ入りのイメージなので、ブラウザのダウンロードが要らない |

## File Structure Plan

### Directory Structure
「（既存）」の付いたものは本 spec では変えない。それ以外は本 spec で作る。

```
/
├── mockups/                      # （既存）確定版の UI モック集。変えずに残す。npm のまま（pnpm のワークスペースに入れない）
│   ├── assets/css/tokens.css     #   → packages/design-tokens/tokens.css に値を変えずに写す（写した後、正本は packages 側）
│   ├── assets/i18n/messages.*.js #   → packages/i18n/messages/*.json に移す（import-mock-messages.ts）
│   ├── tools/contrast-pairs.json #   → packages/design-tokens/contrast-pairs.json に写す
│   ├── tools/check-*.mjs         #   → packages/*/scripts/check-*.ts の移植の元
│   └── tests/helpers/layout-checks.mjs  #   → e2e/helpers/layout.ts の移植の元
├── .kiro/                        # （既存）steering と仕様
├── 要求仕様.md                   # （既存）
├── package.json                  # ルートのスクリプト：dev、typecheck、lint、test、test:integration、test:e2e、check、db:generate、db:migrate
├── pnpm-workspace.yaml           # apps/*、packages/*（mockups は含めない）
├── tsconfig.base.json            # strict、noUncheckedIndexedAccess、moduleResolution bundler
├── eslint.config.mjs             # flat config。依存の向きを no-restricted-imports で守る
├── vitest.workspace.ts           # unit（外部なし）と integration（DB が要る）の 2 つのプロジェクト
├── playwright.config.ts          # baseURL は環境変数 E2E_BASE_URL（Compose の中では http://web:3000）
├── compose.yaml                  # deps、db、migrate、api、web、e2e（プロファイル e2e のときだけ）
├── docker/dev.Dockerfile         # node:24-bookworm-slim + corepack pnpm。deps、migrate、api、web が共有
├── .env.example                  # 環境変数の名前と説明（秘密の値なし）
├── docs/development.md           # 起動、検査、機能の足し方、規約（手順書）
├── e2e/                          # Playwright のテスト（共通レイアウト、言語、テーマ、エラー、はみ出し）
│   └── helpers/layout.ts         # はみ出しの検査（モック集の layout-checks を移す）
├── packages/
│   ├── shared/src/
│   │   ├── errors.ts             # ErrorCode、ApiErrorBody（Web と API の共通のエラーの形）
│   │   └── env.ts                # parseEnv（zod で検証し、足りない変数の名前を出して終了）
│   ├── i18n/
│   │   ├── messages/ja.json      # 辞書の正本（モック集から移す）
│   │   ├── messages/en.json
│   │   ├── src/locales.ts        # 使える言語の一覧（LOCALES）と表示名のキー
│   │   ├── src/messages.ts       # 辞書の読み込み、MessageKey 型、Messages 型
│   │   ├── src/translate.ts      # createTranslator（{name} の差し込み、⟦key⟧）
│   │   ├── src/format-date.ts    # formatDate（日本時間、6 つの書式、別のタイムゾーンの表示）
│   │   ├── src/negotiate.ts      # negotiateLocale（Cookie の値と Accept-Language から言語を決める）
│   │   └── scripts/
│   │       ├── check-i18n.ts     # キーの集合の一致とキーの規約の検査
│   │       └── import-mock-messages.ts # モック集の辞書を JSON に移す（一度だけ実行し、結果をコミット）
│   ├── design-tokens/
│   │   ├── tokens.css            # トークンの正本（モック集から値を変えずに移す）
│   │   ├── contrast-pairs.json   # コントラストを確かめる組（モック集から移す）
│   │   └── scripts/
│   │       ├── check-contrast.ts # 組ごとのコントラストと、2 つのダークの定義の一致
│   │       └── check-tokens.ts   # apps/web の CSS のトークン以外の値の検出
│   └── db/
│       ├── drizzle.config.ts     # drizzle-kit の設定（out は migrations/）
│       ├── migrations/           # drizzle-kit が作る SQL と meta/_journal.json
│       │   └── 0000_platform.sql # PostGIS の拡張機能、スキーマ platform（--custom で作る）
│       └── src/
│           ├── client.ts         # createDb（postgres.js + drizzle）、checkDb
│           ├── schema/index.ts   # 各 spec のスキーマを再び書き出す入口（本 spec は空）
│           ├── migrator.ts       # runMigrations（変更ごとのトランザクション、記録、失敗の名前）
│           └── migrate-cli.ts    # db:migrate の入口
└── apps/
    ├── api/                      # package.json の exports に "./app"（AppType の型だけを Web に見せる）
    │   └── src/
    │       ├── env.ts                # API の環境変数のスキーマ
    │       ├── app.ts                # createApp（ミドルウェアとルートの組み立て）。AppType を書き出す
    │       ├── server.ts             # Node のサーバの起動
    │       ├── http/errors.ts        # ApiError、onError と notFound の処理、エラーの応答を作る関数
    │       ├── http/client-ip.ts     # 信頼する転送元を考えて送り手の IP を決める
    │       ├── http/rate-limit.ts    # 窓口の種類ごとの利用回数の制限
    │       ├── http/logger.ts        # 構造化したログ（JSON 1 行）
    │       └── routes/health.ts      # GET /api/health
    └── web/
        ├── next.config.ts        # rewrites（/api/* → API）
        └── src/
            ├── env.ts            # Web の環境変数のスキーマ
            ├── platform/
            │   ├── preferences.ts     # 言語とテーマの Cookie の読み書き（サーバ）
            │   ├── preference-actions.ts # Server Action：setLocale、setTheme
            │   ├── i18n-server.ts     # getLocale、getT（サーバ）
            │   ├── i18n-client.tsx    # I18nProvider、useT、useFormatDate
            │   ├── viewer.ts          # 差し込み口：Viewer、getViewer（auth-users が引き継ぐ）
            │   ├── notices.ts         # 差し込み口：getUnreadNoticeCount（posts-comments が引き継ぐ）
            │   ├── api-client.ts      # hc<AppType> のクライアント（サーバ用・ブラウザ用）
            │   ├── api-client.test-d.ts # 型テスト：API の応答に無い項目を読むと失敗する（2.4）
            │   └── api-error.ts       # API のエラーの応答から文言のキーを決める
            ├── content/
            │   ├── attribution.ts     # 出典表示の章立てのデータ
            │   └── privacy.ts         # プライバシーポリシーの章立てのデータ
            ├── styles/
            │   ├── base.css           # 要素の基本（モック集の base.css を移す）
            │   └── utilities.css      # 視覚的に隠す等の共通クラス
            ├── components/shell/      # 共通レイアウトの部品（部品ごとに .tsx と .module.css）
            │   ├── SiteHeader.tsx     # ロゴ、お知らせ、メニュー、言語・テーマの切り替え、アカウント
            │   ├── MenuToggle.tsx     # 狭い幅のメニューの開閉（Client。Escape で閉じる）
            │   ├── SkipLink.tsx
            │   ├── LocaleSwitch.tsx   # Client。保存できないときの案内
            │   ├── ThemeSwitch.tsx    # Client
            │   ├── GuestNoticeBand.tsx
            │   ├── SiteFooter.tsx
            │   ├── Starfield.tsx      # ヘッダーの装飾（aria-hidden、動かない）
            │   ├── PendingPage.tsx    # 準備中のページの中身
            │   ├── PendingNote.tsx    # 章の文面を準備中であることの表示
            │   └── nav-items.ts       # メインメニューの項目と URL、現在のページの判定
            └── app/
                ├── layout.tsx         # <html lang data-theme>、トークンの読み込み、Provider、共通レイアウト
                ├── page.tsx           # トップ（準備中）
                ├── not-found.tsx
                ├── error.tsx          # 共通レイアウトの中のサーバのエラー
                ├── global-error.tsx   # layout 自体が失敗したときの最後の手段
                ├── attribution/page.tsx
                ├── privacy/page.tsx
                └── {calendar,astro-events,star-chart,my-posts,settings,login,admin}/page.tsx  # 準備中
```

**mockups/ の扱い**：
- ルートの検査（tsconfig の `include`、ESLint の `ignores`、Vitest、Playwright の `testDir`、`check-tokens` の対象）は `mockups/` を含めない。モック集の検査は、これまでどおり `mockups/` の中の `npm run check` などで行う
- 写したあとの正本は `packages/` 側にする。モック集の値を後から変えても、製品には自動で反映しない（モック集は承認した時点の記録として残す）。製品の見た目や文言を変えるときは `packages/` 側を直す
- `mockups/` から製品のコードへの参照（import、相対パス）はしない。移すときに一度読むだけ

**テストの置き場所**：単体テストと結合テストは、対象のファイルの隣に `*.test.ts`（DB が要るものは `*.int.test.ts`）。型テストは `*.test-d.ts`。E2E は `e2e/*.spec.ts`

**機能の足し方（後続の spec の規約）**:
- ページ：`apps/web/src/app/{route}/page.tsx` の準備中のページを置き換える。部品は `apps/web/src/features/{spec}/` に置く
- API：`apps/api/src/routes/{spec}.ts` を作り、`app.ts` の `.route()` のチェーンに 1 行足す
- DB：`packages/db/src/schema/{spec}.ts` を作り、`schema/index.ts` から書き出す。スキーマ（PostgreSQL の schema）は機能ごとに分けず `public` を使う。`platform` は本 spec だけが使う
- 文言：`packages/i18n/messages/{ja,en}.json` の両方にキーを足す
- 共有の計算：`packages/{name}/` を作る（`packages/astro-core` など）

### Modified Files
- `.gitignore` — `node_modules/`、`.next/`、`.env`、`test-results/`、`playwright-report/` を足す
- `.kiro/steering/tech.md` — 設計の承認後に、next-intl を自前の i18n に、API を Hono に直す（タスクの最後で行う）

## System Flows

### 言語の決定と切り替え

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Web
    B->>W: GET page with cookies and Accept-Language
    W->>W: negotiateLocale cookie then Accept-Language then ja
    W-->>B: HTML with html lang and dictionary
    B->>W: Server Action setLocale en
    W-->>B: Set-Cookie locale en
    B->>B: check document cookie
    alt cookie saved
        B->>W: router refresh same URL
        W-->>B: HTML in en
    else cookie not saved
        B->>B: show not saved notice near switch
    end
```

- `negotiateLocale`：Cookie `locale` が使える言語ならそれを使う。なければ Accept-Language を q の高い順に見て、使える言語のうち最初に出てくるものが `en` なら `en`、それ以外は `ja`（4.1）
- 切り替えは URL を変えない（4.2）。保存できたかは、Server Action のあとに `document.cookie` に `locale=` があるかで確かめる（Cookie は HttpOnly にしない）。保存できないときは再描画せず、切り替えの近くに `toggle.lang.not-saved` を出す（4.6）

### テーマ
- Cookie `theme` が `light` か `dark` なら、サーバが `<html data-theme>` を付けて返す。`system` か Cookie がないときは付けず、`tokens.css` の `prefers-color-scheme` に任せる（8.1、8.2、8.4）
- 切り替えは、Client で `data-theme` をすぐに書き換え、Server Action で Cookie を保存する。保存できなくても、そのページの表示は切り替わる（8.3）

### DB の変更の適用

```mermaid
flowchart TB
    Start[db migrate] --> Lock[advisory lock]
    Lock --> Ensure[create platform schema_migrations if missing]
    Ensure --> Read[read journal]
    Read --> Next{pending migration}
    Next -->|none| Done[exit 0]
    Next -->|yes| Tx[begin transaction apply SQL insert record]
    Tx -->|ok| Commit[commit] --> Next
    Tx -->|error| Rollback[rollback print name and error] --> Fail[exit 1]
```

- 同時に 2 つ動かないよう、`pg_advisory_lock` で守る。最初の変更（`0000_platform`）が PostGIS の拡張機能を作るので、記録の表を作る前に `CREATE SCHEMA IF NOT EXISTS platform` を実行する
- Compose の `migrate` は、起動のたびに一度だけ動き、成功したら `api` が起動する

### 開発環境の起動の順

```mermaid
flowchart LR
    Deps[deps pnpm install] --> Migrate[migrate]
    Db[db healthy] --> Migrate
    Migrate --> Api[api healthy]
    Deps --> Web[web]
    Api --> Web
    Web --> E2e[e2e profile only]
```

- `deps`：使い捨てのサービス。`pnpm-lock.yaml` はコミットしておく（最初のタスクで作る）。リポジトリ（bind mount）で `pnpm install --frozen-lockfile` を実行して終わる。pnpm のストアは named volume `pnpm-store` に置き、2 回目からは速い。`node_modules` はリポジトリの中にできるので、ホストのエディタからも型が見える
- `migrate`、`api`、`web` は `depends_on: deps: condition: service_completed_successfully` で待つ。`deps` が失敗したら、ほかは起動しない
- `e2e`：プロファイル `e2e` のときだけ動く。Playwright のイメージで、リポジトリを bind mount し、`web` が healthy になってから `pnpm exec playwright test` を実行する。実行のコマンドは `docker compose --profile e2e run --rm e2e`（ホストに pnpm があれば、ルートの `pnpm test:e2e` が同じものを呼ぶ）
- ホストで pnpm を使うのは任意（エディタ以外の作業は `docker compose run --rm api pnpm …` でもできる）。手順書には、ホストに要るのは Docker だけと書く

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1 | 1 つのコマンドで 3 サービスを起動 | DevEnvironment | compose.yaml | — |
| 1.2 | 再起動してもデータを保つ | DevEnvironment | named volume `pgdata` | — |
| 1.3 | 設定は環境変数 | EnvConfig | `parseEnv` | — |
| 1.4 | 見本の環境変数のファイル | DevEnvironment | `.env.example` | — |
| 1.5 | 足りない変数で起動を止める | EnvConfig | `parseEnv` | — |
| 1.6 | DB に接続できないとき異常 | HealthRoute、DbClient | `GET /api/health` | — |
| 1.7 | 稼働の確認の窓口 | HealthRoute | `GET /api/health` | — |
| 2.1 | 決まった場所に分ける構成 | Workspace | File Structure Plan | — |
| 2.2 | 共有のパッケージを足せる | Workspace | pnpm workspace | — |
| 2.3 | 検査をそれぞれ 1 つのコマンドで | Workspace | ルートのスクリプト | — |
| 2.4 | API と Web の形の不一致で型検査が失敗 | ApiClient、ApiApp | `AppType`、`hc` | — |
| 2.5 | 検査の例を含み成功する | Workspace | 各パッケージのテスト | — |
| 2.6 | 手順書 | Workspace | `docs/development.md` | — |
| 3.1 | 未適用の変更を順に適用 | Migrator | `runMigrations` | DB の変更の適用 |
| 3.2 | 空の DB から同じ構造 | Migrator | `runMigrations` | DB の変更の適用 |
| 3.3 | 記録して 2 回適用しない | Migrator | `platform.schema_migrations` | DB の変更の適用 |
| 3.4 | 失敗の名前を出し、変化を残さない | Migrator | `MigrationResult` | DB の変更の適用 |
| 3.5 | 位置の計算を DB で行える | Migrator | `0000_platform.sql` | — |
| 4.1 | 初めての言語の決定 | LocaleNegotiation | `negotiateLocale` | 言語 |
| 4.2 | URL を変えずに切り替え | LocaleSwitch、PreferenceStore | `setLocale` | 言語 |
| 4.3 | 選んだ言語を優先 | PreferenceStore、LocaleNegotiation | Cookie `locale` | 言語 |
| 4.4 | ページの言語の属性 | RootLayout | `<html lang>` | — |
| 4.5 | 利用者の文を翻訳しない | I18nCore | 規約（`t` は固定の文言だけ） | — |
| 4.6 | 保存できないときの案内 | LocaleSwitch | `toggle.lang.not-saved` | 言語 |
| 5.1 | 固定の文言は辞書から | I18nCore、I18nWeb | `t`、`MessageKey` | — |
| 5.2 | 日英のキーの集合の一致 | I18nCheck | `check-i18n` | — |
| 5.3 | キーの規約 | I18nCheck | `check-i18n` | — |
| 5.4 | 3 つ目の言語を足せる | I18nCore、LocaleSwitch | `LOCALES` | — |
| 5.5 | モック集の辞書を引き継ぐ | I18nCore | `messages/*.json` | — |
| 6.1 | 日本時間で表示 | I18nCore | `formatDate` | — |
| 6.2 | 24 時間表記 | I18nCore | `formatDate` | — |
| 6.3 | 用語集の書式 | I18nCore | `DateStyle` | — |
| 6.4 | 別のタイムゾーンの表示 | I18nCore | `formatDate` の `timeZone` | — |
| 7.1 | ヘッダーの構成と順 | SiteHeader | `nav-items` | — |
| 7.2 | 現在のページの表示 | SiteHeader | `aria-current` | — |
| 7.3 | 最初の移動先はスキップリンク | SkipLink | — | — |
| 7.4 | 未ログインの帯 | GuestNoticeBand、ViewerSeam | `getViewer` | — |
| 7.5 | ログイン中の表示 | SiteHeader、ViewerSeam | `getViewer` | — |
| 7.6 | 管理者のメニュー | SiteHeader、ViewerSeam | `Viewer.isAdmin` | — |
| 7.7 | お知らせの件数 | SiteHeader、ViewerSeam | `getUnreadNoticeCount` | — |
| 7.8 | フッターのリンク | SiteFooter | — | — |
| 7.9 | 狭い幅のメニュー | MenuToggle | — | — |
| 7.10 | はみ出さない | Shell の CSS | E2E のはみ出しの検査 | — |
| 7.11 | 準備中のページ | PendingPage | 準備中のルート | — |
| 8.1 | テーマの 3 つの選択 | ThemeSwitch、PreferenceStore | Cookie `theme` | テーマ |
| 8.2 | システム設定に合わせる | DesignTokens | `prefers-color-scheme` | テーマ |
| 8.3 | すぐに切り替え、保存 | ThemeSwitch、PreferenceStore | `setTheme` | テーマ |
| 8.4 | 一瞬も別のテーマを出さない | RootLayout | `<html data-theme>` | テーマ |
| 8.5 | モック集と同じトークン | DesignTokens | `tokens.css` | — |
| 8.6 | コントラストの検査 | TokenChecks | `check-contrast` | — |
| 8.7 | トークン以外の値の検査 | TokenChecks | `check-tokens` | — |
| 8.8 | 装飾 | Starfield | — | — |
| 9.1 | 出典表示のページ | AttributionPage | `AttributionSection` | — |
| 9.2 | プライバシーポリシーのページ | PrivacyPage | `PrivacySection` | — |
| 9.3 | 準備中の章 | PendingNote | `bodyKey: null`、`entries: []` | — |
| 9.4 | 未ログインでも表示 | AttributionPage、PrivacyPage | 認証の確認をしない | — |
| 10.1 | 見つからないページ | NotFoundPage | `not-found.tsx` | — |
| 10.2 | サーバのエラーのページ | ErrorPage | `error.tsx` | — |
| 10.3 | API のエラーの共通の形 | ApiErrors | `ApiErrorBody` | — |
| 10.4 | 内部の情報を出さない | ApiErrors | `onError` | — |
| 10.5 | Web はキーから文言を出す | ApiErrorMapping | `apiErrorMessageKey` | — |
| 11.1 | 上限を超えたら 429 と秒数 | RateLimiter | `rate_limited`、`Retry-After` | — |
| 11.2 | Web の案内 | ApiErrorMapping | `error.rate-limited` | — |
| 11.3 | 種類ごとの上限を設定で | RateLimiter、EnvConfig | `RATE_LIMIT_READ`、`RATE_LIMIT_WRITE` | — |
| 11.4 | 稼働の確認は対象外 | RateLimiter | 除外の規則 | — |

## Components and Interfaces

| Component | Domain/Layer | Intent | Req Coverage | Key Dependencies (P0/P1) | Contracts |
|-----------|--------------|--------|--------------|--------------------------|-----------|
| Workspace | Repo | 構成、共通設定、検査のコマンド、手順書 | 2.1–2.3, 2.5, 2.6 | pnpm (P0) | — |
| DevEnvironment | Infra | Compose と開発用のイメージ | 1.1, 1.2, 1.4 | Docker (P0) | — |
| EnvConfig | shared | 環境変数の検証 | 1.3, 1.5, 11.3 | zod (P0) | Service |
| ErrorContract | shared | 共通のエラーの形の型 | 10.3 | — | Service |
| I18nCore | i18n | 辞書、`t`、日付、言語の決定 | 4.1, 4.5, 5.1, 5.4–6.4 | — | Service |
| I18nCheck | i18n | キーの検査 | 5.2, 5.3 | I18nCore (P0) | Batch |
| DesignTokens / TokenChecks | design-tokens | トークンと検査 | 8.2, 8.5–8.7 | — | Batch |
| DbClient | db | 接続と稼働の確認 | 1.6 | postgres.js (P0) | Service |
| Migrator | db | 変更の適用と記録 | 3.1–3.5 | DbClient (P0) | Batch |
| ApiApp | api | アプリの組み立て、AppType | 2.4 | Hono (P0) | API |
| ApiErrors | api | エラーの応答 | 10.3, 10.4 | ErrorContract (P0) | Service |
| RateLimiter | api | 利用回数の制限 | 11.1, 11.3, 11.4 | hono-rate-limiter (P0), ClientIp (P0) | Service |
| HealthRoute | api | 稼働の確認 | 1.6, 1.7 | DbClient (P0) | API |
| PreferenceStore | web | 言語とテーマの保存 | 4.2, 4.3, 8.1, 8.3 | I18nCore (P0) | Service, State |
| I18nWeb | web | サーバとクライアントの `t` | 5.1 | I18nCore (P0) | Service |
| ViewerSeam | web | ログイン状態とお知らせの件数の差し込み口 | 7.4–7.7 | — | Service |
| ApiClient / ApiErrorMapping | web | 型付きのクライアント、エラーの文言 | 2.4, 10.5, 11.2 | ApiApp (P0, 型だけ) | Service |
| RootLayout | web | `<html>`、Provider、共通レイアウトの配置 | 4.4, 8.4 | PreferenceStore (P0) | — |
| SiteHeader ほか Shell の部品 | web UI | 共通レイアウト | 7.1–7.10, 8.8 | ViewerSeam (P0), I18nWeb (P0) | — |
| LocaleSwitch / ThemeSwitch | web UI | 切り替え | 4.2, 4.6, 5.4, 8.1, 8.3 | PreferenceStore (P0) | — |
| PendingPage / PendingNote | web UI | 準備中の表示 | 7.11, 9.3 | I18nWeb (P0) | — |
| AttributionPage / PrivacyPage | web UI | 出典表示とプライバシーポリシー | 9.1–9.4 | content (P0) | — |
| NotFoundPage / ErrorPage | web UI | エラーのページ | 10.1, 10.2 | I18nWeb (P0) | — |

### shared

#### EnvConfig

| Field | Detail |
|-------|--------|
| Intent | 起動時に環境変数を検証し、型の付いた設定を返す |
| Requirements | 1.3, 1.5, 11.3 |

**Contracts**: Service [x]

```typescript
import type { z } from 'zod';

/** 検証に失敗したら、足りない・不正な変数の名前を 1 行ずつ stderr に出して process.exit(1) する */
export function parseEnv<S extends z.ZodObject<z.ZodRawShape>>(
  schema: S,
  source: Readonly<Record<string, string | undefined>>,
  serviceName: string,
): z.infer<S>;
```

環境変数（`.env.example` に載せる）:

| 名前 | 使う側 | 意味 | 例 |
|------|--------|------|----|
| `DATABASE_URL` | api、migrate | DB の接続先 | `postgres://app:app@db:5432/menehune` |
| `API_PORT` | api | API の待ち受けのポート | `8787` |
| `TRUSTED_PROXIES` | api | `X-Forwarded-For` を信頼する転送元（カンマ区切りの IP か CIDR） | `172.16.0.0/12` |
| `RATE_LIMIT_READ` | api | 読むだけの要求の上限（`回数/秒`） | `300/60` |
| `RATE_LIMIT_WRITE` | api | 書き込む要求の上限 | `30/60` |
| `API_INTERNAL_URL` | web | Web のサーバから API への URL | `http://api:8787` |
| `POSTGRES_USER`、`POSTGRES_PASSWORD`、`POSTGRES_DB` | db | DB の初期化 | 開発用の値 |
| `DB_HOST_PORT`、`API_HOST_PORT`、`WEB_HOST_PORT` | compose | DB、API、Web を開くホストの `127.0.0.1` のポート（ほかのプロジェクトとぶつかるときに変える） | `5432`、`8787`、`3000` |

- `.env` は Git の管理外。`compose.yaml` は `env_file: .env` で読む。秘密の値はコードに書かない

#### ErrorContract

**Contracts**: Service [x]

```typescript
export type ErrorCode =
  | 'bad_request'      // 400 入力の誤り
  | 'unauthorized'     // 401 ログインが要る（auth-users が使う）
  | 'forbidden'        // 403 権限がない
  | 'not_found'        // 404
  | 'conflict'         // 409
  | 'rate_limited'     // 429
  | 'internal'         // 500
  | 'unavailable';     // 503 DB に接続できない等

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    /** 利用者向けの文言のキー。@menehune/i18n の MessageKey */
    messageKey: string;
    /** rate_limited のときだけ。次に要求できるまでの秒数 */
    retryAfterSeconds?: number;
    /** bad_request のときだけ。項目ごとの文言のキー */
    fields?: Readonly<Record<string, string>>;
  };
}

export function isApiErrorBody(value: unknown): value is ApiErrorBody;
```

- `messageKey` を `string` にするのは、`packages/shared` が `packages/i18n` に依存しないため。API は `MessageKey` 型の値だけを渡す（`ApiErrors` の関数の引数で型を絞る）

### i18n

#### I18nCore（`@menehune/i18n`）

| Field | Detail |
|-------|--------|
| Intent | 辞書、文言の取り出し、日付の書式、言語の決定を、サーバとブラウザで同じコードで提供する |
| Requirements | 4.1, 4.5, 5.1, 5.4, 5.5, 6.1–6.4 |

**Responsibilities & Constraints**
- 辞書の正本は `messages/{locale}.json`（平らなドット区切りのキー → 文言）。`ja.json` を基準の言語とし、`MessageKey` は `ja.json` のキーから作る
- 差し込みは `{name}` の形だけ。複数形や ICU の書式は使わない（モック集と同じ）
- キーが辞書に無いとき（型を通らない実行時の値）は `⟦key⟧` を返し、開発時だけ console に警告を出す。ほかの言語に代えない（漏れを見えるようにする。モック集と同じ）
- `t` は固定の文言だけに使い、利用者が書いた文は渡さない（4.5。手順書の規約）

**Contracts**: Service [x]

```typescript
export const LOCALES = ['ja', 'en'] as const;          // 5.4：言語を足すときはここと messages/ に足す
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'ja';
/** 言語の切り替えに出す名前（その言語自身で書く） */
export const LOCALE_LABELS: Readonly<Record<Locale, string>>;

export type MessageKey = keyof typeof import('../messages/ja.json');
export type Messages = Readonly<Record<MessageKey, string>>;
export type MessageArgs = Readonly<Record<string, string | number>>;

export function loadMessages(locale: Locale): Messages;
export type Translator = (key: MessageKey, args?: MessageArgs) => string;
export function createTranslator(messages: Messages): Translator;

export type DateStyle = 'date-long' | 'date-short' | 'weekday' | 'time' | 'datetime' | 'month-year';
export interface FormatDateOptions {
  locale: Locale;
  /** 省略時は Asia/Tokyo。Asia/Tokyo 以外を渡すと末尾に「 (GMT-5)」のようなオフセットを付ける（6.4） */
  timeZone?: string;
}
/** value は 'YYYY-MM-DD'（その日付）か ISO 8601 の日時（オフセットなしは日本時間として読む） */
export function formatDate(value: string, style: DateStyle, options: FormatDateOptions): string;

export interface LocaleInput { cookie: string | undefined; acceptLanguage: string | null }
export function negotiateLocale(input: LocaleInput): Locale;
export function isLocale(value: unknown): value is Locale;
```

- `formatDate` の出力はモック集の `i18n.js` の表と同じ（例：ja `2026年11月16日(月) 18:42`、en `Mon, Nov 16, 2026, 18:42`）。`hourCycle: 'h23'` で 24 時間表記（6.2）
- 英語以外の言語を足すとき：`messages/{locale}.json`、`LOCALES`、`LOCALE_LABELS`、`formatDate` の組み立て（言語ごとの分岐）の 4 か所。画面のコードは変えない（5.4）

**辞書の移し方（5.5）**
- `mockups/assets/i18n/messages.{ja,en}.js` の全キーを、文言を変えずに JSON に移す。移す処理は一度きりのスクリプト（`packages/i18n/scripts/import-mock-messages.ts`）で行い、結果の JSON をコミットする
- モック集だけで使う文言は移さない：`error.missing-sample`、`footer.note`（架空のデータの断り書き）
- 本 spec で足すキー（ja / en の両方）：`error.server`（サーバのエラー）、`error.rate-limited`（回数の超過）、`error.back-to-top`（トップページへ）、`pending.title`・`pending.body`（準備中のページ）、`pending.section`（章の文面を準備中）、`toggle.lang.not-saved`（保存できない）、`screen.attribution.field.name`・`.provider`・`.license`・`.link`（出典の欄）

#### I18nCheck（`packages/i18n/scripts/check-i18n.ts`）

**Contracts**: Batch [x]
- **Trigger**: `pnpm check`（ルート）
- **Input**: `messages/*.json` のすべて
- **Output**: 違反を `ファイル: 内容` の形で 1 行ずつ出し、1 件でもあれば終了コード 1
- **検査**: すべての言語のキーの集合が `ja.json` と一致する（片方にしかないキーを出す。5.2）。キーが `/^[a-z0-9-]+(\.[a-z0-9-]+)+$/` に合う（5.3）。値が空でない。`LOCALES` と `messages/` のファイルが一致する
- 使われていないキーの警告はしない（後続の spec が使うキーが多いため）。使っているキーが辞書にあることは、`MessageKey` の型検査で守る

### design-tokens

#### DesignTokens / TokenChecks

**Contracts**: Batch [x]
- `tokens.css` はモック集の `tokens.css` を値も名前も変えずに移す（8.5）。ライト（`:root`）、OS に合わせたダーク（`@media (prefers-color-scheme: dark) :root:not([data-theme="light"])`）、手動のダーク（`:root[data-theme="dark"]`）の 3 つの塊を持つ（8.2）
- ワイヤーフレーム用の `wireframe.css` と段階の規則（`data-stage`）は移さない（製品に段階はない）
- `check-contrast.ts`：`contrast-pairs.json` の組を、ライトとダークの両方で計算し、下回る組を出す。2 つのダークの塊の値が一致するかも確かめる（8.6）。モック集の `check-contrast.mjs` を TypeScript に移す
- `check-tokens.ts`：`apps/web/src/**/*.css` と `*.module.css` で、`var(--…)` 以外の色（`#…`、`rgb()`、`hsl()`、色の名前）と寸法（`px`、`rem`、`em`。0 と `100%` 等の割合と、メディアクエリの条件を除く）を出す（8.7）。モック集の `check-tokens.mjs` の規則に合わせる。メディアクエリの幅は CSS のカスタムプロパティを使えないので、`--bp-*` と同じ値であることを検査する
- どちらも `node` で直接実行する（Node 24 の型の除去）。ルートの `pnpm check` から呼ぶ

### db

#### DbClient

**Contracts**: Service [x]

```typescript
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type * as schema from './schema/index';

export type Db = PostgresJsDatabase<typeof schema>;
export interface DbHandle { db: Db; close(): Promise<void> }
export function createDb(databaseUrl: string): DbHandle;

export type DbStatus = { ok: true } | { ok: false; reason: 'unreachable' | 'timeout' };
/** SELECT 1 を 2 秒の制限で実行する */
export function checkDb(handle: DbHandle): Promise<DbStatus>;
```

#### Migrator

| Field | Detail |
|-------|--------|
| Intent | drizzle-kit が作った変更を、変更ごとのトランザクションで順に適用し、記録する |
| Requirements | 3.1–3.5 |

**Contracts**: Batch [x]

```typescript
export interface MigrationResult {
  applied: readonly string[];          // 今回適用した変更の名前（tag）
  skipped: number;                     // 適用済みで飛ばした数
}
export class MigrationError extends Error {
  readonly migration: string;          // 失敗した変更の名前
  readonly cause: unknown;
}
export function runMigrations(databaseUrl: string, migrationsDir: string): Promise<MigrationResult>;
```

- **Trigger**: `pnpm db:migrate`（ルート）、Compose の `migrate` サービス
- **Input**: `packages/db/migrations/meta/_journal.json` の順の `{tag}.sql`
- **記録**: `platform.schema_migrations(tag text primary key, applied_at timestamptz not null default now(), checksum text not null)`。適用済みの変更のファイルが変わっていたら（checksum の不一致）、適用せずに失敗する
- **Idempotency & recovery**: 適用済みは飛ばす（3.3）。失敗したら、その変更のトランザクションを巻き戻し、`migration failed: {tag}` と DB のエラーの文を出して終了コード 1（3.4）。それより前に適用した変更は残る
- 変更の生成は `pnpm db:generate`（`drizzle-kit generate`）。`drizzle-kit migrate` と `push` は使わない（手順書に書く）
- `0000_platform.sql`（3.5）：`CREATE SCHEMA IF NOT EXISTS platform; CREATE EXTENSION IF NOT EXISTS postgis;`

### api

#### ApiApp

**Contracts**: API [x]

```typescript
export interface AppDeps {
  db: DbHandle;
  rateLimit: RateLimitConfig;
  trustedProxies: readonly string[];
  logger: Logger;
}
/** ミドルウェア（ログ、送り手の IP、利用回数の制限）、basePath('/api')、ルートをチェーンで組み立てる */
export function createApp(deps: AppDeps): AppInstance;
export type AppType = ReturnType<typeof createApp>;
```

| Method | Endpoint | Request | Response | Errors |
|--------|----------|---------|----------|--------|
| GET | /api/health | — | 200 `{ status: 'ok', db: 'ok' }` | 503 `ApiErrorBody`（`unavailable`、`messageKey: 'error.fetch'`）。本文は共通の形だけで、接続先や DB のエラーの文を含めない（10.4） |
| * | /api/* の未定義 | — | — | 404 `not_found` |

- ルートは `new Hono().basePath('/api').route('/health', health)` のようにチェーンで足す（型の推論を切らないため。手順書の規約）
- 稼働の確認の 503 のとき、ログに `db unreachable` と理由を出す（1.6）

#### ApiErrors

**Contracts**: Service [x]

```typescript
import type { MessageKey } from '@menehune/i18n';
import type { ErrorCode } from '@menehune/shared';

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly messageKey: MessageKey,
    readonly extra?: { retryAfterSeconds?: number; fields?: Readonly<Record<string, MessageKey>> },
  );
}
/** app.onError に渡す。ApiError はそのまま、それ以外は internal（error.server）にして、詳細はログだけに出す */
export function handleError(err: unknown, c: Context): Response;
/** app.notFound に渡す */
export function handleNotFound(c: Context): Response;
```

- `ErrorCode` と HTTP の状態の対応は `ErrorContract` のコメントのとおり。zod の検証の失敗は `bad_request`（`messageKey: 'error.validation'`）にする
- 応答の本文に、スタックトレース、DB のエラーの文、SQL、接続先、環境変数を入れない（10.4）。ログには入れてよい（ログは利用者に見えない）

#### RateLimiter

**Contracts**: Service [x]

```typescript
export interface RateLimitRule { limit: number; windowSeconds: number }
export interface RateLimitConfig { read: RateLimitRule; write: RateLimitRule }
/** "300/60" の形を読む。parseEnv の zod スキーマから使う */
export function parseRateLimitRule(value: string): RateLimitRule;
export function rateLimitMiddleware(config: RateLimitConfig): MiddlewareHandler;
```

- 窓口の種類：`GET`・`HEAD` は `read`、それ以外は `write`（11.3）。後続の spec が別の種類を要するときは、`RateLimitConfig` に種類を足す（Revalidation Trigger ではなく追加）
- 送り手：`ClientIp` が決めた IP。種類ごとに別に数える
- 超えたとき：429、ヘッダー `Retry-After: {秒}`、本文 `ApiErrorBody`（`rate_limited`、`messageKey: 'error.rate-limited'`、`retryAfterSeconds`）（11.1）
- `/api/health` は数えない（11.4）
- 保存先はメモリ（API は 1 台）。複数台にするときは、hono-rate-limiter の保存先を共有のものに替える

#### ClientIp（`http/client-ip.ts`）
- 直接の接続元が `TRUSTED_PROXIES` に含まれるときだけ、`X-Forwarded-For` の右から見て最初の信頼しない IP を送り手にする。それ以外は直接の接続元
- Web のサーバから API を呼ぶときは、`ApiClient` が利用者の IP を `X-Forwarded-For` に入れる。Next.js の rewrites は `X-Forwarded-For` を付けて転送する

### web

#### PreferenceStore（`platform/preferences.ts`、`platform/preference-actions.ts`）

**Contracts**: Service [x] / State [x]

```typescript
export type ThemePreference = 'system' | 'light' | 'dark';

/** サーバ：Cookie と Accept-Language から決める */
export function getLocale(): Promise<Locale>;
export function getThemePreference(): Promise<ThemePreference>;

/** Server Action：Cookie を保存する。値が不正なら何もせず false */
export async function setLocale(locale: Locale): Promise<boolean>;
export async function setTheme(theme: ThemePreference): Promise<boolean>;
```

- **State model**: Cookie `locale`（`ja` | `en`）と `theme`（`system` | `light` | `dark`）。`Path=/`、`Max-Age=31536000`、`SameSite=Lax`、HttpOnly なし（Client が保存できたかを確かめるため。個人の情報を含まない）、本番の HTTPS では `Secure`
- auth-users は、設定画面からこの 2 つの Server Action を呼ぶ（Adjacent expectations）

#### I18nWeb（`platform/i18n-server.ts`、`platform/i18n-client.tsx`）

**Contracts**: Service [x]

```typescript
// サーバ
export function getT(): Promise<Translator>;
export function getFormatDate(): Promise<(value: string, style: DateStyle, timeZone?: string) => string>;
// クライアント
export function I18nProvider(props: { locale: Locale; messages: Messages; children: React.ReactNode }): React.JSX.Element;
export function useT(): Translator;
export function useLocale(): Locale;
export function useFormatDate(): (value: string, style: DateStyle, timeZone?: string) => string;
```

- `RootLayout` が、その言語の辞書を丸ごと `I18nProvider` に渡す（約 650 キー。ページごとに分けない。小さく保つより、機能の spec が気にせず使えることを優先する）

#### ViewerSeam（`platform/viewer.ts`、`platform/notices.ts`）

| Field | Detail |
|-------|--------|
| Intent | 共通レイアウトが、ログイン状態とお知らせの件数を、提供する spec を知らずに読む |
| Requirements | 7.4–7.7 |

**Contracts**: Service [x]

```typescript
// platform/viewer.ts（auth-users が引き継ぐ）
export type Viewer =
  | { kind: 'guest' }
  | { kind: 'member'; displayName: string; isAdmin: boolean };
/** 本 spec の実装は常に { kind: 'guest' } を返す */
export function getViewer(): Promise<Viewer>;

// platform/notices.ts（posts-comments が引き継ぐ）
import type { Viewer } from './viewer';
/** null はお知らせの機能がないこと（リンクを出さない）。本 spec の実装は常に null */
export function getUnreadNoticeCount(viewer: Viewer): Promise<number | null>;
```

- **Invariants**: 2 つの関数は、例外を投げずに既定の値（`guest`、`null`）を返す。共通レイアウトの表示を、機能の不具合で止めない
- 所有：型と関数の名前（契約）は本 spec。ファイルの中身は、`viewer.ts` を auth-users、`notices.ts` を posts-comments が引き継ぐ。1 つのファイルを 2 つの spec が書き換えることはない
- `notices.ts` は `viewer.ts` の型だけを読む（逆向きの参照はしない）

#### ApiClient / ApiErrorMapping（`platform/api-client.ts`、`platform/api-error.ts`）

```typescript
import type { AppType } from '@menehune/api/app';
export type ApiClient = ReturnType<typeof hc<AppType>>;
/** サーバ用：API_INTERNAL_URL へ。利用者の IP を X-Forwarded-For に入れる */
export function getServerApiClient(): Promise<ApiClient>;
/** ブラウザ用：同じ origin の /api へ */
export function getBrowserApiClient(): ApiClient;

/** ApiErrorBody なら messageKey（辞書にあれば）、それ以外は 'error.fetch' */
export function apiErrorMessageKey(body: unknown): MessageKey;
```

- 2.4 を守る型テスト（`api-client.test-d.ts`）：`/api/health` の応答の型に無い項目を読むと型検査が失敗することを、`@ts-expect-error` で確かめる
- 11.2：`rate_limited` は `error.rate-limited`（「時間をおいて…」）になる

#### Shell の部品（Summary only）
モック集の `mk-site-header`、`mk-site-footer`、`mk-guest-notice band` を React の部品に移す。構成、順、文言のキー、クラスの役割、600px のブレークポイントはモック集と同じにする。部品ごとの CSS は `*.module.css` で、値はトークンだけを使う。

- **SiteHeader**（Server）：`SkipLink`、`Starfield`、ロゴ（`site.name`、`/` へ）、お知らせのリンク（`getUnreadNoticeCount` が `null` でなく、ログイン中のとき。0 件は `notice.label`、1 件以上は `notice.header-unread`。7.7）、`MenuToggle`、メインメニュー（`nav-items.ts`。管理者なら `nav.admin` を足す。7.6）、`LocaleSwitch`、`ThemeSwitch`、アカウント（未ログインは `nav.login` のリンク、ログイン中は `header.signed-in-as` と `nav.settings`。7.4、7.5）
- **現在のページ**（7.2）：`nav-items.ts` が URL の先頭の区切りで項目を決め、`aria-current="page"` を付ける。見た目は下線と太字（色だけに頼らない。モック集と同じ）
- **SkipLink**（7.3）：ヘッダーの最初の要素。`#main-content` へ。フォーカスが当たるまで見えない。`<main id="main-content" tabIndex={-1}>` は `RootLayout` が置く
- **MenuToggle**（Client、7.9）：600px 未満でメニューを隠し、ボタンで開閉する。`aria-expanded`、`aria-controls`。Escape で閉じてボタンにフォーカスを戻す
- **LocaleSwitch**（Client）：`LOCALES` から、言語ごとのボタン（`aria-pressed`、`lang` 属性、`LOCALE_LABELS`）を作る（5.4）。保存できないときは `toggle.lang.not-saved` を `role="status"` で出す（4.6）
- **ThemeSwitch**（Client）：3 つのボタン（`toggle.theme.*`）。押すと `document.documentElement` の `data-theme` を書き換え（`system` は外す）、`setTheme` を呼ぶ
- **GuestNoticeBand**（Server、7.4）：`getViewer()` が `guest` で、ログインのページ（`/login`）でないとき、ヘッダーの直下に `role="region"`、`aria-label={t('guest-notice.band-label')}` の帯を出す。文言は `guest-notice.read-only` と `guest-notice.login`（`/login` へ）
- **SiteFooter**（7.8）：`screen.attribution.title`（`/attribution`）と `screen.privacy.title`（`/privacy`）のリンク。`footer.links` を `aria-label` に使う
- **Starfield**（8.8）：モック集の `HEADER_STARS` の座標を移したインラインの SVG。`aria-hidden="true"`、`focusable="false"`、`pointer-events: none`、アニメーションなし。色は `--color-decor-star`
- **はみ出し**（7.10）：レイアウトの CSS はモック集の `components.css` の該当部分を移す。E2E で確かめる

#### PendingPage / PendingNote（7.11、9.3）
- `PendingPage({ titleKey })`：見出し（そのページの題名のキー。例：`nav.calendar`）と `pending.body`
- 準備中のルート：`/`（題名は `screen.top.title`）、`/calendar`、`/astro-events`、`/star-chart`、`/my-posts`、`/settings`、`/login`、`/admin`。後続の spec がこのファイルを置き換える
- `PendingNote`：章の見出しの下に `pending.section` を出す

#### AttributionPage / PrivacyPage（9.1–9.4）

```typescript
export interface AttributionEntry {
  nameKey: MessageKey;
  providerKey: MessageKey;
  license: string;          // ライセンスの名前（例：'CC BY 4.0'。訳さない固有の名前）
  url: string;              // 提供元へのリンク
}
export interface AttributionSection {
  id: 'almanac' | 'astronomy' | 'holidays' | 'star-chart' | 'map' | 'weather';
  headingKey: MessageKey;   // screen.attribution.{id}
  entries: readonly AttributionEntry[];   // 空なら PendingNote を出す
}
export interface PrivacySection {
  id: 'collected' | 'purpose' | 'location' | 'sharing' | 'retention' | 'cookies' | 'contact';
  headingKey: MessageKey;   // screen.privacy.{id}
  bodyKey: MessageKey | null;             // null なら PendingNote を出す
}
export const ATTRIBUTION_SECTIONS: readonly AttributionSection[];  // 本 spec は 6 章とも entries: []
export const PRIVACY_SECTIONS: readonly PrivacySection[];          // 本 spec は 7 章とも bodyKey: null
```

- 章の順と見出しのキーはモック集と同じ。各 spec は、自分の章の `entries` か `bodyKey` を埋める（文言は辞書に足す）
- モック集の例文（`screen.attribution.*.body`、`screen.privacy.*.body`）は辞書に移すが、本 spec の章立てのデータからは参照しない（確定した文面ではないため）
- どちらのページも `getViewer()` を見ない（9.4）

#### NotFoundPage / ErrorPage（10.1、10.2）
- `not-found.tsx`：`error.not-found` と、`error.back-to-top`（`/` へのリンク）。状態は 404
- `error.tsx`（Client）：`error.server` と `error.back-to-top`。`RootLayout` の中に描くので共通レイアウトが残る。エラーの詳細は出さない（`digest` だけをログに）
- `global-error.tsx`：`RootLayout` 自体が失敗したときだけ。辞書を読めない場合に備え、日英の両方の固定の文を出す（この 1 ファイルだけ辞書の例外。手順書に書く）

## Data Models

### Physical Data Model
本 spec が作る DB の構造は次だけ。機能の表は各 spec が作る。

```sql
CREATE SCHEMA IF NOT EXISTS platform;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE TABLE platform.schema_migrations (
  tag        text PRIMARY KEY,
  checksum   text NOT NULL,          -- SQL ファイルの SHA-256
  applied_at timestamptz NOT NULL DEFAULT now()
);
```
- `schema_migrations` は Migrator が作る（変更のファイルには入れない）。`0000_platform.sql` はスキーマと拡張機能だけ

### Data Contracts & Integration
- API の応答は JSON。エラーはすべて `ApiErrorBody`（10.3）
- 日時は ISO 8601 の文字列（オフセット付き）で受け渡す。表示の書式は Web の `formatDate` だけが決める

## Error Handling

### Error Strategy
- **起動時**：環境変数が足りないときは、`parseEnv` が変数の名前を出して終了する（1.5）。DB に接続できなくても API は起動し、稼働の確認が 503 を返す（1.6。Compose の再起動で回復できるように）
- **API の実行時**：`ApiError` は共通の形で返す。想定外の例外は `internal` にして、詳細はログだけに出す（10.3、10.4）
- **Web の描画時**：存在しないページは `not-found.tsx`、描画中の例外は `error.tsx`（10.1、10.2）。API のエラーは `apiErrorMessageKey` で文言にする（10.5）
- **差し込み口**：`getViewer` と `getUnreadNoticeCount` は失敗しても既定の値を返す（共通レイアウトを止めない）

### Monitoring
- API は 1 行の JSON でログを出す（`level`、`time`、`msg`、`method`、`path`、`status`、`durationMs`。エラーのときは `err`）。Web は Next.js の標準のログ
- 稼働の確認：Compose の `healthcheck` で、`db` は `pg_isready`、`api` は `GET /api/health`

## Testing Strategy

### Unit Tests（Vitest、外部なし）
- `negotiateLocale`：Cookie が `en` なら en。Cookie が不正なら Accept-Language を見る。`fr, en;q=0.8` は en、`fr, ja;q=0.9, en;q=0.8` は ja、ヘッダーなしは ja（4.1、4.3）
- `createTranslator`：`{name}` の差し込み、無いキーは `⟦key⟧`（5.1）
- `formatDate`：モック集の表の 6 つの書式を日英で。端末のタイムゾーンを `America/New_York` にしても日本時間で出る。`timeZone: 'America/New_York'` でオフセットが付く（6.1–6.4）
- `parseEnv`：足りない変数の名前を出して終了する（`process.exit` を差し替えて確かめる。1.5）
- `parseRateLimitRule`、`ClientIp`：信頼しない転送元の `X-Forwarded-For` を無視する
- `nav-items`：URL から現在の項目を決める（7.2）

### Integration Tests（Vitest。API は `app.request()`、DB は Compose の `db`）
- `GET /api/health`：DB があれば 200、接続先を壊した `DbHandle` なら 503 で共通の形、本文に接続先の文字列を含まない（1.6、1.7、10.4）
- 利用回数の制限：上限 2 回の設定で 3 回目が 429、`Retry-After` と `retryAfterSeconds` がある。`/api/health` は何回でも 200。`GET` と `POST` は別に数える（11.1、11.3、11.4）
- 想定外の例外を投げるテスト用のルートで、500 の本文が共通の形で、例外の文を含まない（10.3、10.4）
- Migrator：空の DB に適用すると PostGIS が使え（`SELECT PostGIS_Version()`）、2 回目は何も適用しない。わざと失敗する変更を足した一時的なディレクトリで、失敗した名前が出て、その変更の表が残らない。適用済みのファイルを変えると失敗する（3.1–3.5）

### Static Checks（`pnpm check`）
- `check-i18n`：日英のキーの一致、キーの規約（5.2、5.3）。わざと壊した辞書で失敗することを単体テストで確かめる
- `check-contrast`、`check-tokens`：違反の見本で失敗することを単体テストで確かめる（8.6、8.7）
- 型テスト：API の応答に無い項目を読むと失敗する（2.4）

### E2E Tests（Playwright。Compose のプロファイル `e2e` の中で実行。`pnpm test:e2e`）
- 共通レイアウト：トップで最初の Tab がスキップリンク、ヘッダーの順、未ログインの帯、フッターのリンク。準備中のページの見出し。`/login` では帯が出ない（7.1–7.4、7.8、7.11）
- 言語：`Accept-Language: en` で開くと英語。切り替えると URL が同じまま日本語になり、別のページに移っても、開き直しても日本語。`<html lang>` が一致する。Cookie を拒む設定（`context.route` で `Set-Cookie` を落とす）で、案内が出て表示が変わらない（4.1–4.4、4.6）
- テーマ：ダークを選んで再読み込みすると、最初の HTML に `data-theme="dark"` がある（JS を止めた状態でも）。`colorScheme: 'dark'` の端末で「システム設定に合わせる」ならダークの背景色（8.1–8.4）
- はみ出し：360、600、960、1280、1920px × 日英 × ライト・ダークで、トップ・出典表示・プライバシーポリシー・見つからないページの横のはみ出しがない（7.10）
- 狭い幅のメニュー：開いて Escape で閉じ、フォーカスがボタンに戻る（7.9）
- 見つからないページ：存在しない URL で 404 と、トップへのリンク（10.1）

### Operational Check（手順書のとおりに実行して確かめる）
- `node_modules` のない状態から `docker compose up` で、`deps` と `migrate` が終わり、3 つのサービスが起動し、トップが開く。DB に行を入れて `down`（`-v` なし）→ `up` で行が残る（1.1、1.2）

## Security Considerations
- 秘密の値は `.env`（Git の管理外）だけに置く。`.env.example` には開発用の値と説明だけ
- Compose で外に開くポートは `127.0.0.1` に限る（web 3000、api 8787、db 5432）
- 送り手の IP は信頼する転送元からだけ受け取る（利用回数の制限のすり抜けを防ぐ）
- Cookie `locale`、`theme` は個人の情報を含まない。プライバシーポリシーの Cookie の章は、auth-users が Cookie を足すときに書く

## Performance & Scalability
- 目標：開発環境で、トップページの応答（サーバの描画）が 500ms 以内、`/api/health` が 100ms 以内（DB が正常なとき）
- 利用回数の制限の保存先はメモリで、API は 1 台を前提にする。複数台にするときは保存先を替える（Revalidation Trigger ではなく運用の変更）
