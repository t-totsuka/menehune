# Project Structure

## Organization Philosophy

仕様（spec）ごとに作り、仕様はデータの持ち主の境界で分ける（users、posts と comments、post_locations と weather、reports と appeals、likes）。暦（日単位の暦注）と天文（時刻付きの現象）は、同じ計算ライブラリを使うが、使う人と出力の形が違うので別の仕様にする。星図は描画の責務として独立させる。

複数の仕様が関わる継ぎ目は、1 か所に集める。
- **暦と天文の計算**: 共有パッケージ `packages/astro-core` の契約（`@menehune/astro-core/contract` の型と定数。入力は日時・タイムゾーン・緯度経度、時刻は UTC の ISO 8601）。暦（almanac-calendar）は二十四節気と朔をここから求める
- **API のエラーの形**: `@menehune/shared` がエラーのコードと応答の形を持ち、API と Web の両方が参照する
- **投稿の可視性**: 判定は `apps/api/src/posts/visibility.ts` の 1 か所に集める。SQL の条件（`visiblePostsCondition`、`shownCommentsCondition`、`noticeablePostsCondition`）と、行の状態の分類（`classifyPost`、`postStatus`、`isCommentShown`、`isPostNoticeable`）の両方をここに置き、同じ fixture で両方を確かめる。一覧、件数、詳細、お知らせは、ここの関数を使い、`deleted_at` や `hidden_at` の条件を直接書かない。moderation-reports は `posts/moderation-flags.ts` の `ModerationFlags` で一時非表示の印（`hidden_at`）を書くだけにする
- **管理者ロール**: auth-users が定義し、ほかの仕様は参照するだけにする。API は `apps/api/src/http/member.ts` の `memberMiddleware`、`requireMember`（401）、`requireAdmin`（403）、`sameOriginGuard`（変更の要求の Origin の検査）を自分のルートで `use` する
- **退会**: auth-users の `MemberStore.withdraw` が、1 つのトランザクションで `WithdrawalStep`（`apps/api/src/auth/members.ts`）を順に呼んでから会員を消す。会員のデータを持つ仕様は、自分の `WithdrawalStep` を作って `server.ts` に登録する
- **投稿の差し込み口**: 投稿にデータを足す下流の仕様は、070 を作り直さず差し込み口でつなぐ。保存は `apps/api/src/posts/post-store.ts` の `PostWriteHook`（create と update の同じトランザクションで呼ぶ。投げると投稿も保存されない）、定期的な処理は `posts/maintenance.ts` の `MaintenanceStep`（本文の消去と同じトランザクション）、詳細の画面は Web の `PostDetailView` の `afterColumns`（visible のときだけ、2 列の下の全幅）。`posts/` は下流（`locations/` など）を読まず、組み合わせるのは `routes/` と `server.ts`、画面はページ（`app/`）
- **i18n のキー**: platform-foundation が規約を決め、各仕様がキーを足す
- **サイト内のお知らせ**: posts-comments の `notices` の表は、自分の投稿へのコメントと返信のお知らせだけにし、moderation-reports とは共有しない（送る相手も表示の形も違い、共有すると依存の向きが逆になるため）。moderation-reports は自分の通知を持ち、ヘッダーの未読の件数に足すなら Web の `platform/notices.ts` の差し込み口で足す

## Directory Patterns

### 仕様と steering
**Location**: `.kiro/specs/{spec}/`、`.kiro/steering/`
**Purpose**: 仕様ごとの brief、requirements、design、tasks。steering はプロジェクト全体の取り決め。仕様の一覧と依存の順番は `roadmap.md` にある
**Example**: `.kiro/specs/070-posts-comments/brief.md`

仕様のフォルダの名前は `{3 桁の番号}-{短い名前}` にする（例：`020-platform-foundation`）。
- 番号は作業の順（`roadmap.md` の依存の順）で、10 刻みで振る。あとから間に入れる仕様は、空いた番号を使う（例：`020` と `030` の間に `025-...`）。既存の番号は振り直さない
- この名前が仕様の名前になる。spec.json の `feature_name`、`roadmap.md` の `## Specs` の項目と Dependencies、kiro のコマンドの引数（例：`/kiro-impl 020-platform-foundation`）は、フォルダの名前とそろえる
- ブランチ名、コミットの scope、文中で仕様を指すときは、番号のない短い名前を使う（例：ブランチ `platform-foundation`、`feat(platform-foundation): ...`）

### UI モック集（確定版）
**Location**: `mockups/`
**Purpose**: 全画面の基準となる静的なモック。ビルドもサーバも不要で、`file://` で開く。後続の仕様は参照するだけで、作り直さない
**Example**: 画面は `mockups/screens/{画面ID}.html`、決めたことと論点は `mockups/README.md`

### アプリ（`apps/`）
**Location**: `apps/{name}/`（パッケージ名は `@menehune/{name}`）
**Purpose**: 実行するアプリ。API（`apps/api`、Hono）と Web（`apps/web`、Next.js の App Router）
**Example**: API は `src/app.ts` でアプリを組み立て、`src/routes/{spec}.ts` のルートを `/api` の下に `.route()` のチェーンで足す（型の推論を切らないため）。横断の処理（ログ、送り手の判定、利用回数の制限、エラーの応答、会員の読み取りと操作の制限）は `src/http/` に置く。認証と会員（Better Auth の構成、作成の値、会員の読み書き、テスト専用のログイン）は `src/auth/` に置く。投稿とコメント（ストア、可視性、回数の制限、お知らせ、退会の手順、定期的な処理）は `src/posts/` に置き、`routes/` と `http/errors.ts` を読まない。投稿の位置と天気（区域の判定、公開位置の計算、時刻帯、位置のサービス、天気の提供元とタイマー、消去の手順、起動のときの組み立て `runtime.ts`）は `src/locations/` に置く。`locations/runtime.ts` だけが `posts/maintenance.ts` の `startMaintenance` を読んで起動を組み立てる（080 → 070 の向き）

Web（`apps/web/src/`）の置き場所:
- `app/{ルート}/page.tsx`：ページ。まだ作っていない機能のルートは準備中のページ（`components/shell/PendingPage`）で、後続の仕様が自分の画面に置き換える。`not-found.tsx`、`error.tsx`、`global-error.tsx` はエラーのページ
- `components/shell/`：共通レイアウトの部品（ヘッダー、メニュー、切り替え、フッター、準備中の表示）。部品ごとに `.tsx` と `.module.css`。`components/legal/` は出典表示とプライバシーポリシーの部品
- `features/{spec}/`：機能の部品。後続の仕様が、自分の spec の名前のディレクトリに置く（design の「機能の足し方」）。ほかの仕様に見せる部品は `index.ts` から書き出す（例：`features/auth-users` の `LoginRequiredNotice`。会員向けの画面で、未ログインのときに理由の 1 行とログインへのリンクだけを描く）。ほかの仕様からは index だけを読む（eslint では強制していない）。いまの書き出し：astronomy-events の `RiseSetTimes`、`loadRiseSet`、`AccuracyNote`、`LoadError`、star-chart の `starChartHref`、auth-users の `PrecisionPicker`
  - `features/post-location-weather/`：位置の欄、地図、「場所と空のようす」、カードの地名。`index.ts` は Client の部品からも読めるもの（`LocationField`、`PlaceLine`、`initialLocationValue`、`toLocationInput` と型）だけを書き出す。サーバ専用の `PlaceAndSky`（next/headers に依存）と `loadMapConfig`（サーバの環境変数を読む）は、`app/` のページがファイルの path から直接読む。070 の画面（`features/posts-comments`）が 080 の index を読み、逆向きは読まない
- `platform/`：Web の基盤（言語とテーマの決定と保存、`getT`／`useT`、API のクライアントとエラーの文言、ログイン状態とお知らせの差し込み口 `viewer.ts`／`notices.ts`）。会員はサーバで `member.ts` の `getMember()`（要求ごとに 1 回、2 秒で打ち切り）で読む。戻り先の検査は `return-to.ts`、言語とテーマの Cookie の属性は `preference-cookie.ts`、言語とテーマの選択は `locale-choice.ts`／`theme-choice.ts`
- `content/`：出典表示（`attribution.ts`）とプライバシーポリシー（`privacy.ts`）の章立てのデータ。外部のデータや個人の情報を使い始める仕様が、自分の章を埋める
- `styles/`：要素の基本（`base.css`）と共通のクラス（`utilities.css`）

### 共有パッケージ（`packages/`）
**Location**: `packages/{name}/`（パッケージ名は `@menehune/{name}`。ビルドせず、`exports` で `src/*.ts` を直接公開する）
**Purpose**: アプリが共有するコードとデータ。`shared`（環境変数の検証、エラーの形）、`i18n`（辞書と `t`、日付の書式、言語の決定）、`design-tokens`（`tokens.css` と検査）、`db`（接続、スキーマ、構造の変更）、`astro-core`（天文現象と日月の出没の計算。入口は本体 `.` と型と定数だけの `./contract`。国立天文台の照合の資料は `fixtures/naoj/{year}.json`）、`almanac-core`（日付ごとの暦の計算。入口は本体 `.` と型と定数だけの `./contract`。照合の資料は `fixtures/`、取り込みのスクリプトは `scripts/fetch-fixtures.ts`）、`star-catalog`（星図の星表。元のデータは `sources/`、前処理で作る JSON は `data/`、前処理のスクリプトは `scripts/`、読み込みの関数は `src/`）。astro-core の空の様子（`computeSky`）の照合の資料は `fixtures/horizons/`、取り込みのスクリプトは `scripts/fetch-horizons-fixtures.ts`。位置と天気の型と定数（精度の読み替え、区域のデータの版 `GEO_DATASET_VERSIONS` など）は `shared/src/locations.ts`。区域のデータは `db/geo/`（版と URL と SHA-256 の `datasets.ts`、最終の表を作る `build.sql`、テストと開発用の小さな区域の `fixtures/`）、取り込みのスクリプトは `db/scripts/geo-{fetch,build,fixture}.ts`。取得したデータはルートの `.geo-cache/`（git の管理外）に置く。ほかの共有の計算なども、ここに `packages/{name}/` を足す
**Example**: 機能の仕様は、テーブルを `packages/db/src/schema/{spec}.ts` に書いて `schema/index.ts` から書き出す（PostgreSQL の schema は `public`。`platform` は platform-foundation だけが使う）。文言は `packages/i18n/messages/{ja,en}.json` の両方に足す。パッケージの検査のスクリプトは `scripts/` に置き、`check` から呼ぶ

### E2E（`e2e/`）
**Location**: `e2e/*.spec.ts`、補助は `e2e/helpers/`、設定はルートの `playwright.config.ts`
**Purpose**: ワークスペースの E2E（共通レイアウト、言語とテーマ、エラー、はみ出し）。Compose のプロファイル `e2e` のサービスで動かす
**Example**: 文言は `e2e/helpers/messages.ts` の `msg(key, locale)` で辞書から引く。会員は `e2e/helpers/auth.ts` の `loginAs` で作る。投稿とコメントの下ごしらえは `e2e/helpers/posts.ts`（窓口を直接呼ぶ。`createPostViaApi` に `location` を渡すと位置つきの投稿）を使う。地図を開くテストは `e2e/helpers/offline-map.ts` の `blockExternalRequests` で外部への要求を止める（地図の画像は 1 px の画像で返す）。はみ出しの検査は `e2e/helpers/layout-checks.ts` を `page.evaluate()` に渡す

### 開発環境と手順書
**Location**: `compose.yaml`、`docker/`、`.env.example`、`docs/development.md`
**Purpose**: Compose のサービスと開発用のイメージ。`.env` はコミットしない。`.env.example` には、変数ごとの説明と、ローカルの開発でだけ使う既定値を書く（本番の秘密の値は書かない）。起動、検査、機能の足し方、規約は手順書（`docs/development.md`）にまとめ、構成を変えたら手順書も直す。区域のデータの取り込みは、Compose のプロファイル `geo` のサービス（`geo-import`、GDAL のコンテナで `docker/geo-import.sh` を流す）を使う。`.env` の `GEO_FIXTURE=enabled` なら、`migrate` が空の区域の表に fixture を入れる

## Naming Conventions

- **ファイル**: kebab-case（例：`mock-state.js`、`calendar-month.html`、`api-client.ts`）。ただし Web の React の部品は PascalCase（例：`SiteHeader.tsx`、`SiteHeader.module.css`）。Next.js の決まったファイル名（`page.tsx`、`layout.tsx`、`not-found.tsx` など）はそのまま
- **画面の ID**: kebab-case で、ファイル名と一致させる（例：`day-detail` → `screens/day-detail.html`）
- **UI の部品**（モック集）: カスタム要素で `mk-` を付ける（例：`mk-month-calendar`、`mk-post-card`）
- **文言のキー**: ドット区切りで、分類から始める（例：`screen.top.title`、`astro.event.new-moon`）
- **テスト**: ワークスペースでは、単体は `*.test.ts`（Web の部品は `*.test.tsx`）、結合は `*.int.test.ts`、型テストは `*.test-d.ts` で、テストするファイルの隣に置く。E2E は `e2e/*.spec.ts`。モック集では、ブラウザのテストは `*.spec.mjs`、単体テストは `tests/unit/*.test.mjs`
- **パッケージ**: `@menehune/{ディレクトリ名}`（例：`packages/i18n` → `@menehune/i18n`）

## Code Organization Principles

### 依存の向き（モック集で確かめた形。アプリでも同じ向きを保つ）
型定義 → データ（画面の登録、辞書、用語集、サンプル） → 基盤（状態、ページング、i18n、テーマ） → 部品 → 画面

逆向きの参照はしない。部品どうしは、子として置く場合だけ参照してよい。DOM を持たない純粋な計算（例：ページの範囲）は、部品ではなく基盤に置き、部品と画面の両方から使う。

### ワークスペースの依存の向き（ESLint の `no-restricted-imports` で検査する）
- `packages/shared` はどこにも依存しない。`i18n`、`design-tokens`、`db` は `shared` にだけ依存する
- `packages/astro-core` は astronomy-engine だけに依存し、`@menehune/*` には依存しない。`src/` は Node 固有のモジュールとグローバルを使わない
- `packages/almanac-core` は `astro-core`（本体と契約）だけに依存する。`src/` は Node 固有のモジュールとグローバルを使わない
- `packages/star-catalog` はどこにも依存しない。`src/` は Node 固有のモジュールとグローバルを使わない（Web の束に入るため。`scripts/` とテストは Node を使ってよい）
- `packages/*` は `apps/*` に依存しない
- `apps/api` は `shared`、`db`、`i18n`、`astro-core`（本体）、`almanac-core`（本体）、`better-auth`、`geo-tz` に依存する（`better-auth` を読むのは `src/auth/` だけ。`geo-tz` は国外の時刻帯で、`src/locations/time-zone.ts` だけが読む）。`design-tokens`、`apps/web`、`leaflet` には依存しない（`leaflet` は ESLint で検査する）
- `apps/web` は `shared`、`i18n`、`design-tokens`、`star-catalog`、`astro-core/contract`、`almanac-core/contract`（どちらも型と定数だけ）、`leaflet`（ブラウザだけで読む）に依存し、API はアプリの型を `import type` するだけにする。`db`、`astro-core` と `almanac-core` の本体、`better-auth`、`geo-tz` には依存しない（計算の結果、会員、時刻帯は API から受け取る。星図の空の様子も `/api/astronomy/sky` の行列を使う）

### 正本を 1 つにする
- 画面の一覧と各画面のレビュー状態は、画面の登録（モック集では `data/screens.js`）が正本
- 文言は言語ごとの辞書が正本（製品では `packages/i18n/messages/{locale}.json`。モック集の辞書から移した）。用語集は文言を持たず、キーに分類と英訳の方針を付けるだけ
- 見た目の値はトークンが正本（製品では `packages/design-tokens/tokens.css`）
- モック集は画面と見た目の基準として残すが、文言とトークンの正本は製品の `packages/` に移った。モック集を直しても製品には反映されない

### 検査で守る
取り決めは文章だけにせず、検査のスクリプトやテストで守る（キー集合の一致、トークン以外の値の禁止、コントラスト、画面の登録の不変条件など）。

---
_updated_at: 2026-11-21（初版。roadmap.md の境界の方針と、ui-mockups の構成から作成）_
_updated_at: 2026-12-10（仕様のフォルダに作業の順の番号を付ける規約を足し、既存の 10 個の仕様の名前を変えた）_
_updated_at: 2026-12-10（platform-foundation の 3.3 までの実装に合わせた。apps と packages のパターン、ワークスペースの依存の向き、テストとパッケージの名前、文言とトークンの正本の移動）_
_updated_at: 2026-12-11（platform-foundation の完了に合わせた。Web の置き場所（app、components、platform、content、styles）、E2E の置き場所、手順書、部品のファイル名）_
_updated_at: 2026-12-12（astronomy-events の完了に合わせた。`packages/astro-core` の置き場所と入口、ワークスペースの依存の向き）_
_updated_at: 2026-12-13（almanac-calendar の完了に合わせた。`packages/almanac-core` の置き場所と入口、照合の資料と取り込みのスクリプト、ワークスペースの依存の向き）_
_updated_at: 2026-12-16（star-chart の完了に合わせた。`packages/star-catalog` の置き場所、Horizons の照合の資料、Web が star-catalog を読む依存の向き）_
_updated_at: 2026-12-18（auth-users の完了に合わせた。API の `src/auth/` と会員の制限の部品、退会の `WithdrawalStep`、Web の会員の読み取りと `features/{spec}/index.ts`、E2E の `loginAs`、API の i18n への実行時の依存）_
_updated_at: 2026-12-19（posts-comments の完了に合わせた。投稿の可視性の置き場所 `posts/visibility.ts`、お知らせを moderation-reports と共有しない決定、API の `src/posts/`、E2E の `helpers/posts.ts`）_
_updated_at: 2026-12-24（post-location-weather の完了に合わせた。投稿の差し込み口（`PostWriteHook`、`MaintenanceStep`、`afterColumns`）、API の `src/locations/`、Web の `features/post-location-weather` の index と機能の間の書き出し、`shared/src/locations.ts`、`db/geo/` と取り込みのスクリプト、`.geo-cache/`、geo-tz と leaflet の依存の向き、E2E の `offline-map.ts`、Compose のプロファイル `geo` と `GEO_FIXTURE`）_
