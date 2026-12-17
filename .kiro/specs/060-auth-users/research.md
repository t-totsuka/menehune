# Research & Gap Analysis: 060-auth-users

_作成：2026-12-17（`/kiro-validate-gap`。requirements は未承認の段階で行った）_

## 1. 分析の要約

- **土台はそろっている**。platform-foundation が、ログイン状態の差し込み口（`platform/viewer.ts` の `Viewer`、`getViewer`）、未ログインの帯、ヘッダーのアカウントの表示、管理者のメニューの出し分け、エラーのコード `unauthorized`／`forbidden` と文言 `error.login-required`／`error.no-permission`、ブラウザからの `/api/*` の同じ origin への転送（Cookie を同じ origin で扱うため）を用意している。ログインと設定の画面の文言も、モック集から多くが辞書に入っている
- **認証の本体はすべて無い**。DB のテーブル（`packages/db/src/schema/index.ts` は空）、Better Auth の依存、API の認証のルートと認可のミドルウェア、環境変数（秘密、Google のクライアント、管理者の一覧）、`getViewer` の中身、ログインと設定の画面（いまは準備中のページ）、プライバシーポリシーの 4 章
- **最大の論点は Better Auth の既定と、要件 2（最小限の個人の情報）のずれ**。Better Auth は利用者の行にメールを必須にし、ほかにも OAuth のトークン、セッションの IP と User-Agent、プロフィールの画像を保存する。要件 2.1／2.2 を満たすには、それぞれを止めるか空にする設定が要る（Research Needed）
- **E2E で Google に接続できない**（E2E は外部への要求を遮断する）。ログインした状態を作る、テスト専用の経路が要る
- **推奨の方向**：Better Auth は OAuth とセッションだけに使い、会員の設定、役割、退会は自前のテーブルと Hono のルートで持つ（選択肢 C）。工数は L、リスクは Medium〜High

## 2. 現状の調査

### 2.1 使える既存の資産

| 領域 | 資産 | 本 spec での使い方 |
|---|---|---|
| Web の差し込み口 | `apps/web/src/platform/viewer.ts`（`Viewer = guest \| member{displayName,isAdmin}`、`getViewer` は `withFallback` で失敗時に未ログイン） | `readViewer` の中身を差し替える。型は platform-foundation の契約（変えるなら posts-comments への影響を確かめる）。5.7（確かめられないときは未ログインで描く）は `withFallback` で既に満たす |
| ヘッダー | `components/shell/HeaderAccount.tsx`（未ログインは `/login`、会員は `header.signed-in-as` と `/settings`）、`SiteHeader.tsx`（`MainNav isAdmin`） | 5.1、5.2 はそのまま満たす。ログアウトをヘッダーに置かない（4.1）のも現状どおり |
| 未ログインの帯 | `GuestNoticeBand.tsx`／`GuestNoticeBandContent.tsx`（`/login` では出さない） | 5.3、5.4 は `getViewer` の差し替えだけで満たす |
| 言語とテーマ | `platform/preferences.ts`、`preference-actions.ts`（Server Action で Cookie `locale`／`theme`）、`LocaleSwitch.tsx`、`ThemeSwitch.tsx` | 設定の画面から呼ぶ（platform-foundation の design の Adjacent expectations）。会員のときは言語を API にも保存する拡張が要る（7.1、7.7） |
| API のエラー | `apps/api/src/http/errors.ts`（`ApiError`、`validationHook`）、`@menehune/shared` の `ERROR_HTTP_STATUS`（`unauthorized: 401`、`forbidden: 403`） | 9.5、9.6 の応答。コードは足さなくてよい |
| API の組み立て | `apps/api/src/app.ts`（`.route()` のチェーン、`AppDeps`）、`http/` の横断の処理、`env.ts`（zod、`parseEnv`） | 認証のルートと、会員・管理者のミドルウェアを足す |
| 転送 | `apps/web/next.config.ts` の rewrites（`/api/:path*` → API） | OAuth のコールバック（`/api/auth/callback/google`）と Cookie を同じ origin で受ける |
| DB | `packages/db`（Drizzle 0.45.4、postgres.js、自前の migrator、`schema/{spec}.ts` の規約） | `schema/auth-users.ts` を足し、`db:generate` で SQL を作る |
| 文言 | `packages/i18n/messages/{ja,en}.json` に `screen.login.*`、`screen.settings.*`、`location.precision.*`、`nav.logout`（予約）、`error.login-required`（予約）、`status.saved`（予約）など | 多くを流用できる。予約のキーを使い始めたら `RESERVED_KEYS` から外す（mockups/README.md の規則。製品側の検査 `packages/i18n/scripts/check-i18n.ts` の扱いも確かめる） |
| プライバシーポリシー | `apps/web/src/content/privacy.ts`（7 章、`bodyKey: null` は準備中） | `collected`、`purpose`、`retention`、`cookies` の `bodyKey` を埋める（2.4）。ほかの 3 章は null のまま（2.5） |
| 準備中のページ | `app/login`、`app/settings`、`app/my-posts`、`app/admin` が `PendingPage` | login と settings を置き換える。my-posts と admin は準備中のまま（Adjacent expectations） |
| 試験 | Vitest の 3 プロジェクト、`e2e/*.spec.ts`、`app/test-only/throw`（テスト専用のページの前例） | テスト専用のログインの経路の置き場所の前例になる |

### 2.2 守る規約

- 依存の向き：`apps/web` は `db` に依存しない。Web は会員の情報を API から受け取る（Better Auth の `auth.api.getSession` を Web で直接呼べない）。`apps/api` は `shared`、`db`、`i18n`（型）に依存してよい
- 環境変数は起動時に zod で検査し、値は出さない。`.env.example` に説明とローカル用の既定値を書き、本番の秘密は書かない
- DB の構造の変更は `drizzle-kit generate` → `pnpm db:migrate`（`push`／`migrate` は使わない）。Better Auth の CLI の `migrate` も同じ理由で使わない
- 依存の版は `^` なしで固定し、出たばかりの版は使わない
- コードのコメントは日本語。文言のキーは ja と en を一致させる
- 利用回数の制限は既存の hono-rate-limiter（信頼する転送元の判定つき）にある

### 2.3 統合の面

- **ブラウザ → Web → API**：同じ origin。OAuth の開始、コールバック、ログアウトは `/api/auth/*` を API が受ける
- **Web のサーバ → API**：`api-client-server.ts` は `x-forwarded-for` だけを渡す。`getViewer` と設定の画面の SSR で会員を知るには、受けた要求の Cookie を API に渡す拡張が要る
- **後続の spec への契約**：会員の ID、`requireMember`／`requireAdmin` のミドルウェア、Web のガード、会員ごとの既定値の読み取り（8.8）、退会時の投稿とコメントの扱い（10.4、10.5）

## 3. 要件と資産の対応（ギャップ）

凡例：**Missing**＝作る、**Constraint**＝既存の制約に合わせる、**Unknown**＝調べる（Research Needed）

| 要件 | 必要なもの | 現状 | ギャップ |
|---|---|---|---|
| 1.1–1.4 Google でのログイン、会員の作成と再利用 | OAuth のフロー、users と accounts の表、初回の作成 | なし | **Missing**：Better Auth（Google、Drizzle アダプタ）、テーブル、`/api/auth/*` のマウント |
| 1.5、5.6 元の画面に戻す | `callbackURL` に戻り先を渡す。戻り先を同じ origin の相対パスに限る（open redirect の防止） | なし | **Missing**：戻り先の検査。**Unknown**：Better Auth の `callbackURL` と `trustedOrigins` の検査の範囲 |
| 1.6、1.7 取り消しと失敗の表示 | `errorCallbackURL` で `/login?error=...` に戻し、取り消しと失敗を出し分ける | なし | **Unknown**：Google の `access_denied` と、Better Auth の失敗のコード（`email_not_found`、`state_mismatch` など）の届き方 |
| 1.8–1.10 ログインの画面 | 画面、会員のときの表示、辞書 | 文言の多く（`screen.login.*`、`screen.login.already`）は辞書にある | **Missing**：画面の部品。「すでにログイン」からの設定への導線の文言、`screen.login.mock-note` を使わない（消すかを決める） |
| 2.1、2.2 保存は識別子と表示名だけ | メール、画像、トークン、IP、UA を保存しない | — | **Constraint／Unknown**（下の 5.1 で詳しく）。Better Auth の既定と衝突する最大の論点 |
| 2.3 受け取る／受け取らない情報の一覧 | 辞書 | `screen.login.received.*`、`not-received.*` がある | **Missing**：「メールアドレス」の項目のキー（`not-received` の一覧にない） |
| 2.4、2.5 プライバシーポリシー | 4 章の本文 | `privacy.ts` の枠と見出し | **Missing**：本文の文言（ja、en）。本文は、5.1 の Better Auth の設定で実際に保存するもの（Cookie の名前と期限を含む）と一致させる |
| 2.6 識別子を見せない | 画面と API の応答に sub を出さない | — | **Missing**：API の応答の形で sub を返さない（型で保証） |
| 3.1–3.3 30 日、端末ごと | セッションの表、スライドする期限 | なし | **Missing**：Better Auth の `session.expiresIn`（30 日）と `updateAge`。**Constraint**：`updateAge` の粒度ぶん、30 日の「最後に使ってから」が前後する |
| 3.4 スクリプトから読めない | HttpOnly の Cookie | 言語とテーマの Cookie は HttpOnly なし（意図どおり） | Better Auth の既定で満たす。本番では `__Secure-` の接頭辞と Secure |
| 3.5 他サイトからの操作を拒む | CSRF 対策 | なし | **Missing**：Better Auth の Origin の検査（`trustedOrigins`）と、自前の Hono のルート（設定、退会）にも `hono/csrf` か同等の Origin の検査。Cookie は SameSite=Lax。Next の rewrites を通ったときの `Origin`／`Host` の見え方は **Unknown** |
| 3.6、9.5 終わったセッション → 未ログイン扱い | ミドルウェア | なし | **Missing**：`sessionMiddleware`（会員を文脈に入れる）と `requireMember` |
| 4.1–4.4 ログアウト | 設定の画面の下部のボタン、その端末だけ | `nav.logout` は予約のキー | **Missing**：ボタンと `/api/auth/sign-out` の呼び出し、トップへの移動。言語とテーマの Cookie には触れない（4.4） |
| 5.1–5.4、5.7 ヘッダーと帯 | `getViewer` の中身 | 部品はある | **Missing**：`readViewer` を API の `/api/me`（仮）の呼び出しにする。Cookie の転送 |
| 5.5 会員向けの画面の理由の 1 行 | Web のガード（未ログインなら理由と導線） | `screen.settings.login-required` がある | **Missing**：共通の部品（例：`MemberOnly`）。後続の spec（投稿、自分の投稿、通報）も使う。理由の文言は画面ごとのキー |
| 6.1–6.12 設定の画面と表示名 | 画面、フォーム、検査、保存 API | 文言の多くはある。位置の精度は `location.precision.*` がある。モック集では `mk-precision-picker` | **Missing**：画面、`PUT /api/me/settings`（仮）、表示名の検査（前後の空白を除いて 1〜30 文字。共有の zod のスキーマにして Web と API で同じ規則を使う）、保存の失敗の表示。位置の精度の選択の部品（post-location-weather の投稿の画面も使う見込み。置き場所を決める）。**Unknown**：30 文字の数え方（UTF-16 の長さか、書記素か） |
| 6.2 表示名の初期値 | Google の `name` の先頭 30 文字、なければ「ユーザ」／"User" | — | **Missing**：作成時の写像。言語の決め方は 7.5 と同じ（作成時の端末の言語） |
| 7.1、7.7 言語の会員への保存 | ヘッダーと設定の画面の言語の切り替えで、Cookie と API の両方に保存 | `LocaleSwitch` は Cookie だけ | **Missing**：会員のとき API にも保存し、失敗したら 7.7 の文言を出す（Cookie の保存の失敗 `toggle.lang.not-saved` とは別の文言） |
| 7.4 ログイン時に会員の言語へ | 端末の `locale` Cookie を会員の言語に合わせる | — | **Missing／Unknown**：どこで合わせるか（コールバックの後の API の after フック、または戻り先の Web の描画で比べて直す） |
| 7.5 初回は端末の言語 | 作成時に要求の `locale` Cookie を読む | — | **Unknown**：Better Auth の `databaseHooks.user.create` で要求のヘッダー（Cookie）を読めるか。読めなければ、設定の行を最初の `/api/me` で遅れて作る |
| 8.1–8.7 既定値 | 列と初期値、画面 | 文言はある | **Missing**：設定の表と画面 |
| 8.8 後続の spec が読める | 会員ごとの既定値を読む関数 | — | **Missing**：API の中の読み取りの関数（posts-comments、post-location-weather が使う）。置き場所（`apps/api` の中か、`packages/db` のクエリか）を決める |
| 9.1–9.4 役割と管理者の一覧 | 環境変数の管理者の一覧、ログインのたびの付与と取り消し | なし | **Missing**：環境変数（例：`ADMIN_GOOGLE_SUBS`）。**Constraint**：メールを受け取らないので、一覧は Google の sub で書くことになる。運営者が自分の sub を知る手順が要る（下の 5.4） |
| 9.5–9.7 操作の制限 | `requireMember`、`requireAdmin`、本人の設定だけを変える | エラーのコードと文言はある | **Missing**：ミドルウェア。9.7 は「自分の設定」のルートだけを作り、ID を受け取らない形にすれば構造で満たせる |
| 9.8 閲覧は未ログインでも同じ | — | 既存の画面は認証を見ない | 新たな作業はほぼない。回帰の E2E で確かめる |
| 10.1–10.3、10.6–10.10 退会 | 確認の表示、削除、全セッションの終了、トランザクション | なし | **Missing**：`DELETE /api/me`（仮）。会員、アカウント、セッション、設定を 1 つのトランザクションで消す（10.9）。**Unknown**：Better Auth の `deleteUser` を使うか、自前で消すか |
| 10.4、10.5 投稿とコメントの扱い | 後続の表への方針 | 投稿の表はまだない | **Constraint**：本 spec では表がないので、方針と接点（外部キーの `ON DELETE` の方針、または退会時に呼ぶ処理の登録口）を決めて契約にする。実装と確認は posts-comments |
| E2E | ログインした状態の再現 | 外部への要求は遮断 | **Missing／Unknown**：テスト専用のログインの経路（下の 5.5） |

## 4. 実装の選択肢

### 選択肢 A：Better Auth の機能をなるべくそのまま使う

- 会員の設定は Better Auth の `user.additionalFields`（表示名、言語、既定の公開範囲、位置の精度、お知らせ）に置く。役割は admin プラグイン（`role` の列）。退会は `user.deleteUser`。Web は Better Auth のクライアント（`better-auth/react`）を使う
- 変える既存のファイル：`app.ts`（`/auth/*` のマウント）、`env.ts`、`schema/index.ts`、`viewer.ts`、`login`／`settings` のページ
- ✅ 書くコードが最も少ない。Better Auth の更新で機能が増える
- ❌ admin プラグインは、BAN、なりすまし、画面からの役割の変更などの窓口を足す。9.4（画面から変えられない）に反するので、窓口を止める作業が増える
- ❌ `deleteUser` は、投稿とコメントの扱い（10.4、10.5）と同じトランザクションにしにくい（10.9）
- ❌ 設定が Better Auth の利用者の表に混ざり、Better Auth の版を上げたときの表の変更と、本 spec の列の変更が絡む
- ❌ `apps/web` が `better-auth` に依存する（Web の依存の向きの規則に足すことになる）

### 選択肢 B：arctic と自前のセッションの表

- arctic で Google の OAuth（PKCE、state）を行い、セッション、Cookie、CSRF、期限の延長を自前で書く（Lucia の後継の手引きの形）
- ✅ 保存するものを完全に制御できる（メール、トークン、IP、UA をそもそも扱わない）。要件 2 との衝突がない
- ✅ テーブルとトランザクションを自由に設計でき、退会（10.9）もそのまま書ける
- ✅ テスト専用のログイン（セッションの行を作るだけ）が作りやすい
- ❌ セッションの安全（トークンの生成とハッシュ、期限の延長、Cookie の属性、CSRF、state と PKCE の検査）を自分で書いて検査する責任を負う
- ❌ steering（tech.md の Key Libraries）と brief は Better Auth を採用と書いている。採るなら steering の変更が要る

### 選択肢 C：Better Auth は認証とセッションだけ、ほかは自前（ハイブリッド）

- Better Auth（Drizzle アダプタ、Google）は API の中で `/api/auth/*` だけを受け持つ。テーブルは Better Auth の 4 つ（user、session、account、verification）を最小の列で書く
- 会員の設定は自前の表（例：`member_settings`、user の ID に 1 対 1、`ON DELETE CASCADE`）。役割は、ログインのたびに管理者の一覧と比べて自前の列に書くか、要求のたびに一覧と比べる
- 自前の Hono のルート：`GET /api/me`（Viewer と設定）、`PUT /api/me/settings`、`PUT /api/me/locale`、`DELETE /api/me`（退会）。横断の `sessionMiddleware`、`requireMember`、`requireAdmin` を `apps/api/src/http/` に置き、後続の spec が使う
- Web は Better Auth のクライアントを使わず、ログインの開始（`POST /api/auth/sign-in/social`）とログアウトを型付きのクライアントか fetch で呼ぶ。`getViewer` は `/api/me` を Cookie を付けて呼ぶ
- ✅ steering の技術の選定に沿う。OAuth とセッションの安全は Better Auth に任せられる
- ✅ 設定、役割、退会は本 spec の契約として明確で、後続の spec が Better Auth を知らずに使える
- ✅ Web は `better-auth` に依存しない（依存の向きの規則を変えない）
- ❌ Better Auth の既定の保存（メール、トークン、IP、UA、画像）を止める設定とフックは、A と同じく要る
- ❌ Better Auth の表と自前の表の境界（どちらに何を置くか）を design で決める必要がある

## 5. Research Needed（design で調べる）

### 5.1 Better Auth で保存を最小にできるか（要件 2.1、2.2）

- **メール**：Better Auth は利用者の行にメールを必須にし、プロバイダがメールを返さないと `email_not_found` で失敗する。公式の手引きは、`mapProfileToUser` で仮のメール（プロバイダの ID から作る）を入れる回避を示している。Google で `disableDefaultScope` と `scope: ['openid', 'profile']` にしたとき、この回避が版の中で動くかを確かめる。仮のメールの形（例：`{sub}@users.invalid`）と、それが「メールを保存しない」に当たるかをプライバシーポリシーの書き方とあわせて決める
- **トークン**：account の行に access token、refresh token、ID token（名前などを含む）が入る。保存しない設定か、`databaseHooks.account.create.before` で空にできるか
- **IP と User-Agent**：session の行の `ipAddress`、`userAgent`。IP の記録を止める設定（`advanced.ipAddress` の系統）と、UA を空にする方法
- **画像**：`image` に null を入れる（`mapProfileToUser`）
- **名前の上書き**：ログインのたびに Google の名前で表示名を上書きしないこと（会員が編集した表示名を保つ）。account の連携の更新の振る舞いを確かめる
- 保存しないことは、結合テストで行の中身を確かめて守る

### 5.2 Better Auth の版と互換性

- 調べた時点（2026-12）で、安定版は 1.7 系（1.7.4 など）、1.8 はベータ。Drizzle アダプタは `@better-auth/drizzle-adapter` に分かれ、既定は Drizzle Relations v1、v2 は別の入口。本リポジトリの drizzle-orm 0.45.4 との組み合わせと、Hono 4.13、Node 24 での動作を確かめ、出たばかりでない版に固定する
- Better Auth 自身の利用回数の制限は、送り手の IP を `X-Forwarded-For` から読む。既存の hono-rate-limiter（信頼する転送元の判定つき）と二重になるので、止めるか合わせる
- `cookieCache` を使うと、退会やログアウトのあとも期限まで古いセッションが通る。使わない前提で負荷を見積もる

### 5.3 Next.js の rewrites を通した OAuth

- `BETTER_AUTH_URL`（公開の Web の origin）とリダイレクト URI（`{origin}/api/auth/callback/google`）。開発は `http://localhost:3000`、E2E は `http://web:3000` と origin が違う
- rewrites の応答で、複数の `Set-Cookie` と `302` の `Location` がそのまま届くか。Origin の検査（`trustedOrigins`）で、転送後の `Host` と `Origin` がどう見えるか
- Web のサーバからの `/api/me` の呼び出しに Cookie を渡す（`api-client-server.ts` の拡張）。Server Action（設定の保存）から API を呼ぶときの CSRF の扱い（Next の Server Action の Origin の検査と、API の Origin の検査の両方）

### 5.4 管理者の一覧の運用（9.2）

- メールを受け取らないので、一覧は Google の sub で書く。運営者が自分の sub を知る手順の候補：
  - (a) ログインした会員に、設定の画面などで自分の sub を見せる → 2.6 に反する
  - (b) 初回の作成時に、API のログに sub を出す（運営者だけが読める）
  - (c) 運営者が Google の OAuth の Playground などで自分の sub を調べる手順を手順書に書く
- 役割の決め方：ログインのたびに列へ書く（要件 9.2、9.3 の文に近い）か、要求のたびに環境変数と比べる（一覧から外すとすぐ効く）か

### 5.5 E2E でのログイン

- E2E は外部への要求を遮断するので、Google に接続しない経路が要る。候補：
  - (a) 環境変数で有効にしたときだけ動く、テスト専用のログインの窓口（API。`app/test-only/` の前例に合わせる）。本番で無効なことを起動時の検査とテストで守る
  - (b) Compose に OIDC の模擬のサーバを足し、Google のプロバイダの接続先を差し替える（Better Auth の Google のプロバイダで差し替えられるかは不明）
  - (c) Better Auth のテスト用の仕組み（あれば）を使う
- Google との実際の接続は、手動の確認の手順として残す

### 5.6 その他

- 表示名の 30 文字の数え方（UTF-16 の長さ、コードポイント、書記素）。入力の `maxLength` と API の検査を一致させる
- 7.4 と 7.5 の言語の受け渡しを、Better Auth のフック（要求の Cookie を読めるか）で行えるか
- 10.4、10.5 の接点：posts-comments の表が、投稿者の ID を `ON DELETE SET NULL` にして「削除された」と表示するのか、本 spec が退会時に呼ぶ処理の登録口を用意するのか。10.9（失敗したら何も消さない）を満たすには同じトランザクションに入れる必要がある
- 位置の精度の選択の部品の置き場所（本 spec の `features/auth-users/` か、post-location-weather と共有する場所か）
- 開発の環境で Google の OAuth のクライアントを作る手順（手順書 `docs/development.md` に足す）

## 6. 工数とリスク

- **工数：L（1〜2 週間）**。OAuth とセッションの統合、表と構造の変更、API のルートとミドルウェア、2 つの画面、ヘッダーと言語の切り替えの拡張、プライバシーポリシー、退会、E2E の経路と、作るものが多い
- **リスク：Medium〜High**。Better Auth の既定の保存と要件 2 の衝突（5.1）、rewrites を通した OAuth と CSRF（5.3）、E2E のログイン（5.5）が未確定。どれかが Better Auth で解けない場合は、選択肢 B（arctic）への切り替えが要る

## 7. design への推奨

- **選択肢 C を第一の候補にする**。設計の最初に 5.1 の確認（Better Auth で、メール、トークン、IP、UA、画像を保存しない構成が版の中で動くか）を小さく試し、だめなら選択肢 B に切り替える判断を design の中で記録する
- 決めること：
  - Better Auth の表と自前の表の境界、列、`ON DELETE` の方針
  - `/api/me` 系のルートの形と、後続の spec に渡すミドルウェアと読み取りの関数（8.8、9.5、9.6）
  - 管理者の一覧の書き方（sub）と、運営者が sub を知る手順、役割を決める時点
  - テスト専用のログインの経路と、それを本番で無効にする守り
  - 退会と投稿・コメントの接点（posts-comments への契約）
  - プライバシーポリシーの 4 章の本文（保存する Cookie の名前と期限を含む）
  - 予約の辞書のキー（`nav.logout`、`error.login-required`、`status.saved`）の使い始めと、モック用の注記のキー（`screen.login.mock-note`、`screen.settings.mock-note`）の扱い

## 参照

- [Better Auth: OAuth（メールを返さないプロバイダの扱い）](https://better-auth.com/docs/1.6/concepts/oauth)
- [Better Auth: email_not_found](https://better-auth.com/docs/reference/errors/email_not_found)
- [Better Auth: Drizzle アダプタ（v1.8 ベータの文書）](https://better-auth.com/docs/beta/adapters/drizzle)
- [Better Auth: changelog](https://better-auth.com/changelog)
- [better-auth 1.7.4 のリリース](https://newreleases.io/project/npm/better-auth/release/1.7.4)

---

# 設計の調査（`/kiro-spec-design`、2026-12-17）

## Summary
- **Feature**: `060-auth-users`
- **Discovery Scope**: New Feature（外部の認証との統合を含む。full discovery）
- **Key Findings**:
  - Better Auth 1.7.29 の配布物のソースで、要件 2（最小限の個人の情報）を満たす構成を確かめた。スコープは `disableDefaultScope` と `scope: ['openid', 'profile']` で絞れる。メールは必須だが、`mapProfileToUser` で無作為の仮の値を入れられる。トークン、IP、User-Agent は、作成の前のフックで null にできる
  - SSR（Web のサーバ → API）では Set-Cookie をブラウザに返せない。セッションの期限の延長は、ブラウザからの 1 つの窓口に集め、SSR の読み取りでは延長しない
  - Better Auth の窓口は、使うものだけを Hono で通す（許可の一覧）。`/update-user` などを通すと、表示名の規則や退会の手順を迂回されるため

## Research Log

### 版と互換性
- **Sources**: npm のレジストリ（`better-auth`、`@better-auth/drizzle-adapter`、`@better-auth/telemetry`）
- **Findings**:
  - `latest` は 1.7.30（2026-12-07 公開）、1.8 はベータ。1.7.29 は 2026-11-28 公開
  - 1.7.29 の peer は `drizzle-orm: ^0.45.2 || >=1.0.0-rc.1 <2.0.0`（本リポジトリは 0.45.4）、依存は `zod: ^4.5.4`（本リポジトリは 4.6.7）。`@better-auth/drizzle-adapter` は better-auth の依存として入る
  - テレメトリは既定で無効（`telemetry.enabled` が未指定なら false、環境変数 `BETTER_AUTH_TELEMETRY` で有効になる）
- **Implications**: 公開から 2 週間以上たった 1.7.29 に固定する（steering の「出たばかりの版は使わない」）。テレメトリは設定でも明示的に無効にする

### Google のプロバイダ（`@better-auth/core` の `social-providers/google.mjs`、1.7.29）
- **Findings**:
  - 既定のスコープは `email`、`profile`、`openid`。`disableDefaultScope: true` で外し、`scope` で足す
  - `getUserInfo` は ID トークンを解いて `{ name, email, image: picture, emailVerified }` を作り、`mapProfileToUser` の戻り値で上書きする
  - 利用者の照合は、先に (providerId, accountId=sub) のアカウントで行い、見つからないときだけメールで探す（`oauth2/link-account.mjs` の `handleOAuthUserInfo`）。したがって、仮のメールを無作為の値にしても、2 回目のログインで同じ会員になる
  - `overrideUserInfoOnSignIn` は既定で false。ログインのたびに名前を上書きしない
- **Implications**: `mapProfileToUser` で `email: {無作為の UUID}@member.invalid`、`image: null`、`emailVerified: false` を返す。仮のメールは sub から作らない（sub を 2 か所に持たない）

### コールバックと失敗の戻り（`api/routes/callback.mjs`）
- **Findings**:
  - Google が `error`（利用者の取り消しは `access_denied`）を付けて戻すと、そのまま `errorCallbackURL?error=...&error_description=...` に移す
  - メールがないと `email_not_found`、state がないと `state_not_found`（`onAPIError.errorURL` または `{baseURL}/error` へ）
  - `signInSocial` の本文は `provider`、`callbackURL`、`errorCallbackURL`、`newUserCallbackURL`、`disableRedirect` などを受ける。これらの URL は origin の検査（`trustedOrigins`、相対パスは単一の `/` で始まるもの）を通る
- **Implications**: `errorCallbackURL` と `onAPIError.errorURL` を Web の `/login` にし、`error=access_denied` を取り消し（1.6）、それ以外を失敗（1.7）として出し分ける

### 保存するもの（`db/internal-adapter.mjs`、`db/with-hooks.mjs`、`oauth2/link-account.mjs`）
- **Findings**:
  - `createOAuthUser` は利用者とアカウントの作成を `runWithTransaction` で包む。ただし Drizzle アダプタは `transaction` の既定が false なので、`transaction: true` にしないと 1 つのトランザクションにならない
  - `create.before` のフックは `(data, context)` を受け、`{ data }` を返すとその値で上書きする（`{...actual, ...result.data}`）。`false` で作成を止める。`context` は要求の文脈（`headers` を含む）
  - アカウントの作成では、アクセストークン、リフレッシュトークン、ID トークンを保存する。2 回目からのログインでは `account.updateAccountOnSignIn` が false でなければ更新する
  - セッションの作成で `ipAddress`（`advanced.ipAddress.disableIpTracking` で null）と `userAgent`（止める設定はない）を保存する
- **Implications**: `account.create.before` でトークンと有効期限と scope を null に、`session.create.before` で `ipAddress` と `userAgent` を null にする。`updateAccountOnSignIn: false`。結合テストで行の中身を確かめる

### セッションと Cookie（`cookies/index.mjs`、`api/routes/session.mjs`）
- **Findings**:
  - Cookie の名前は `better-auth.session_token`（HTTPS の baseURL では `__Secure-` が付く）。既定で HttpOnly、SameSite=Lax、Path=/
  - `setSessionCookie` は Max-Age を `session.expiresIn` に固定する（設定の属性より後に上書きする）
  - `getSession` は `updateAge` を過ぎていれば DB の期限を延ばし、Cookie を付け直す。`query.disableRefresh` で延長を止められる。`auth.api.getSession({ headers, returnHeaders: true })` で Set-Cookie を受け取れる
  - `cookieCache` は既定で無効
- **Implications**: SSR の読み取りで DB の期限だけを延ばすと、Cookie の Max-Age が追いつかずに先に切れる。延長はブラウザからの窓口（`GET /api/me/session`）だけで行い、SSR の読み取りは `disableRefresh` にする

### 窓口と CSRF（`api/index.mjs`、`api/middlewares/origin-check.mjs`、Hono の `csrf`）
- **Findings**:
  - Better Auth は 30 ほどの窓口を持つ（`/update-user`、`/delete-user`、`/list-sessions`、`/get-session`、`/sign-in/email` など）。`disabledPaths` で個別に止められる
  - `/get-session` の応答はセッションのトークンを含む（HttpOnly の意味がなくなる）
  - Better Auth は、変更の要求の `Origin` を `trustedOrigins`（既定で baseURL）と比べる
  - Hono の `csrf()` は、フォームの Content-Type（urlencoded、multipart、text/plain）の要求だけを調べ、JSON の要求は調べない
- **Implications**: Better Auth の窓口は許可の一覧（`sign-in/social`、`callback/google`、`sign-out`）だけを Hono で通す。自前の変更の窓口には、Content-Type によらず Origin を調べるミドルウェアを置く

### Next.js 16 の rewrites と SSR
- **Findings**: rewrites は要求のヘッダー（Cookie、Origin）を API へ渡し、応答のヘッダー（Set-Cookie、Location）をそのまま返す。Server の部品は Cookie を書けない（Route Handler と Server Action は書ける）
- **Implications**: ログインの完了は Web の Route Handler（`/login/complete`）で受け、端末の言語の Cookie を会員の言語に合わせてから、戻り先に移す（7.4）

## Architecture Pattern Evaluation

| Option | Description | Strengths | Risks / Limitations | Notes |
|---|---|---|---|---|
| A：Better Auth を広く使う | 設定は `additionalFields`、役割は admin プラグイン、退会は `deleteUser`、Web は Better Auth のクライアント | 書くコードが少ない | admin プラグインが画面からの役割の変更を開く（9.4 に反する）。`deleteUser` は fresh session などの条件があり、投稿の扱いと同じトランザクションにしにくい | 採らない |
| B：arctic と自前のセッション | OAuth とセッションをすべて自前で書く | 保存を完全に制御できる | セッションの安全を自前で検査する責任。steering の選定（Better Auth）を変える | 5.1 の確認が通ったので採らない |
| C：Better Auth は認証とセッションだけ | Better Auth は OAuth、セッション、Cookie を受け持ち、窓口を絞る。設定、役割、退会は自前のルート | steering に沿う。後続の spec は Better Auth を知らずに使える | Better Auth の既定の保存を止めるフックが要る | **採る** |

## Design Decisions

### Decision: 会員の設定は Better Auth の利用者の表の列に置く
- **Context**: 設定の行は、会員の作成と同時に、その端末の言語を初期値にして作りたい（6.2、7.5）。10.9 のため、作成も削除も 1 つのトランザクションにしたい
- **Alternatives Considered**:
  1. 別の表（`member_settings`）を作り、`user.create.after` で作る。after のフックはトランザクションの後に走るので、失敗すると設定のない会員が残る
  2. 別の表を、最初の `/api/me` で遅れて作る。読み取りの窓口が書き込みを持つ
  3. `users` の列にし、Better Auth の `user.additionalFields`（`input: false`）に宣言する
- **Selected Approach**: 3。`user.create.before` のフックで、要求の Cookie と Accept-Language から言語を決めて `locale` に入れ、表示名を整える
- **Rationale**: 作成と削除が 1 行で完結し、トランザクションの問題がない。表の定義は本 spec の Drizzle のスキーマにあり、Better Auth の版を上げても列は本 spec が持つ
- **Trade-offs**: Better Auth の表に本 spec の列が混ざる。Better Auth の `/update-user` を通すと列を変えられる恐れがあるので、窓口を許可の一覧に絞る（`input: false` もあわせて付ける）
- **Follow-up**: Drizzle アダプタの初期化時のスキーマの検査が、追加の列を受け入れることを結合テストで確かめる

### Decision: 表示名は Better Auth の `name` 列に持つ
- **Context**: Better Auth の `name` は必須で、既定では Google の名前（本名のことが多い）が入る。要件 2.1 は表示名だけを保存すると言う
- **Selected Approach**: `name` を表示名そのものにする。作成の前のフックで、Google の名前を 30 文字に切るか、既定の名前にする。`overrideUserInfoOnSignIn` は false のままにし、2 回目からのログインで上書きしない
- **Rationale**: 名前を 2 か所に持たない。Google の名前を加工せずに残す列がなくなる

### Decision: 役割は要求のたびに管理者の一覧と比べて決める
- **Context**: 9.2、9.3。管理者の一覧は環境変数で、メールを受け取らないので Google の sub で書く
- **Alternatives Considered**: ログインのときに列へ書く（一覧から外しても、次のログインまで管理者のまま）
- **Selected Approach**: 会員を読むたびに、アカウントの sub が `ADMIN_GOOGLE_SUBS` にあるかで `isAdmin` を決める。列は持たない
- **Rationale**: ログインのときにも必ず判定されるので 9.2、9.3 を満たす。一覧から外すとすぐ効き、ずれる状態がない

### Decision: セッションの期限は 30 日、延長はブラウザからの窓口だけ
- **Context**: 3.1、3.2。SSR では Set-Cookie をブラウザに返せない
- **Selected Approach**: `expiresIn` 30 日と 1 時間、`updateAge` 1 時間（設計のレビューで、30 日より前に終わらないよう 1 時間を足した）。SSR の読み取りは延長しない。会員がページを開くと、クライアントの部品が `GET /api/me/session` を呼び、そこで DB の期限と Cookie の Max-Age をそろえて延ばす
- **Trade-offs**: 最後に使ってから終わるまでは、30 日を超え 30 日と 1 時間以内になる（30 日より前には終わらない）。DB の更新は、セッションごとに 1 時間に 1 回まで

### Decision: E2E のログインは Better Auth のプラグインのテスト専用の窓口
- **Context**: E2E は外部への要求を遮断するので、Google に接続できない
- **Selected Approach**: 環境変数 `AUTH_TEST_LOGIN=enabled` のときだけ登録する、自前の Better Auth のプラグイン。本番の作成と同じ `createOAuthUser` と `setSessionCookie` を通すので、作成の前のフック（表示名、言語、トークンを捨てる）も同じに動く。`NODE_ENV=production` で有効にすると、起動を止める
- **Rationale**: 本番の経路とのずれが、Google との通信の部分（ID トークンの検証）だけになる。そこは `mapProfileToUser` の単体テストと、手動の確認で補う

### Decision: 管理者の sub は手順書の手順で調べる
- **Selected Approach**: 運営者はログインしたあと、DB で自分の行の `accounts.account_id` を調べ、`ADMIN_GOOGLE_SUBS` に書く（手順書に書く）。画面にも、ログにも sub を出さない（2.6）

### Decision: API が i18n を実行時に読むことを許す
- **Context**: 7.5（作成時の端末の言語）は Web と同じ `negotiateLocale` で決めたい。6.2 の既定の名前（「ユーザ」／"User"）は、辞書を正本にしたい
- **Selected Approach**: `apps/api` から `@menehune/i18n` の実行時の import（`negotiateLocale`、`isLocale`、`loadMessages`）を許し、ESLint の規則と steering の依存の向きを直す
- **Trade-offs**: API の依存が少し増える。辞書を写す方法（API に「ユーザ」を直書きする）は、正本を 2 つにするので採らない

## Synthesis
- **Generalization**: 会員向けの操作の制限は、API の `requireMember`／`requireAdmin` と、Web の `MemberOnly`（理由の 1 行）の 2 つに集める。後続の spec（投稿、自分の投稿、通報、管理）は、これを使うだけにする。退会のときの後続の spec の処理は、`WithdrawalStep` の一覧で同じトランザクションに入れる
- **Build vs. Adopt**: OAuth、state と PKCE、Cookie の署名、セッションの表は Better Auth を使う。Origin の検査は、Hono の `csrf()` が JSON を調べないので、小さなミドルウェアを自前で書く。言語の決定は既存の `negotiateLocale` を使う
- **Simplification**: 役割の列、設定の別の表、Better Auth のクライアント、admin プラグイン、`deleteUser` を使わない。位置の精度の選択の部品は本 spec の設定の画面にだけ置き、共有は post-location-weather の design で決める

## Risks & Mitigations
- Better Auth の版を上げたときに、フックやコールバックの振る舞いが変わる → 保存しない列と、仮のメールの形を結合テストで固定する。版を上げるときは手動のログインの確認をする
- rewrites を通したときの Origin と Set-Cookie → E2E（テスト専用のログインとログアウト）が同じ経路を通る
- テスト専用の窓口が本番で開く → 起動時の検査（`NODE_ENV=production` なら有効にできない）と、そのテスト
- 30 日の期限の粒度 → 本文書と design の決定に記録した

## Consulted Skills
- 選んだ skill はない。設計の規則（`.claude/skills/kiro-spec-design/rules/`）、steering、モック集（`mockups/screens/settings.html`）、platform-foundation の design を参照した

## References（設計の調査）
- [Better Auth: Google](https://www.better-auth.com/docs/authentication/google)
- [Better Auth: OAuth](https://www.better-auth.com/docs/concepts/oauth)
- [Better Auth: Session Management](https://www.better-auth.com/docs/concepts/session-management)
- [Better Auth: Options](https://www.better-auth.com/docs/reference/options)
- [Better Auth: Database](https://www.better-auth.com/docs/concepts/database)
- [Better Auth: Security](https://www.better-auth.com/docs/reference/security)
- [Better Auth: Hono](https://www.better-auth.com/docs/integrations/hono)
- [Better Auth: Users & Accounts](https://www.better-auth.com/docs/concepts/users-accounts)
- npm の `better-auth@1.7.29`、`@better-auth/core@1.7.29`、`@better-auth/drizzle-adapter@1.7.29`、`@better-auth/telemetry@1.7.29` の配布物（dist の .mjs）

## 設計のレビュー（`/kiro-validate-design`、2026-12-17）
- 判断：GO（条件付き）。次の 3 点を design.md に反映した
  1. メール、画像、`emailVerified` の上書きを `user.create.before`（`prepareNewUser`）に移し、どの経路でも同じにした。結合テストが本番と同じフックを検査できる（2.1、2.2）
  2. Web の `getMember` は、セッションの Cookie がなければ API を呼ばず、呼び出しを 2 秒で打ち切る。Cookie の名前は `cookiePrefix: 'menehune'` で固定し、`@menehune/shared` の `SESSION_COOKIE_NAMES` に置いた（5.7、9.8）
  3. 退会のときの投稿とコメントの扱い（10.4、10.5）を、posts-comments の brief に引き継いだ
- 3.2 の期限の粒度は、`expiresIn` を 30 日と 1 時間にして、30 日より前に終わらないようにした（利用者の選択）
