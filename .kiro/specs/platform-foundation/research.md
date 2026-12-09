# Research & Design Decisions

## Summary
- **Feature**: `platform-foundation`
- **Discovery Scope**: New Feature（コードのないモノレポを新しく作る。ui-mockups の成果を取り込む）
- **Key Findings**:
  - モック集の辞書（635 キー）は、ドットで区切った平らなキーで、25 キーが別のキーの頭の部分と重なる（例：`screen.attribution.almanac` と `screen.attribution.almanac.body`）。next-intl はドットを入れ子の区切りとして扱うので、この辞書をそのまま載せられない。i18n は自前の薄い仕組みにする
  - hono 5.0.0 は 2026-12-08 に出たばかりで、hono-rate-limiter 0.5.4 の peer は `hono ^4.10.8`。hono は 4.13 系に固定する
  - typescript-eslint 8.75 の peer は `typescript <6.1.0`。TypeScript 7.0 は使わず、6.0 系に固定する
  - 言語を URL に入れないので、サーバが表示の言語を知る手段は Cookie だけになる。Cookie を保存できないブラウザでは切り替えが効かない。これを受けて要件 4.6 を「保存できないことを知らせる」に直した（利用者の判断。2026-12-09）

## Research Log

### 言語を URL に入れない多言語化
- **Context**: 要件 4（言語は URL に入れず、保存値、ブラウザの言語、日本語の順で決める）
- **Sources Consulted**: next-intl「without i18n routing」の手順書、next-intl の examples
- **Findings**:
  - next-intl は、ルーティングを使わない構成（Cookie から言語を読む `i18n/request.ts`）に対応している
  - しかし、next-intl はメッセージのキーのドットを入れ子として扱う。モック集の辞書は平らなドット区切りのキーで、葉と節が重なるキーが 25 ある（`screen.login.not-received`、`screen.report.kind`、`screen.admin.column.*`、`screen.attribution.*` など）
  - モック集の `assets/js/i18n.js` は、`{name}` の差し込み、キーが無いときの `⟦key⟧` 表示、日本時間で固定した 6 つの日付の書式を、`Intl.DateTimeFormat#formatToParts` で実装済みで、単体テストもある
- **Implications**: next-intl を採らず、モック集の仕組みを TypeScript に移した小さな i18n パッケージを作る。キーの改名はしない（モック集との対応と、後続の spec の brief が参照するキーを保つため）。steering の tech.md（next-intl）を、設計の承認後に直す

### API の枠組みと Web との型の共有
- **Context**: 要件 2.4（API の応答の形と Web 側の使い方が合わないとき型検査で失敗する）、roadmap の「Hono または Fastify」
- **Sources Consulted**: Hono の RPC ガイド（hono.dev/guides/rpc）、モノレポでの型の推論の不具合の報告（honojs/hono#4128 など）
- **Findings**:
  - Hono の RPC は、サーバが `AppType` を書き出し、クライアントが `hc<AppType>()` で型付きのクライアントを作る。両方の tsconfig で `strict` が要る
  - 型の推論はルートの定義をメソッドのチェーンでつなぐことに依存する。チェーンが切れると型が `unknown` に落ちる
  - `import type` で読むので、サーバのコードは Web の配布物に入らない
- **Implications**: Hono を採る。ルートはチェーンで定義する規約を手順書に書く。型の推論が切れていないことを、型検査の例（Web から存在しない項目を読むと失敗する型テスト）で守る

### 版の確認（2026-12-09、npm レジストリ）
- **Findings**:
  - next 16.5.1（engines `node >=20.9.0`）、react 19.3.1
  - hono 5.0.0（2026-12-08）、4.13.24（2026-12-08）。@hono/node-server 2.1.11（peer `hono ^4 || ^5`）
  - hono-rate-limiter 0.5.4（peer `hono ^4.10.8`）
  - zod 4.6.7、@hono/zod-validator 0.9.1
  - drizzle-orm 0.45.4、drizzle-kit 0.31.11、postgres（postgres.js）4.3.0
  - typescript 7.0.2 / 6.0.3、typescript-eslint 8.75.0（peer `typescript <6.1.0`）、eslint 10.16.0
  - vitest 5.1.2、@playwright/test 1.65.2、pnpm 12.28.0
  - postgis/postgis の Docker イメージ：`18-3.7`
- **Implications**: hono は 4.13 系、TypeScript は 6.0 系に固定する。ほかは最新の安定版を固定する

### DB の構造の変更（drizzle-kit）
- **Sources Consulted**: Drizzle「PostGIS geometry point」ガイド、drizzle-kit の custom migration、drizzle-postgis の不具合の報告
- **Findings**:
  - drizzle-kit は拡張機能を作らない。`drizzle-kit generate --custom` で空の変更を作り、`CREATE EXTENSION postgis;` を書くのが公式の手順
  - drizzle-kit の生成する SQL で、一部の空間型が引用符で囲まれる不具合の報告がある（`"geometry(Point,4326)"`）
  - drizzle の標準の適用の仕組みは、どの変更で失敗したかを名前で報告しない
- **Implications**: 変更の生成は drizzle-kit に任せ、適用は小さな自前の仕組み（変更ごとに 1 つのトランザクションで適用し、失敗した変更の名前を出す）にする（要件 3.4）。空間型の列は、後続の spec が生成された SQL を確かめる規約にする

### 利用回数の制限
- **Sources Consulted**: hono-rate-limiter の文書（standardHeaders、Retry-After）、IETF の RateLimit ヘッダーの案
- **Findings**:
  - hono-rate-limiter は、窓口ごとの上限、送り手を決める関数（`keyGenerator`）、`Retry-After` と `RateLimit-*` ヘッダー、保存先の差し替えに対応している
  - RateLimit ヘッダーは Internet-Draft で、確定しているのは `Retry-After` だけ
- **Implications**: hono-rate-limiter を採り、超えたときの応答は共通のエラーの形に差し替える。`Retry-After` を必ず付け、本文にも秒数を入れる。保存先は当面メモリ（API は 1 台）。複数台にするときは保存先を差し替える

## Architecture Pattern Evaluation

| Option | Description | Strengths | Risks / Limitations | Notes |
|--------|-------------|-----------|---------------------|-------|
| Web と API を分ける（採用） | Next.js が画面、Hono が API。ブラウザからは Web の `/api` を API に転送する | roadmap の決定どおり。API を単体でテストでき、レート制限とエラーの形を 1 か所で決められる | 送り手の IP を Web から API に正しく渡す必要がある | 送り手は、信頼する転送元からの `X-Forwarded-For` で決める |
| Next.js の Route Handler だけで API を作る | API サーバを置かない | 構成が小さい | roadmap と steering の決定（API は別のサーバ）に反する | 採らない |

## Design Decisions

### Decision: i18n は自前の小さなパッケージにする（next-intl を採らない）
- **Context**: 要件 4、5。モック集の辞書のキーの形
- **Alternatives Considered**:
  1. next-intl を使い、辞書を入れ子に変える — 25 キーの改名が要り、モック集と後続の spec の brief との対応が崩れる
  2. next-intl を使い、読み込むときにキーを変換する — 葉と節が重なるキーは変換できない
  3. 自前の小さなパッケージ（採用）
- **Selected Approach**: `@menehune/i18n` に、辞書（言語ごとの JSON）、`t(key, args)`、日付の書式、言語の一覧、Accept-Language の判定を置く。Server Component はサーバで `t` を作り、Client Component には Provider で辞書を渡す
- **Rationale**: モック集の仕組み（単体テスト済み）を移すだけで済み、キーの形を変えない
- **Trade-offs**: 複数形や ICU の書式は使えない。モック集でも使っておらず、必要になったら別のキーで表す
- **Follow-up**: steering の tech.md の next-intl の記述を直す

### Decision: 言語とテーマは Cookie で保存し、サーバで描画する
- **Context**: 要件 4.2、4.3、4.6、8.3、8.4
- **Selected Approach**: 言語は Cookie `locale`、テーマは Cookie `theme`。サーバが `<html lang>` と `data-theme` を付けて返すので、読み込み時に別のテーマが一瞬出ない。「システム設定に合わせる」のときは `data-theme` を付けず、CSS の `prefers-color-scheme` に任せる（モック集と同じ）
- **Trade-offs**: ページが動的な描画になり、静的な配信はできない。投稿のサイトなので影響は小さい

### Decision: DB の変更の適用は自前の小さな仕組みにする
- **Context**: 要件 3.3、3.4
- **Selected Approach**: drizzle-kit が作る SQL と `meta/_journal.json` を読み、まだ適用していない変更を順に、変更ごとに 1 つのトランザクションで適用し、表 `platform.schema_migrations` に記録する
- **Rationale**: 失敗した変更の名前を出せ、失敗した変更だけを巻き戻せる
- **Trade-offs**: drizzle の標準の記録の表（`__drizzle_migrations`）は使わない。drizzle-kit の `migrate` と `push` は使わない規約にする

### Decision: ログイン状態とお知らせの件数は「差し込み口」にする
- **Context**: 要件 7.4〜7.7、Boundary（auth-users と posts-comments が提供する）
- **Selected Approach**: Web に `getViewer()` と `getUnreadNoticeCount()` の 2 つの関数を置く。本 spec の実装は、それぞれ未ログインと `null`（お知らせの機能がない）を返す。auth-users と posts-comments は、この 2 つの関数の中身だけを書き換える
- **Rationale**: 共通レイアウトは型だけに依存し、後続の spec が共通レイアウトを作り直さずに済む

### Decision: 依存のインストールと E2E を Compose の中で行う（設計レビュー 2026-12-09）
- **Context**: 要件 1.1、2.3、7.10。WSL の手元に pnpm がなく、Playwright の Chromium のダウンロードが 2 回とも途中で止まった（steering の作業の記録）
- **Selected Approach**: 使い捨てのサービス `deps` がコンテナの中で `pnpm install` を実行する。E2E はプロファイル `e2e` で、ブラウザ入りの Playwright のイメージで実行する
- **Rationale**: ホストに要るのは Docker だけになり、ブラウザのダウンロードに左右されない
- **Trade-offs**: Playwright のイメージ（約 2GB）を一度だけ取得する。`@playwright/test` の版とイメージの版をそろえる必要がある

### Decision: 差し込み口をファイルごとに分ける（設計レビュー 2026-12-09）
- **Context**: `getViewer`（auth-users）と `getUnreadNoticeCount`（posts-comments）が同じファイルにあると、2 つの spec が同じファイルを書き換え、並行して実装すると衝突する
- **Selected Approach**: `platform/viewer.ts` と `platform/notices.ts` に分ける。型 `Viewer` は `viewer.ts` に置き、`notices.ts` は型だけを読む

## Risks & Mitigations
- Hono RPC の型の推論が、ルートの数が増えると切れる、または重くなる — ルートはチェーンで定義する規約にする。型テストで推論が切れていないことを確かめる。重くなったら機能ごとのクライアントに分ける
- Next.js 16 が TypeScript 6.0 で問題を出す — 最初のタスクで `next build` と型検査を通して確かめる
- 送り手の IP の偽装で利用回数の制限をすり抜けられる — API は、信頼する転送元（設定の `TRUSTED_PROXIES`）からの `X-Forwarded-For` だけを使う。API のポートは開発のためだけに 127.0.0.1 に開く
- drizzle-kit が空間型を引用符で囲む不具合 — 空間型の列を足す spec は、生成された SQL を確かめる規約にする（手順書に書く）

## References
- [next-intl: without i18n routing](https://next-intl.dev/docs/getting-started/app-router/without-i18n-routing) — 採らなかった選択肢の確認
- [Hono RPC](https://hono.dev/guides/rpc) — Web との型の共有
- [honojs/hono#4128](https://github.com/honojs/hono/issues/4128) — モノレポでの型の推論の不具合
- [Drizzle: PostGIS geometry point](https://orm.drizzle.team/docs/guides/postgis-geometry-point) — 拡張機能は自分で作る
- [hono-rate-limiter: standard headers](https://deepwiki.com/rhinobase/hono-rate-limiter/3.5-standard-headers) — Retry-After と RateLimit ヘッダー
- [IETF draft: RateLimit header fields](https://www.ietf.org/archive/id/draft-ietf-httpapi-ratelimit-headers-07.html) — 標準化の状況
- [Next.js 16.5](https://nextjs.org/blog/next-16-5) — 版の確認
