# 開発の手順書

「星と暦」の開発環境の起動、検査、機能の足し方、守る規約をまとめる。
設計の詳細は `.kiro/specs/020-platform-foundation/design.md`、プロジェクト全体の取り決めは `.kiro/steering/` にある。

## 1. 起動

### 必要なもの

- **Docker（Compose v2）**：ホストに要るのはこれだけです。Node.js と pnpm は、開発用のイメージ（`docker/dev.Dockerfile`）の中にあります。
- **uid 1000**：開発用のイメージは `node` ユーザ（uid 1000）で、`e2e` は `user: "1000:1000"` で動き、リポジトリ（bind mount）の `node_modules`、`.next`、`test-results/` などに書きます。ホストの利用者の uid が 1000 であること（WSL の最初の利用者の既定）を前提にしています。`id -u` で確かめます。
- **置き場所**：WSL2 を使うときは、リポジトリを Linux のファイルシステムの側（例：`~/dev/menehune`）に置きます。`/mnt/c` の下は遅く、ファイルの変更の検知も効きません。

### 初めて起動する

```bash
cp .env.example .env      # 開発用の値の見本を写す（.env はコミットしない）
docker compose up -d      # deps → db → migrate → api → web の順に起動する
```

- `.env` のポート（`DB_HOST_PORT`、`API_HOST_PORT`、`WEB_HOST_PORT`）は、ホストのほかのプロジェクトとぶつかるときだけ変えます。どれも `127.0.0.1` だけに開きます。
- 初回は、依存のインストール（`deps`）と Next.js の最初のコンパイルに数分かかります。`docker compose ps` で `api` と `web` が `healthy` になれば使えます。
  - Web：http://localhost:3000 （ポートは `WEB_HOST_PORT`）
  - API の稼働の確認：http://localhost:8787/api/health （ポートは `API_HOST_PORT`）

### 利用者の IP と `TRUSTED_PROXIES`

API は、`TRUSTED_PROXIES`（IP か CIDR のカンマ区切り）に入る転送元から来た要求に限り、`X-Forwarded-For` を読みます（`apps/api/src/http/client-ip.ts`）。右から見て、`TRUSTED_PROXIES` に入らない最初のアドレスを利用者の IP とし、利用回数の上限をこの IP ごとに数えます。

- **開発**：既定の `172.16.0.0/12` は、Compose のネットワークの全体です。ホストのブラウザからの接続も Docker のゲートウェイ（この範囲の中）から来ます。そのため、ブラウザが自分で付けた `X-Forwarded-For` の値が、利用者の IP として扱われます。付けなければ、経路のアドレスがすべてこの範囲に入るので、どのブラウザ（E2E も含む）も `web` のコンテナの IP として数えられ、利用回数の上限を共有します。開発ではこれで構いません。
  - そのため、`.env.example` の `RATE_LIMIT_READ` と `RATE_LIMIT_WRITE` は、開発のブラウザと E2E を続けて走らせても超えない大きな値（`3000/60`、`600/60`）にしてあります。E2E が 429 で落ちるときは、手元の `.env` がこの値になっているかを確かめます（変えたら `docker compose up -d`）。本番では、もっと小さな値にします。
- **本番**：Web の前に、`X-Forwarded-For` を付け直す（利用者が送った値を捨てる）信頼できる転送元を置きます。`TRUSTED_PROXIES` は、その転送元の範囲に絞ります。これを怠ると、利用者が IP を偽って利用回数の上限をすり抜けられます。転送元を置かずに API へ直接つなぐ場合は `TRUSTED_PROXIES=none` にします（空の値は、変数がないものとして起動が止まります）。

### 既存の `.env` を直す

`.env.example` に変数が足されたときは、手元の `.env` に足りない変数を写します。足りない変数や誤った値があると、`api` と `web` はその変数の名前を出して起動を止めます（値はログに出しません）。

```bash
diff <(grep -o '^[A-Z_]*=' .env.example) <(grep -o '^[A-Z_]*=' .env)   # 足りない変数の名前を見る
docker compose up -d                                                 # 直したあとに読み直す（.env が変わったコンテナを作り直す）
docker compose ps                                                    # api と web が healthy になるのを待つ
```

- 写した変数のうち、秘密（`BETTER_AUTH_SECRET`、`LOCATION_FUZZ_SECRET`）は自分の値にします（例：`openssl rand -base64 32`）。`LOCATION_FUZZ_SECRET` は 32 文字以上で、ないと `api` が起動しません。
- `LOCATION_FUZZ_SECRET` は、公開精度「約 1 km」の円の位置を決める鍵です（会員ごとに HMAC で格子をずらす）。鍵を替えると、「約 1 km」の投稿の円は、地点か公開精度を変えて保存し直したときに新しい鍵で作り直されます（本文だけの編集では円は動かず、保存した地点も変わりません）。漏れたとき以外は替えません。
- 既存の行は消さずに、足りない行だけを足します。
- `docker compose restart` は `.env` を読み直しません（コンテナを作り直さないため）。`.env` を変えたら `docker compose up -d` を使います。

### ログインと認証

ログインは Google のアカウントだけで、API の Better Auth（`better-auth`）が扱います。窓口は `{WEB_ORIGIN}/api/auth/*` です（Web の `/api/*` の転送で API に届きます）。API の環境変数は次のとおりです（説明と見本は `.env.example`）。

| 変数 | 必須 | 説明 |
|---|---|---|
| `WEB_ORIGIN` | はい | 公開の Web の origin（`https://example.jp` のようにパスなし）。ローカルは `http://localhost:3000`（`WEB_HOST_PORT` を変えたら合わせる） |
| `TRUSTED_WEB_ORIGINS` | いいえ | Origin の検査で追加で許す origin（カンマ区切り）。`WEB_ORIGIN` はいつも許す。ローカルは E2E のブラウザの `http://web:3000` |
| `BETTER_AUTH_SECRET` | はい | Cookie の署名などに使う秘密（32 文字以上） |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | はい | Google の OAuth のクライアント。仮の値でも API は起動するが、Google のログインは失敗する |
| `ADMIN_GOOGLE_SUBS` | いいえ | 管理者にする Google のアカウントの識別子（sub）のカンマ区切り。画面からは変えられない |
| `AUTH_TEST_LOGIN` | いいえ | `enabled` のときテスト専用のログインを開く。既定は `disabled` |

#### Google の OAuth のクライアントを作る

本物の Google のログインを試すときだけ要ります（E2E と単体テストはテスト専用のログインを使うので要りません）。

1. Google Cloud Console でプロジェクトを選び、「API とサービス」の「OAuth 同意画面」を設定します。スコープは `openid` と `profile`（名前と基本のプロフィール）だけにし、メールのスコープは足しません。
2. 「認証情報」で「OAuth クライアント ID」を作ります。種類は「ウェブ アプリケーション」です。
3. 「承認済みのリダイレクト URI」に `{WEB_ORIGIN}/api/auth/callback/google` を足します。ローカルは `http://localhost:3000/api/auth/callback/google`、本番は `https://{公開のドメイン}/api/auth/callback/google` です。「承認済みの JavaScript 生成元」は要りません。
4. 表示されたクライアント ID と秘密を `.env` の `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` に書き、`docker compose up -d` で読み直します。

#### 管理者の識別子（sub）を調べる

管理者は、Google のアカウントの識別子（sub）を `ADMIN_GOOGLE_SUBS` に書いて決めます。sub は画面に出さないので、DB から調べます。

1. 管理者にするアカウントで一度ログインし、「設定」の画面で表示名を、ほかの会員と重ならない一時的な名前（例：`admin-check-7f3a`）に変えて保存します。
2. DB で、その表示名の会員の Google のアカウントの識別子を読みます。

   ```bash
   docker compose exec db psql -U app -d menehune -c \
     "select a.account_id from accounts a join users u on u.id = a.user_id where a.provider_id = 'google' and u.name = 'admin-check-7f3a';"
   ```

   （`-U` と `-d` は `.env` の `POSTGRES_USER`、`POSTGRES_DB`）
3. 出た値を `ADMIN_GOOGLE_SUBS` に足し（複数ならカンマ区切り）、`docker compose up -d` で読み直します。次の要求から、その会員は管理者になります。一覧から外すと、次の要求から一般の会員に戻ります。
4. 表示名を元に戻します。

#### テスト専用のログイン

`AUTH_TEST_LOGIN=enabled` のとき、Google を通さずに、決めた sub と名前で会員としてログインする窓口を開きます。E2E が使います（ローカルの `.env.example` は `enabled`）。

- **本番では有効にしません**。有効にできるのは `NODE_ENV` が `development` か `test` のときだけです。それ以外（未設定や `production`）で `enabled` にすると、API は `AUTH_TEST_LOGIN` の名前を出して起動を止めます。compose の api は `NODE_ENV=development` で動きます。
- 本番の `.env` では、`AUTH_TEST_LOGIN` を書かないか `disabled` にします。

#### 手動のログインの確認

本物の Google のクライアント（上の手順）で、次を確かめます。`better-auth` の版を上げたときもやり直します。

1. **初回のログイン**：未ログインで「ログイン」の画面から Google でログインします。Google の同意の画面に、名前と基本のプロフィールだけが出る（メールアドレスの取得を求めない）ことを確かめます。ログインのあと、元の画面に戻り、ヘッダーに表示名（Google の名前）が出ます。
2. **2 回目のログイン**：ログアウトして、同じアカウントで再びログインします。新しい会員は作られず、設定の画面で変えた表示名が保たれます。
3. **Google の画面での取り消し**：ログインの途中、Google の画面で取り消すか、閉じて戻ります。会員は作られず、ログインの画面（`/login?error=access_denied`）に、取り消したことの文言が出ます。
4. **保存しない値**：DB で、`users` の `email` が `{UUID}@member.invalid`、`image` が空、`accounts` のトークンと `scope` が空、`sessions` の `ip_address` と `user_agent` が空であることを確かめます。

### 起動の順とサービス

| サービス | 役割 | いつ動くか |
|---|---|---|
| `deps` | リポジトリ（bind mount）に `pnpm install --frozen-lockfile` を実行して終わる。pnpm のストアは named volume `pnpm-store` | 起動のたび（入れ直すものがなければすぐ終わる） |
| `db` | PostgreSQL 18 + PostGIS。データは named volume `pgdata` | 常に |
| `migrate` | まだ適用していない DB の構造の変更を適用して終わる（`pnpm db:migrate`） | `deps` と `db` のあと、起動のたび |
| `api` | Hono の API（`tsx watch`。ソースの変更で再起動する） | `migrate` が成功したあと |
| `web` | Next.js の開発サーバ。ブラウザからの `/api/*` は `api` に転送する | `api` が healthy になったあと |
| `e2e` | Playwright（プロファイル `e2e` のときだけ） | `docker compose --profile e2e run --rm e2e` のとき |
| `geo-import` | GDAL のイメージで、取得した区域のデータを `geo_staging` に入れて終わる（プロファイル `geo` のときだけ。「区域のデータ」） | `docker compose --profile geo run --rm geo-import` のとき |

### 止める、消す

```bash
docker compose down       # 止める。DB のデータ（pgdata）は残る
docker compose down -v    # DB のデータと pnpm のストアも消す（空の状態に戻す）
```

## 2. 検査のコマンド

検査は、コンテナの中で実行します。ホストに pnpm があれば、同じものをホストで実行することもできます（ただし「ホストの pnpm の注意」を読むこと）。

| 検査 | コンテナで（ホストに Docker だけ） | ホストの pnpm で |
|---|---|---|
| 型 | `docker compose run --rm -w /workspace api pnpm typecheck` | `pnpm typecheck` |
| ESLint（依存の向きを含む） | `docker compose run --rm -w /workspace api pnpm lint` | `pnpm lint` |
| 単体テスト | `docker compose run --rm -w /workspace api pnpm test` | `pnpm test` |
| 性能のテストだけ（名前に `perf 8.5` か `perf 9.4` を含むもの。基準は `PERF_BUDGET_MS`、既定 1000ms） | `docker compose run --rm -w /workspace api pnpm test:perf` | `pnpm test:perf` |
| 結合テスト（DB が要る） | `docker compose run --rm -w /workspace api pnpm test:integration` | `pnpm test:integration` |
| 静的な検査（辞書、トークン、コントラスト） | `docker compose run --rm -w /workspace api pnpm check` | `pnpm check` |
| E2E（Playwright） | `docker compose --profile e2e run --rm e2e` | `pnpm test:e2e`（中身は左と同じ） |

- **カバレッジ**：`pnpm test:coverage` は計測で遅くなるので、性能のテスト（名前に `perf` と要件の番号を含むもの。天文現象の `perf 8.5` と暦の窓口の `perf 9.4`）を飛ばします（`PERF_SKIP=1`）。`pnpm test:perf` は `-t "perf [0-9]"` でこれらだけを選びます。性能のテストを足すときは、名前に `perf {要件の番号}` を入れ、`PERF_SKIP` と `PERF_BUDGET_MS` を読みます。CI は続けて `pnpm test:perf` を計測なしで動かし、要件の 3 秒（`PERF_BUDGET_MS=3000`）を確かめます。
- **E2E**：
  - Web が healthy になるのを待ってから、Compose の中のブラウザで `http://web:3000` を開きます。
  - `e2e` のあとに書いた引数は `playwright test` に渡ります（例：`docker compose --profile e2e run --rm e2e e2e/layout.spec.ts -g "7.9"`）。
  - 失敗したときのスクリーンショットとトレースは `test-results/` に残ります（Git の管理外）。
- **結合テスト**：テストごとに、一時の DB を作って消します。接続先は、コンテナの中では `DATABASE_URL`、ホストでは `.env` の `DB_HOST_PORT` から決まります（`TEST_DATABASE_URL` で上書きできます）。
- **単体テストの置き場所**：テストは、テストするファイルの隣に置きます。
  - 単体：`*.test.ts(x)`
  - 結合：`*.int.test.ts`
  - 型：`*.test-d.ts`
  - E2E：`e2e/*.spec.ts`

### ホストの pnpm の注意

ホストの pnpm と、コンテナの pnpm（`/pnpm-store`）は、ストアの場所が違います。そのため、ホストで `pnpm install`、`pnpm add`、`pnpm typecheck`、`pnpm check` を実行すると、ホストのストアで `node_modules` が入れ直されます（中で `pnpm -r` を呼ぶものも入れ直します）。そのあと Compose のサービスを起動し直すと、今度は `deps` がコンテナのストアで入れ直します。

- **起きること**：入れ直しのあいだ、動いている `api` と `web` がモジュールを見失って `unhealthy` になります。
- **戻し方**：`docker compose restart api web` で戻ります。
- **避け方**：検査はコンテナのコマンドで実行し、依存はコンテナの中で足します（「依存を足す」を参照）。

## 3. 機能の足し方

### ページ（`apps/web`）

1. `apps/web/src/app/{ルート}/page.tsx` を作ります。準備中のルート（`/calendar` など）は、`<PendingPage>` を自分の画面に置き換えます。機能の部品は `apps/web/src/features/{spec}/` に置きます（`components/` は共通レイアウトと出典表示などの共通の部品だけ）。
2. ページの題名は `generateMetadata` で、画面の題名のキー（`screen.{画面ID}.title`）を使います。layout のひな形が「{題名} | 星と暦」にします。
3. 文言は `getT()`（Server の部品）か `useT()`（Client の部品）で、辞書のキーから取り出します。
4. スタイルは部品ごとの `*.module.css` に書き、値はデザイントークン（`var(--…)`）だけを使います（`pnpm check` が検査します）。メディアクエリの幅は、ブレークポイントのトークンと同じ値にします。
5. メインメニューに項目を足すときは、`components/shell/nav-items.ts` を直します。
6. 振る舞いは `e2e/*.spec.ts` に E2E で書きます。文言は `e2e/helpers/messages.ts` の `msg()` で辞書から引きます。はみ出しの検査は `e2e/overflow.spec.ts` の `PAGES` にページを足します。
7. Web から API を呼ぶときは、型付きのクライアントを使います。
   - サーバ（Server の部品と Server Action）：`platform/api-client-server.ts` の `getServerApiClient()`。`next/headers` と環境変数を読むので、Client の部品からは import しません
   - ブラウザ（Client の部品）：`platform/api-client.ts` の `getBrowserApiClient()`
   - エラーの応答は `readApiErrorMessageKey()` で文言のキーにし、`t()` で表示中の言語の文にして画面に出します（回数の超過は `error.rate-limited`）。
   - 画面から API を呼ぶ最初の機能では、エラーの文が表示中の言語で出ることを E2E で確かめます（要件 10.5、11.2。この基盤の spec には API を呼ぶ画面がないので、キーへの変換までを単体テストで確かめている）。

### API（`apps/api`）

1. `apps/api/src/routes/{spec}.ts` に、Hono のルートを返す関数を作ります（例：`healthRoute(deps)`）。
2. `apps/api/src/app.ts` の `.route('/health', …)` のチェーンの最後に `.route('/{spec}', {spec}Route(deps))` を足します（規約 1）。
3. 入力は zod で検証します。エラーは `@menehune/shared` の `ApiErrorBody`（コードと文言のキー）の形で返します（`http/errors.ts` の補助を使います）。
4. Web は API の型（`AppType`）を `import type` するだけなので、ルートを足せば Web のクライアントにも型が付きます。

#### 投稿、コメント、お知らせの窓口（`routes/posts-comments.ts`）

| 窓口 | 中身 | ログイン |
|---|---|---|
| `GET /api/posts/recent` | 新しい投稿（10 件まで） | 不要 |
| `GET /api/posts?date=YYYY-MM-DD&page=N` | 対象日ごとの一覧（30 件ごと） | 不要 |
| `GET /api/posts/:id` | 詳細とコメントの木。見られなければ状態だけ（会員だけ、一時非表示、削除済み） | 不要 |
| `POST /api/posts`、`PUT /api/posts/:id`、`DELETE /api/posts/:id` | 投稿の作成、編集、削除 | 要る |
| `POST /api/posts/:id/comments`、`DELETE /api/comments/:id` | コメントの作成（返信は `parentId`）、削除 | 要る |
| `GET /api/me/posts?page=N` | 自分の投稿（削除済みと一時非表示を含む） | 要る |
| `GET /api/me/notices?page=N`、`GET /api/me/notices/unread` | お知らせの一覧、未読の件数（受け取りがオフなら `null`） | 要る |
| `POST /api/me/notices/read-all`、`POST /api/me/notices/:id/read` | お知らせの既読 | 要る |

- 変更の窓口は、同じサイトからの要求だけを受け付けます（他のサイトからは 403、未ログインは 401）。
- 会員ごとの回数の上限は、1 時間に投稿 10 件、コメント 60 件です（超えると 429）。
- 表示の判定（削除済み、一時非表示、会員だけ）は `posts/visibility.ts` に 1 か所にまとめてあります。一覧や件数の条件を足すときは、そこにある関数を使います。
- 退会すると、`server.ts` の `withdrawalSteps` に入れた `postsWithdrawalStep` が、退会のトランザクションの中で会員の投稿とコメントを削除済み（理由 `withdrawal`）にします。テストの `testAppDeps` も同じ一覧を使います。

#### 定期的な処理（`posts/maintenance.ts`）

- `server.ts` が起動のときに始めます。1 回目は起動の 1 分後で、その後 1 時間ごとに動きます。終わるとき（SIGTERM、SIGINT）はタイマーを止めてから、HTTP の受け付けと DB を閉じます（`shutdown.ts`）。
- 1 回の実行で、1 つのトランザクションの中で次を行います。
  - 作ってから **90 日**を過ぎたお知らせを消す
  - 削除から **180 日**を過ぎた投稿とコメントの本文を消す（行は残す。削除から 180 日を過ぎた投稿の下のコメントの本文も消す）
- 日数は `@menehune/shared` の `NOTICE_RETENTION_DAYS` と `DELETED_CONTENT_RETENTION_DAYS` です。プライバシーポリシーの文面（`privacy.retention.body`）と合わせて変えます。
- 終わると `maintenance done`（消した件数）、失敗すると `maintenance failed` のログが出ます。本文はログに出しません。動いたかは `docker compose logs api | grep maintenance` で確かめます。
- 失敗しても API は止まらず、次の回にやり直します（何度動いても同じ結果になります）。API を止めるときは、途中の回を待ちません（DB を閉じるまでの約 1 秒で終わらなかった回は戻り、次の起動でやり直します）。
- **API は 1 台だけで動かす前提**です。2 台以上で動かすときは、1 台だけが処理するように advisory lock を足します。

### DB（`packages/db`）

1. 表を `packages/db/src/schema/{spec}.ts` に書き、`schema/index.ts` から書き出します（PostgreSQL の schema は `public`。`platform` は使いません）。
2. 構造の変更の SQL を作ります：`docker compose run --rm -w /workspace api pnpm db:generate`（`packages/db/migrations/` に SQL と `meta/` ができます）。
3. 生成された SQL を読んで確かめます。空間型（PostGIS の `geometry`、`geography`）の列は特に確かめます（規約 4）。
4. 適用します：`docker compose run --rm migrate`（または `docker compose up -d` で起動し直す）。適用した変更は `platform.schema_migrations` に記録されます。
5. 適用済みの SQL のファイルは書き換えません（checksum が合わずに失敗します）。直すときは新しい変更を足します。

### 区域のデータ（`packages/db/geo`）

投稿の位置（080）の市区町村、都道府県、国の判定に使う区域の表（`geo_municipalities`、`geo_prefectures`、`geo_countries`）と、その版（`geo_datasets`）です。判定は外部のサービスを使わず、この表だけで行います（要件 3.12）。表が空のあいだ、位置の確かめは 503 になります（投稿そのものは位置なしで作れます）。

- **開発と E2E**：`.env` の `GEO_FIXTURE=enabled` のとき、`migrate` が構造の変更のあとに、小さな fixture（`packages/db/geo/fixtures/`）を**区域の表が空のときだけ**入れます（`db:geo:fixture --if-empty`）。版は `fixture:N03-2026`、`fixture:5.1.2` と記録されます。結合テストは一時の DB ごとに fixture を入れます。
- **本番（と、実データで確かめたいとき）**：次の 3 つの手順で実データを取り込みます。本番では `GEO_FIXTURE` を書きません。

| データ | 版 | 出典とライセンス |
|---|---|---|
| 国土数値情報（行政区域データ）N03 | N03-2026（基準日 2026-01-01）。全国の ZIP 約 803 MB | 国土交通省。CC BY 4.0（出典と、加工した旨を出典表示のページに出す） |
| Natural Earth 1:10m admin-0 countries（日本の視点の版） | 5.1.2。GeoJSON 約 13 MB | パブリックドメイン |

#### 取り込む

```bash
# 1. 取得：geo/datasets.ts の URL から取り、SHA-256 を確かめて .geo-cache/ に置く（合わなければ止まる。合うファイルがあれば取り直さない）
docker compose run --rm -w /workspace api pnpm --filter @menehune/db db:geo:fetch
# 2. staging に入れる：GDAL のコンテナの ogr2ogr で geo_staging（n03、countries）を作り直して入れ、入れた版を geo_staging.versions に書く
docker compose --profile geo run --rm geo-import
# 3. 最終の表を作り直す：geo/build.sql を 1 つのトランザクションで流し、版と取り込んだ日時を geo_datasets に書く
docker compose run --rm -w /workspace api pnpm --filter @menehune/db db:geo:build
```

- `.geo-cache/` はリポジトリの直下にでき、commit しません（`.gitignore`）。1 の取得には回線によって数十分かかります。
- 3 は、`geo_staging.versions` の版が定数（`@menehune/shared` の `GEO_DATASET_VERSIONS`）と違えば何も変えずに止まります。途中で失敗しても前の表が残ります。どの手順も、何度流しても同じ結果です。全国の区域をまとめるので、3 は数分かかります（N03-2026 で約 2 分。2 は十数秒）。結果は市区町村 1,747（政令市は市で 1 行、北方領土の 6 村を含む）、都道府県 47、国 245 です。
- 3 の規則（`geo/build.sql`）：所属未定地（コードの末尾が `000`）は市区町村に入れず、都道府県の区域にだけ含めます。政令市の区は、`geo/datasets.ts` の 20 市の表で市のコードと名前の 1 行にまとめます（表にない市の区があれば止まります）。国のコードは `ISO_A2_EH`（`-99` なら `ADM0_A3`）で、同じコードの地物（フランスとクリッパートン島など）は 1 行にまとめ、名前は本国の地物から取ります。fixture の読み込み（`scripts/geo-fixture.ts`）も同じ規則です。
- 取り込みが終われば、`geo_staging` は消して構いません（`DROP SCHEMA geo_staging CASCADE`。次の 2 で作り直されます）。
- **注意**：`pnpm --filter @menehune/db db:geo:fixture` を `--if-empty` なしで流すと、取り込んだ実データを fixture で**上書きします**。実データを入れた DB では流しません（`migrate` は `--if-empty` なので上書きしません）。開発の DB を fixture に戻したいときは、逆にこれを流します。

#### データを更新する（市町村の合併、新しい版）

1. 新しい版の URL とファイル名を確かめ、`packages/shared/src/locations.ts` の `GEO_DATASET_VERSIONS`（版と基準日。出典表示のページが表示します。要件 11.2）と、`packages/db/geo/datasets.ts` の URL、ファイル名、ZIP の中の GeoJSON のパス、SHA-256 を一緒に変えます。SHA-256 は、取得したファイルを自分で確かめて（`sha256sum`）書きます。
2. 政令市が増えたら、`geo/datasets.ts` の `DESIGNATED_CITIES` に足します（足りなければ 3 の手順が市の名前を出して止まります）。
3. 上の「取り込む」の 3 つの手順を流し、件数（`db:geo:build` が出す）と、出典表示のページの版を確かめます。fixture の版（`fixture:` を前に付けた値）は定数から作るので、変える必要はありません。
4. 保存済みの投稿の地名は保存のときの写しなので、更新しても変わりません（要件 3.11）。

### 天気と地図の提供元の切り替え

コードを変えずに、環境変数で替えます（要件 11.3、11.4）。値の見本は `.env.example` にあります。替えたら `api` か `web` を起動し直します。

- **天気（`api`）**：
  - `WEATHER_PROVIDER`：`open-meteo`（既定）か `fixed`（固定の値。ネットワークに出ない開発と E2E 用。`NODE_ENV=production` では選べず、API が起動しません）。
  - `WEATHER_API_URL`、`WEATHER_HISTORY_API_URL`：予報と、90 日より前の天気の接続先。既定は Open-Meteo の無償の API（非商用、API キーなし）。有償の契約では `customer-api.open-meteo.com` の URL に替え、`WEATHER_API_KEY` を書きます。
  - 利用の上限などで応答しないときは、天気の取得の失敗として扱い、やり直します。投稿のほかの操作は妨げません（要件 11.5）。
  - 提供元を Open-Meteo 以外に替えるときは、出典（`apps/web/src/content/attribution.ts` と辞書の `attribution.weather.*`）と、提供元の名前を書いたプライバシーポリシーの文面（`privacy.sharing.body`）も直します。
- **地図（`web`）**：
  - `MAP_TILE_URL`：`{z}`、`{x}`、`{y}` を含む http(s) の URL。既定は地理院タイルの標準地図。
  - `MAP_TILE_ATTRIBUTION`、`MAP_TILE_ATTRIBUTION_URL`：地図の右下に出す出典の文字とリンク。提供元の規約が求める表示にします。
  - `MAP_MAX_ZOOM`、`MAP_MAX_ZOOM_ABROAD`：国内と国外の最大の縮尺（0〜22。国外は国内以下）。地理院タイルの標準地図は国内 18、全世界 8 までです。
  - 替えたら、出典表示のページ（`attribution.map.*`）の項目も合わせます。

### 文言（`packages/i18n`）

- `packages/i18n/messages/ja.json` と `en.json` の両方に、同じキーを足します。キーはドット区切りの英小文字・数字・ハイフンで、分類から始めます（例：`nav.calendar`、`error.server`）。
- `pnpm check` が、日英のキーの一致、キーの規約、空の値を検査します。
- 言語を足す手順は `packages/i18n/README.md` にあります。

### 出典表示とプライバシーポリシー

- **出典**：外部のデータを使い始める機能は、`apps/web/src/content/attribution.ts` の自分の章の `entries` に、名前、提供元、ライセンス、URL を足します。
- **個人の情報**：個人の情報を使い始める機能は、`apps/web/src/content/privacy.ts` の自分の章の `bodyKey` に文面のキーを入れます。
- どちらの文言も辞書に足します。中身が空の章には「準備中」が出ます。

### 共有のパッケージ（`packages/`）

1. `packages/{name}/` を作り、`package.json` の名前を `@menehune/{name}` にします。ビルドはせず、`exports` で `src/*.ts` を直接公開します。
2. `tsconfig.json` は `../../tsconfig.base.json` を継ぎます。検査のスクリプトがあれば `scripts/` に置き、`check` から呼びます。
3. 依存の向きを `eslint.config.mjs` の `no-restricted-imports` に足します。
   - `packages/*` は `apps/*` に依存しません。
   - `shared` はどこにも依存しません。
4. 使う側の `package.json` に `"@menehune/{name}": "workspace:*"` を足し、依存を入れ直します（次の「依存を足す」）。

#### 天文計算（`packages/astro-core`）

天文現象と日月の出没を、国立天文台 暦計算室と同じ定義で求めるパッケージです。説明は `packages/astro-core/README.md` にあります。

- **依存**：astronomy-engine（版を固定）だけに依存し、ほかの `@menehune/*` には依存しません。`src/` は Node 固有のモジュールとグローバルを使いません（ブラウザでも動かすため。ESLint が検査します）。
- **入口**：
  - `@menehune/astro-core`：計算の関数。API（`apps/api`）が使います。
  - `@menehune/astro-core/contract`：型と定数だけ（astronomy-engine を読みません）。Web（`apps/web`）はこの入口だけを使い、計算の結果は API から受け取ります。Web から本体を import すると ESLint が落とします（計算ライブラリを Client の束に入れないため）。
- **国立天文台との照合**：`src/naoj.test.ts` が `fixtures/naoj/{year}.json` と照らし合わせます（`pnpm test` に入ります）。
  - fixture を取り込み直す、または年を足す手順は `packages/astro-core/fixtures/naoj/README.md` にあります。年を足したら `src/contract.ts` の `VERIFIED_YEAR_RANGE.to` を広げます。
  - `VERIFIED_YEAR_RANGE.to` が「今年（日本時間）の翌年」より前になると、`pnpm check` が取り込みを促す警告を出します（警告だけで、検査は落ちません）。
  - astronomy-engine の版を変えるときの手順は、README の「計算ライブラリの版を変えるとき」です（次の「依存を足す」も参照）。
- **星図の空の様子（050）**：`computeSky` が、ある時刻と地点の太陽、月、惑星の高度と方位、J2000 の赤道座標から地平座標への回転の行列、昼間かどうかを返します。API の `/api/astronomy/sky` がこれを返し、Web は行列を星表に掛けて全天図を描きます（ブラウザで astronomy-engine を動かしません）。
  - 国立天文台の資料に高度と方位の表がないので、JPL Horizons の値（`fixtures/horizons/sky.json`）と照合します（`src/sky.horizons.test.ts`、`pnpm test` に入ります。ネットワークには出ません）。
  - 照合の値を取り直す手順は、`packages/astro-core/README.md` の「JPL Horizons との照合」にあります（`docker compose run --rm -w /workspace/packages/astro-core api node scripts/fetch-horizons-fixtures.ts`）。

#### 星表（`packages/star-catalog`）

星図（050）の恒星、星座線、星座の名前の位置のデータと、それを読み込む関数のパッケージです。説明は `packages/star-catalog/README.md` にあります。

- **依存**：何にも依存しません（`@menehune/*` も外部のライブラリも使いません）。`src/` は Node 固有のモジュールとグローバルを使いません（Web の束に入るため。ESLint が検査します。`scripts/` とテストは対象外）。
- **使う側**：Web（`apps/web`）だけが使います。`loadStarCatalog()` が JSON を動的に読み込むので、星表は星図の画面を開いたときに別の束で届きます。
- **データ**：`data/stars.json`（V 6.5 等以下の 8,404 個）と `data/constellations.json`（88 星座）は、`sources/` の元のデータ（BSC5 と d3-celestial）から前処理のスクリプトで作り、commit します。手で書き換えません（テストが作り直した結果と 1 バイトずつ比べます）。
  - 元のデータを取り直す手順と、作り直す手順（`node packages/star-catalog/scripts/build-catalog.ts`）は、README の「取得と前処理の手順」にあります（要件 12.4）。
  - 継承の義務のあるライセンス（CC BY-SA など）のデータは使いません。データを足すときの確認の手順も README にあります。

#### 暦の計算（`packages/almanac-core`）

日付ごとの暦の情報（六曜、旧暦、正午月齢と月の相、二十四節気、七十二候、雑節、祝日）を、1900〜2100 年について求めるパッケージです。説明は `packages/almanac-core/README.md` にあります。

- **依存**：`@menehune/astro-core`（太陽黄経、朔、月の相）だけに依存し、ほかの `@menehune/*` と `apps/*` には依存しません。`src/` は Node 固有のモジュールとグローバルを使いません（ESLint が検査します。`scripts/` とテストは対象外）。
- **依存の向き**：本体（`src/index.ts`）は自分の契約（`src/contract.ts`。何も import しない）と astro-core を読みます。API（`apps/api`）は本体を使い、`/api/almanac/days` で暦を返します。Web（`apps/web`）は `@menehune/almanac-core/contract`（型と定数だけ）だけを使い、暦は API から受け取ります。Web から本体を import すると ESLint が落とします（暦と天文の計算を Client の束に入れないため）。
- **国立天文台と内閣府との照合**：`src/naoj.test.ts` が `fixtures/` の暦要項（`yoko/{year}.json`）、内閣府の祝日の表（`cao-holidays.json`）、暦象年表の正午月齢（`moon-age-samples.json`）、旧暦 2033 年問題の案（`lunar-2033.json`）と照らし合わせます（`pnpm test` に入ります。ネットワークには出ません）。
  - 暦の計算、祝日の規則の表、一度きりの祝日を変えたら、照合のテストを含む `pnpm test` が通ることを確かめます（要件 11.8）。照合が落ちたときは、fixture や期待値を計算に合わせて書き換えず、計算か表を直します。手順は README の「変えたときの手順」と「法律が変わったときの手順」です。
  - fixture を取り込み直す、または年を足すときは、`docker compose run --rm -w /workspace api node packages/almanac-core/scripts/fetch-fixtures.ts`（年を指定するときは末尾に `2028`、内閣府の CSV だけなら `cao`）を実行し、`pnpm test` を通して差分を確かめてから commit します。詳しくは `packages/almanac-core/fixtures/README.md` の「取り込みのやり直し」にあります。
  - 国立天文台が翌年の暦要項を公開したら（例年 2 月ごろ）、その年を取り込み、`src/contract.ts` の `ALMANAC_VERIFIED_YEAR_RANGE.to` を広げます。fixture の年とこの範囲がそろわないと照合のテストが落ちます。範囲を直接書いている `src/contract.test.ts` の期待も合わせて直します。

### 依存を足す

コンテナの中の pnpm で足します（ホストの pnpm で足すと、動いているサービスが落ちます。「ホストの pnpm の注意」を参照）。

```bash
docker compose run --rm --no-deps deps pnpm add <パッケージ>@<版> --filter @menehune/<name> --store-dir /pnpm-store
```

- 版は固定します（`^` を付けない）。
- 公開されたばかりの版（目安は 1 日以内）は使いません。
- `@playwright/test` の版を変えるときは、`compose.yaml` の `e2e` のイメージ（`mcr.microsoft.com/playwright:v{版}-noble`）も同じ版にします。違うとブラウザが見つかりません。
- `astronomy-engine`（`@menehune/astro-core`）の版を変えるときは、国立天文台の資料との照合のテスト（`packages/astro-core/src/naoj.test.ts`）を含む `pnpm test` が通ることを確かめます。手順は `packages/astro-core/README.md` の「計算ライブラリの版を変えるとき」。

## 4. 規約

1. **API のルートはチェーンで足す**：`createApp` は `.route()` を 1 つのチェーンでつなぎ、その戻り値の型を `AppType` にします。`app.route(...)` を別の文に分けると、Web のクライアントの型からそのルートが消えます。
2. **利用者が書いた文を `t` に渡さない**：`t` には固定の文言のキーだけを渡します。投稿の本文や表示名などは、訳さずにそのまま表示します。
3. **`drizzle-kit migrate` と `drizzle-kit push` を使わない**：これらは `platform.schema_migrations` の記録を飛ばします。生成は `pnpm db:generate`、適用は `pnpm db:migrate`（Compose の `migrate`）だけを使います。
4. **空間型の列は、生成された SQL を確かめる**：Drizzle が生成する PostGIS の列の型、SRID、空間の索引（GiST）が意図どおりかを、適用の前に SQL で確かめます。
5. **辞書の例外は、最後の手段のエラーのページだけ**：`apps/web/src/app/global-error.tsx` は、ルートのレイアウト自体が失敗したときに出すページです。辞書を読めない場合に備え、日英の固定の文を直接書きます。ほかのページと部品は、すべての文言を辞書から取り出します。
6. **見た目の値はトークンだけ**：色、余白、文字の大きさは `packages/design-tokens/tokens.css` のトークンを使い、リテラルの値を書きません。
7. **コメントは日本語**：コードのコメントは日本語で書き、識別子、ログ、エラーのコードは英語にします（`.kiro/steering/tech.md` の Code Comments）。

## 5. 困ったとき

| 症状 | 原因と対処 |
|---|---|
| `api` か `web` が `unhealthy` で、ログに `Cannot find module …/node_modules/.pnpm/…` | `node_modules` が入れ直された（「ホストの pnpm の注意」）。`docker compose restart api web` |
| `docker compose up` でポートの衝突 | `.env` の `DB_HOST_PORT`、`API_HOST_PORT`、`WEB_HOST_PORT` を空いている番号に変える |
| `migrate` が `migration failed: {tag}` で止まる | その変更の SQL を直す。適用済みの変更のファイルを書き換えた場合は checksum が合わないので、元に戻して新しい変更を足す |
| E2E で、ブラウザの実行ファイルが見つからない | `@playwright/test` の版と、`compose.yaml` の `e2e` のイメージの版がずれている |
| E2E の位置と天気（`e2e/post-location-weather.spec.ts`、はみ出しの検査の位置つきの投稿）で、天気が「取得中」のまま、または区域の形や地名が出ない | 天気は固定の値の提供元、区域は fixture に頼る。`.env` を `WEATHER_PROVIDER=fixed` と `GEO_FIXTURE=enabled` にして `docker compose up -d`（区域の表が空なら `migrate` が fixture を入れる） |
| `EACCES`（権限のエラー）で `node_modules`、`.next`、`test-results/` に書けない | ホストの利用者の uid が 1000 でない（「必要なもの」）。`id -u` を確かめ、uid 1000 の利用者で作業するか、そのファイルの持ち主を直す |
| `api` の起動が `missing environment variable: …` で止まる | `.env` にその変数がない（「既存の `.env` を直す」）。`.env.example` と見比べて足し、`docker compose up -d` |
| Web の起動が `API_INTERNAL_URL` の検証で止まる | `.env` に `API_INTERNAL_URL` がない。`.env.example` と見比べる |
