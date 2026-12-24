# Technology Stack

## Architecture

TypeScript だけで書くモノレポ（pnpm のワークスペース）にする。Web は Next.js（App Router、SSR）、API は別のサーバ（Hono）、DB は PostgreSQL と PostGIS。暦と天文の計算は共有パッケージにまとめ、サーバとブラウザの両方で同じコードを使う（星図はブラウザで描くため）。

Web は API のソースを読まず、API のアプリの型（`AppType`）を `import type` して、型付きのクライアントで呼ぶ。API のエラーの応答は共通の形（`@menehune/shared` の `ApiErrorBody`。コードと文言のキー）にそろえ、画面がキーを文言に直す。

platform-foundation（2026-12-11 の時点）で、ワークスペース、共有パッケージ（shared、i18n、design-tokens、db）、API、Web の共通レイアウト（ヘッダー、言語とテーマの切り替え、準備中・エラー・出典表示・プライバシーポリシーのページ）、Compose での起動と E2E ができている。astronomy-events（2026-12-12 の時点）で、天文計算の共有パッケージ `@menehune/astro-core`、天文現象と日月の出没の API（`/api/astronomy/events`、`/api/astronomy/rise-set`）、「天文現象」の画面ができている。almanac-calendar（2026-12-13 の時点）で、暦の計算の共有パッケージ `@menehune/almanac-core`、暦の API（`/api/almanac/days`）、月のカレンダーと日の詳細の画面ができている。star-chart（2026-12-16 の時点）で、星表のパッケージ `@menehune/star-catalog`、空の様子の API（`/api/astronomy/sky`）、「星図」の画面ができている。auth-users（2026-12-18 の時点）で、Google でのログイン、会員とセッション、設定（表示名、投稿の既定値、お知らせ、言語とテーマ）、ログアウトと退会、ログイン・設定の画面ができている。posts-comments（2026-12-19 の時点）で、投稿とコメントとお知らせの表と API、トップ、投稿の作成・編集・詳細、自分の投稿の画面ができている。post-location-weather（2026-12-24 の時点）で、区域の表（国土数値情報 N03-2026、Natural Earth 5.1.2 を取り込む）、投稿の位置と天気の表（`post_locations`、`post_weather`、天気の使い回しの `weather_observations`）、地点の確かめと区域の形の API（`/api/locations/preview`、`/api/geo/areas/:kind/:code`、`/api/geo/countries/:code`）、投稿の詳細と一覧の応答の `location`、`place`、投稿の詳細の「場所と空のようす」（地図、地点の日月の出没、投稿したときの天気、星図への導線）ができている。ほかの機能の画面と API は、後続の仕様が足す。確定済みの UI モック集（`mockups/`）は、ワークスペースの外に npm のまま残す。

## Core Technologies

- **言語**: TypeScript（Node.js）
- **Web**: Next.js 16（App Router、SSR、開発は Turbopack）と React 19。i18n は next-intl を使わず、自前の `@menehune/i18n`（辞書の JSON、`t`、日付の書式、言語の決定）にする（理由は platform-foundation の research.md）。言語とテーマは Cookie（`locale`、`theme`）に保存し、サーバが最初の HTML の `<html lang data-theme>` を決める。Web から API へは hono の型付きのクライアント（`hc<AppType>`）で呼び、ブラウザからの `/api/*` は Next の rewrites で API に転送する
- **API**: Hono 4（`@hono/node-server`。hono 5 は hono-rate-limiter が未対応なので見送る）、入力と環境変数の検証は zod 4
- **DB**: PostgreSQL 18 + PostGIS、Drizzle ORM（クライアントは postgres.js）
- **検査**: TypeScript 6（typescript-eslint が 7 に未対応）、ESLint 10（flat config）、Vitest 5（部品は jsdom と Testing Library）、Playwright 1.65（Compose の中で、同じ版のブラウザ入りのイメージで動かす）
- **実行時**: Node.js 24、pnpm 12（ルートの `packageManager` で版を固定する）。依存の版は `^` を付けずに固定し、公開されたばかりの版は使わない
- **実行環境**: WSL2（Ubuntu）上の Docker Compose（Next.js、API、PostgreSQL+PostGIS、E2E）

## Key Libraries

- **astronomy-engine 2.1.19**（MIT）: 暦と天文の計算の基盤。版を固定し、`@menehune/astro-core` だけが依存する。国立天文台 暦計算室と定義が違う所（出没の高度、合・衝、留、月の最北・最南など）は、ライブラリの位置の関数と汎用の探索で自前に求める。版を変えるときは、国立天文台の資料との照合のテスト（`packages/astro-core/src/naoj.test.ts`）が通ることを確かめる。例外を Error ではなく文字列で投げるので、astro-core が `AstroResult` に包む
- **Better Auth 1.7.29**: Google OAuth2 とセッションだけに使う（API の `apps/api/src/auth/better-auth.ts` だけが読む）。Google には `openid profile` だけを求め、メールと画像は受け取らない（作成の前のフックで、メールを識別子を含まない仮の値 `{UUID}@member.invalid` に、画像を null にする。トークン、scope、IP、User-Agent も保存しない）。Drizzle のアダプタはトランザクション付き、id は DB の既定値（`gen_random_uuid()`）。セッションは 30 日と 1 時間で、1 時間ごとに延ばす。Cookie は `menehune.session_token`（https では `__Secure-` 付き）。Better Auth の窓口は許可の一覧（ログインの開始、Google からの戻り、ログアウト、有効なときだけテスト専用のログイン）だけを API に通し、会員の読み書きは自前の窓口（`/api/me` など）にする。`NODE_ENV=test` では Origin の検査を既定で止めるので、`disableOriginCheck: false` を明示する。テスト専用のログインは `AUTH_TEST_LOGIN=enabled` のときだけで、`NODE_ENV` が `development` か `test` でなければ（未設定も含む）起動を拒む（compose の api は `NODE_ENV=development`）。管理者は DB に持たず、`.env` の `ADMIN_GOOGLE_SUBS` から読むたびに決める
- **d3-geo / d3-geo-projection または Canvas**: 星図を自作する。恒星は Yale Bright Star Catalogue、星座線は BSD の GeoJSON
- **leaflet 1.9.4**（と `@types/leaflet`）: 地図。`apps/web` だけが依存し、ブラウザだけで読む（部品の `useEffect` の中の動的な import で、サーバの HTML に入れず別の束にする）。タイルは既定で地理院タイル（`MAP_TILE_URL` で替える。出典を表示する）。react-leaflet はライセンス（Hippocratic-2.1）のため使わない
- **geo-tz 8.1.11**: 国外の公開位置の時刻帯。`apps/api` だけが依存する（`apps/api/src/locations/time-zone.ts`）。CJS 専用で大きいので、import の時点では読まず、最初の国外の呼び出しで `createRequire` により読む。データは timezone-boundary-builder（ODbL、出典を表示する）
- **GDAL（`ghcr.io/osgeo/gdal:ubuntu-small-3.13.4`）**: 区域のデータを ogr2ogr で取り込む。Compose のプロファイル `geo` のサービス（`geo-import`）だけが使い、アプリは依存しない

## Key Technical Decisions

- **TypeScript で統一する**: astronomy-engine がサーバとブラウザの両方で動き、暦・天文・星図で計算を共有できる。Python と TS の 2 言語構成は、計算ロジックが分散するので採らなかった
- **天文と暦の計算は API が行い、Web の束に入れない**: Web は `@menehune/astro-core/contract` と `@menehune/almanac-core/contract`（型と定数だけ）を読み、計算の結果は API から受け取る（ESLint で検査し、本番の build の Client の束に astronomy-engine と暦の計算がないことを確かめた）。暦の計算（`@menehune/almanac-core`）は astro-core の太陽黄経、朔、月の相の上に作り、astronomy-engine を直接は使わない。astro-core の `src/` は Node に依存しない。精度は国立天文台の資料（fixture）と照合し、照合した年の範囲（`VERIFIED_YEAR_RANGE`、暦は `ALMANAC_VERIFIED_YEAR_RANGE`）の外は画面に注記する。fixture は取り込みのスクリプト（各パッケージの `scripts/`）で手で取り直し、テストはネットワークに出ない。照合が落ちたら fixture を計算に合わせて書き換えず、計算か表を直す
- **星図は API が行列を返し、ブラウザは星表に掛けるだけ**: 時刻と地点に依存する計算（太陽、月、惑星の高度と方位、J2000 の赤道座標から地平座標への回転の行列、昼間かどうか）は API（`/api/astronomy/sky`、astro-core の `computeSky`）が行う。星表（`@menehune/star-catalog`、J2000 の単位ベクトルの JSON）は時刻と地点によらないので Web が持ち、動的な import で別の束にして読む。Web は行列を掛け、ステレオ投影で Canvas（星と線）と SVG（地平線、方位、天体、名前）に描く。精度は JPL Horizons の値（fixture）と照合する。星表のデータは前処理のスクリプトで作って commit し、継承の義務のあるライセンス（CC BY-SA など）のデータは使わない
- **採らなかったもの**: Lucia（非推奨）、Auth.js（保守モード）、d3-celestial のライブラリ（d3 v3 依存で SSR に非対応。星座線のデータは BSD-3-Clause で使う）、tile.openstreetmap.org（公開サービスに不向き）、Nominatim などの外部の逆ジオコーディング
- **逆ジオコーディングはオフラインで行う**: 国土数値情報 N03（行政区域）と Natural Earth（国）を PostGIS に取り込んで判定する（`apps/api/src/locations/geo-lookup.ts`）。点を含む区域がなければ、`NEAREST_AREA_MAX_METERS`（22,224 m、約 12 海里）以内の最も近い区域にし、それより遠ければ誤りにする。区域の表が空なら確かめと保存は 503 にする（投稿そのものは位置なしで作れる）。取り込みの手順は `docs/development.md` の「区域のデータ」
- **外部への HTTP は fetch で行い、投げない**: 天気の取得（080 が初めての外部の呼び出し）は Node の `fetch` に `AbortSignal.timeout`（10 秒）を付け、失敗（429、通信の失敗、時間切れ、形の違い）は結果の値で返し、例外を投げない。天気の失敗は投稿の保存を妨げない
- **天気の提供元は環境変数で選ぶ**: `WEATHER_PROVIDER` は `open-meteo`（既定）か `fixed`（固定の値。ネットワークに出ない開発と E2E 用）。`fixed` は `NODE_ENV=production` では起動を拒む
- **天気の取得は API の中のタイマーで行う**: `apps/api/src/locations/weather-job.ts`（1 回目は 1 分後、その後 5 分ごと。タイマーは `unref`）。回を重ねず、動いている間の要求（投稿の保存のあとの `kick`）は終わったあとの 1 回にまとめる。終わるときは定期的な処理と一緒に止める
- **下流の仕様は差し込み口で 070 につなぐ**: 投稿の保存は `PostWriteHook`（同じトランザクションで呼ぶ）、定期的な処理は `MaintenanceStep`、詳細の画面は `PostDetailView` の `afterColumns`。070 の `posts/` は下流を読まず、組み合わせるのは `routes/` と `server.ts`（置き場所は structure.md）
- **地点は本人にだけ返す**: 保存した緯度経度は、投稿の詳細の応答の `own` にだけ入れる（本人でなければキーを置かない。管理者にも返さない）。ほかの人には公開精度に合わせて丸めた位置と、そこから作った値（地名、形、出没、天気）だけを返す
- **「約 1 km」は会員ごとの鍵でずらした格子で決める**: 中心は HMAC-SHA256(`LOCATION_FUZZ_SECRET`, 会員の id) で原点をずらした約 1 km の格子のセルで決まり、同じ会員の同じセルの投稿は同じ円になる（平均を取っても地点に近づかない）。鍵を替えると既存のすべての投稿の円が動く
- **ログに座標を出さない**: 位置と天気のログは投稿の id と件数だけにし、緯度経度、地名、本文を出さない。DB の誤りをログに出すときは、クエリの値（Drizzle の `params`）と pg の `detail` を落とす
- **天気は Open-Meteo**: 無料枠は非商用で CC BY 4.0 なので、サーバ側でキャッシュする。商用化するときは有料プランかセルフホストに切り替える
- **旧暦の 2033 年問題**: 明示的に扱い、回帰テストで確かめる。閏 11 月を置く案（暦Wiki の案 1）に合わせ、その期間の日は画面に注記する
- **祝日は法律の改正の歴史を表で持つ**: 期間つきの規則の表と一度きりの祝日の表で求め、国立天文台の暦要項と内閣府の「国民の祝日」の表と照合する。法律が変わったら表に行を足し、内閣府の表を取り込み直す（手順は `packages/almanac-core/README.md`）。翌年以降の祝日は確定していないので「予定」の印を付ける
- **DB の構造の変更は自前の仕組みで適用する**: `drizzle-kit generate` で SQL を作り、`pnpm db:migrate` で適用して `platform.schema_migrations` に記録する。`drizzle-kit migrate` と `push` は記録を飛ばすので使わない
- **投稿の表示の判定は 1 か所に置く**: 削除済み、一時非表示、会員だけの判定は `apps/api/src/posts/visibility.ts` が SQL の条件と JS の分類の両方で持つ（置き場所の規則は structure.md の「投稿の可視性」）
- **定期的な処理は API の中のタイマーで行う**: `apps/api/src/posts/maintenance.ts` の `startMaintenance` を `server.ts` が起動のときに始める（1 回目は 1 分後、その後 1 時間ごと。タイマーは `unref`）。1 つのトランザクションで、90 日を過ぎたお知らせと、削除から 180 日を過ぎた本文を消す（何度動いても同じ結果）。終わるとき（SIGTERM、SIGINT）は `shutdown.ts` の `createShutdown` が、タイマーを止める → HTTP の受け付けを閉じる → DB を閉じる、の順に進め、途中の回は待たない（戻った回は次の起動でやり直す）。API は 1 台の前提で、2 台以上にするときは advisory lock を足す。手順は `docs/development.md` の「定期的な処理」
- **お知らせは moderation-reports と共有しない**: お知らせの表は返信とコメントのものだけにする。090 の「対象の会員への通知」は送る相手も表示の形も違い、共有すると本 spec が下流の 090 に依存するため。090 は自分の通知を持ち、件数を合わせるときは Web の `platform/notices.ts` で足す
- **利用回数の制限はメモリに置く**: API は 1 台なので、hono-rate-limiter の保存先はメモリにする。送り手の IP は、信頼する転送元（`TRUSTED_PROXIES`）からの `X-Forwarded-For` だけで判定する。開発と E2E は同じ API を使い、どちらも Web のコンテナの IP として数えられるので、`.env.example` の上限は大きく（読み取り 3000/60、書き込み 600/60）、本番では小さくする

## Development Standards

### Type Safety
- strict にする。ワークスペースは `tsconfig.base.json` を共有し、`noUncheckedIndexedAccess` と `exactOptionalPropertyTypes` も有効にする。モック集は JS だが、`checkJs` と `strict` で型を検査する（契約は `mockups/types.d.ts`）
- 型の契約は 1 か所に置き、データ、部品、画面が同じ型を参照する（例：文言のキーの型 `MessageKey` は `ja.json` から作る。エラーのコードは `@menehune/shared` が持つ）
- `apps/api` は drizzle-orm を直接の依存に持たない（better-auth の peer 付きの別のコピーになり、表と型が合わない）。演算子（`and`、`eq`）は `@menehune/db` から読む
- 外から来る値（環境変数、API の入力）は zod で検証する。環境変数は起動時に 1 度だけ検証し、足りなければ変数の名前を出して止める（値は出さない）

### i18n
- 文言のキーは、ドット区切りの英小文字・数字・ハイフンで、言語に依存しない（例：`nav.calendar`、`rokuyo.taian`、`sekki.risshun`）
- `ja` と `en` のキー集合は完全に一致させ、機械で検査する。言語は、辞書を 1 つ足せば増やせる構造にする
- 投稿の本文や表示名など、ユーザが書いた文は訳さない
- 日付と時刻は日本時間（Asia/Tokyo）に固定して表示し、どちらの言語でも 24 時間表記にする

### Design Tokens
- 色、余白、文字の大きさなどは、トークン（CSS カスタムプロパティ）だけを使い、リテラルの値を書かない。ライトとダークの両方を定義する
- コントラスト（文字 4.5:1、UI 3:1）は、トークンの組ごとに機械で検査する

### Code Comments
- コードのコメント（`//`、`/** */`、SQL や設定ファイルのコメントを含む）は日本語で書く。識別子、ログのメッセージ、エラーのコードは英語のままにする
- 設計書の参照（例：design.md の「ApiApp」、要件の番号 `(1.6)`）は、コメントの中にそのまま残す
- 英語で書かれた既存のコメントは、そのファイルを変更するときに日本語に直す。コメントを直すためだけの一括の変更はしない

### Testing
- 純粋なロジックは単体テスト、ブラウザでの振る舞いは Playwright で確かめる
- ワークスペースでは Vitest の 3 つのプロジェクトに分ける。単体は `*.test.ts`（外部のサービスなし）、Web の部品は `apps/web/**/*.test.tsx`（jsdom）、結合は `*.int.test.ts`（Compose の DB が要る）。どれもコードの隣に置く。型テストは `*.test-d.ts`。モック集は `node --test` のまま
- ワークスペースの E2E は `e2e/*.spec.ts`。Compose のプロファイル `e2e` のサービス（Playwright のイメージ）が、Web が healthy になってから `http://web:3000` を開く。文言は辞書の JSON から引き、テストに書き写さない。はみ出しの検査の補助は `e2e/helpers/layout-checks.ts`（モック集から移した）
- 画面の E2E では、コンソールの警告もテストの失敗として扱う。外部へのリクエストは遮断する
- 位置と天気のテストもネットワークに出ない。区域は fixture（結合テストは `@menehune/db/test-support` の `loadGeoFixture`、Compose の開発と E2E は `GEO_FIXTURE=enabled` で `migrate` が入れる）、天気は固定の値の提供元（`WEATHER_PROVIDER=fixed`）、地図の画像は E2E の `e2e/helpers/offline-map.ts` の `blockExternalRequests`（別の origin の画像は 1 px の PNG で返し、ほかは止める）を使う
- 会員の E2E は、テスト専用のログイン（`e2e/helpers/auth.ts` の `loginAs`）で Cookie を作る。Google との実際の通信は自動のテストで確かめない
- サーバのページから呼ぶ関数を `'use client'` のファイルに置くと、jsdom の部品のテストでは通るのに実際の描画が 500 になる。画面を変えたら E2E か curl でも確かめる
- はみ出しは、360〜1920px の幅、日英、ライトとダークの組み合わせで検査する

## Development Environment

### Required Tools
- 開発は WSL2（Ubuntu）で行う。アプリはコンテナの中で動かし、ホストに要るのは Docker Compose だけにする（Node と pnpm はイメージ `docker/dev.Dockerfile` の中）。起動、検査、機能の足し方、規約は手順書 `docs/development.md` にある。モック集は WSL の Node v24、npm 11 で動かす（`engines` は `>=22`）
- Compose の起動の順は、依存のインストール（`deps`）と DB（`db`、healthy）→ 構造の変更の適用（`migrate`、一度きり）→ API（`api`、healthy）→ Web（`web`、healthy）→ E2E（`e2e`、プロファイル `e2e` のときだけ）。`.env` は `.env.example` から作る。`.env` を変えたら `docker compose restart` ではなく `docker compose up -d` で作り直す（restart は `.env` を読み直さない）
- ホストの pnpm とコンテナの pnpm はストアの場所が違うので、ホストで `pnpm install` や `pnpm -r` を呼ぶコマンドを実行すると `node_modules` が入れ直され、動いている `api` と `web` が落ちる（`docker compose restart api web` で戻る）。検査はコンテナの中で実行し、依存はコンテナの中で足す
- リポジトリと PGDATA は Linux のファイルシステム側に置く（`/mnt/c` の下は避ける）。PGDATA は named volume にする

### Common Commands（ワークスペース、リポジトリのルートで実行する）
```bash
docker compose up -d                                      # deps → db → migrate → api → web の順に起動する
docker compose run --rm -w /workspace api pnpm typecheck  # ルートと各パッケージの tsc --noEmit
docker compose run --rm -w /workspace api pnpm lint       # ESLint（依存の向きの検査を含む）
docker compose run --rm -w /workspace api pnpm test       # Vitest の単体テスト（部品の jsdom を含む）
docker compose run --rm -w /workspace api pnpm test:integration  # Vitest の結合テスト（Compose の DB）
docker compose run --rm -w /workspace api pnpm check      # 各パッケージの検査（辞書、トークン、コントラスト、照合の年の範囲の警告）
docker compose --profile e2e run --rm e2e                 # Playwright の E2E（ホストの pnpm test:e2e も同じ）
docker compose run --rm -w /workspace api pnpm db:generate  # Drizzle のスキーマから構造の変更の SQL を作る
docker compose run --rm migrate                           # 構造の変更を適用する
```
- ホストに pnpm があれば、`pnpm typecheck` などをホストで実行してもよいが、上の入れ直しが起きる

### Common Commands（モック集 `mockups/`、WSL から実行する）
```bash
npm ci                                  # 依存（TypeScript、Playwright）を入れる
npm run check                           # 画面の登録・トークン・コントラスト・辞書の静的検査
npm run typecheck                       # tsc --noEmit
npm run test:unit                       # node --test "tests/unit/*.test.mjs"
npx playwright install chromium         # 初回だけ。E2E 用のブラウザを入れる
npm run test:e2e                        # Playwright
```
- **単体テスト**: `node --test` には、ディレクトリではなく、引用符で囲んだファイルのパターンを渡す。Node v24 はディレクトリを受け付けない。また、引用符で囲むと shell ではなく Node がパターンを展開するので、Windows の cmd でも動く
- **E2E**: WSL で実行するとドライブ名の問題はない。ただし、WSL での E2E はまだ通しで確かめていない（2026-12-09 の時点では Chromium のダウンロードが途中で止まった）
- **Windows で検証した記録**: モック集の完了時（ui-mockups）は、Windows の Node v26、npm 12 で検証した。Windows で E2E を動かすときは PowerShell で `C:\` から実行する。Git Bash の `/c/...` や小文字の `c:\` から実行すると、`file://` の URL のドライブ名の大小が合わず、一部のテストが落ちる

## Git Workflow

- 仕様ごとにブランチを作る（ブランチ名は仕様の番号のない短い名前。例：`.kiro/specs/010-ui-mockups/` なら `ui-mockups`）。main に直接コミットしない
- コミットのメッセージは `type(spec): 日本語の要約 (タスク番号)` の形にする（例：`feat(ui-mockups): 一覧ページを作る (6.2)`。scope も番号のない短い名前）。仕様をまたぐ文書の変更は `docs: ...`
- main へは GitHub の PR で Squash and merge する。main には仕様ごとにまとまったコミットが並ぶ

---
_updated_at: 2026-11-21（初版。roadmap.md の技術選定と、ui-mockups で使った取り決めから作成）_
_updated_at: 2026-12-09（開発環境を WSL に移したので、Development Environment を WSL の手順に合わせた。Windows の手順は検証の記録として残した。test:unit を Node v24 でも動く形に直した）_
_updated_at: 2026-12-10（Development Standards に Code Comments を足した。コードのコメントは日本語で書く）_
_updated_at: 2026-12-10（platform-foundation の 3.3 までの実装に合わせた。API は Hono、i18n は自前のパッケージ、Vitest の単体と結合、Compose の起動の順、DB の変更の適用の仕組み。Web と E2E は platform-foundation の 5.5 で見直す）_
_updated_at: 2026-12-11（platform-foundation の完了に合わせた。Web（Next.js 16、React 19、Cookie での言語とテーマ、型付きのクライアント）、版、Vitest の 3 つのプロジェクト、Compose での E2E、検査をコンテナの中で実行するコマンド、ホストの pnpm の注意、手順書 docs/development.md）_
_updated_at: 2026-12-12（astronomy-events の完了に合わせた。astronomy-engine 2.1.19 と `@menehune/astro-core`、天文計算を Web の束に入れない方針、国立天文台との照合）_
_updated_at: 2026-12-13（almanac-calendar の完了に合わせた。`@menehune/almanac-core` と暦の API、暦の計算も Web の束に入れない方針、祝日の表と照合の fixture の取り直し）_
_updated_at: 2026-12-16（star-chart の完了に合わせた。`@menehune/star-catalog` と空の様子の API、星図の計算の分け方（API が行列を返す）、Horizons との照合）_
_updated_at: 2026-12-18（auth-users の完了に合わせた。Better Auth 1.7.29 の構成、管理者の決め方、API が drizzle-orm を直接持たないこと、開発と E2E の利用回数の上限、会員の E2E、`.env` を変えたあとの作り直し）_
_updated_at: 2026-12-19（posts-comments の完了に合わせた。投稿の表示の判定の置き場所、定期的な処理と止め方、お知らせを moderation-reports と共有しない決定）_
_updated_at: 2026-12-24（post-location-weather の完了に合わせた。区域と位置と天気の表と API、leaflet 1.9.4、geo-tz 8.1.11、GDAL のイメージ、オフラインの判定の許容の距離、外部の HTTP と天気のタイマー、差し込み口、地点を本人にだけ返すこと、約 1 km の鍵、ログに座標を出さないこと、オフラインのテスト）_
