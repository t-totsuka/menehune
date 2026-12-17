# Design Document: auth-users

## Overview
**Purpose**: 利用者が Google のアカウントでログインし、本人として識別されるようにする。投稿、コメント、通報、いいね（後続の spec）は、この識別を前提にする。保存する個人の情報は、Google アカウントの識別子（sub）と、会員が編集できる表示名だけにする。

**Users**: 未ログインの利用者は「ログイン」の画面からログインする。会員は「設定」の画面で、表示名、言語、投稿の既定値、返信のお知らせを変え、ログアウトと退会をする。運営者は環境変数で管理者を決める。後続の spec（posts-comments、post-location-weather、moderation-reports、reactions-likes）の開発者は、本 spec の会員の識別、操作の制限、既定値、退会の接点を使う。

**Impact**: platform-foundation の準備中のページ `/login` と `/settings` を本物の画面にし、差し込み口 `getViewer` の中身を書き換える。DB に会員、セッション、アカウント、検証の 4 つの表を足し、API に `/api/auth/*`（Better Auth）と `/api/me*` を足す。プライバシーポリシーの 4 章を埋める。

### Goals
- Google の OAuth2 で、`openid profile` のスコープだけを求めてログインとログアウトができる（要件 1、2、4）
- セッションを HttpOnly の Cookie で 30 日保ち、他のサイトからの変更の要求を拒む（要件 3）
- 設定の画面で、表示名と既定値を保存し、言語を端末をまたいで使える（要件 6〜8）
- 会員向けと管理者向けの操作の制限を、API と Web の両方で後続の spec が使える形で提供する（要件 5、9）
- 退会で会員の情報を消し、後続の spec の投稿とコメントを同じトランザクションで扱える接点を用意する（要件 10）

### Non-Goals
- 投稿とコメントの表と画面、公開範囲の適用、お知らせの本体（posts-comments）
- 位置の精度の丸め、投稿の地点（post-location-weather）
- 管理の画面の中身、通報、異議申し立て（moderation-reports）
- Google 以外のログイン、メールとパスワード、画面からの管理者の付与
- テーマのアカウントへの保存、日の出と日の入りの地点や週の始まりの曜日の設定
- Google との実際の通信を自動のテストで確かめること（手動の確認の手順にする）

## Boundary Commitments

### This Spec Owns
- 認証とセッション：Better Auth 1.7.29 の構成（Google のプロバイダ、Drizzle のアダプタ、フック）と、API が通す Better Auth の窓口の許可の一覧
- 表：`users`、`sessions`、`accounts`、`verifications`（`packages/db/src/schema/auth-users.ts`）と、その構造の変更。会員ごとの設定の列（`locale`、`default_guest_visible`、`default_location_precision`、`reply_notices`）は `users` に置く
- 会員の窓口：`GET /api/me`、`GET /api/me/session`、`PUT /api/me/settings`、`PUT /api/me/locale`、`DELETE /api/me`
- API の横断の部品：`memberMiddleware`、`requireMember`、`requireAdmin`、`sameOriginGuard`（`apps/api/src/http/member.ts`）と、型 `Member`、`MemberEnv`、`WithdrawalStep`
- 役割の決め方（環境変数 `ADMIN_GOOGLE_SUBS` の sub の一覧）と、運営者が sub を調べる手順（手順書）
- 共有の契約：`@menehune/shared` の `LOCATION_PRECISIONS`、`LocationPrecision`、`DISPLAY_NAME_MAX_LENGTH`、`checkDisplayName`
- Web：差し込み口 `readViewer` の中身、`getMember`、「ログイン」の画面、ログインの完了の Route Handler（`/login/complete`）、「設定」の画面、会員向けの画面の理由の 1 行の部品 `LoginRequiredNotice`、退会の知らせ `AccountNotice`、セッションの延長の部品 `SessionKeeper`、戻り先の検査 `safeReturnPath`
- 言語の切り替えの会員への保存（`LocaleSwitch` の拡張）と、言語とテーマの選択の共通のフック
- プライバシーポリシーの `collected`、`purpose`、`retention`、`cookies` の章の本文
- 文言のキー：`auth.*`、`account.*`、`privacy.*.body`、本 spec が足す `screen.login.*`、`screen.settings.*`、`toggle.lang.not-synced`、`member.default-name`
- E2E のためのテスト専用のログイン（`AUTH_TEST_LOGIN=enabled` のときだけ）

### Out of Boundary
- 投稿とコメントの表、退会した会員の投稿とコメントの実際の削除と「削除されたコメント」の表示（posts-comments が `WithdrawalStep` として実装する。本 spec は接点と、それを同じトランザクションで呼ぶことだけを持つ）
- 既定の公開範囲と既定の位置の精度を、新しい投稿の初期値として使うこと（posts-comments、post-location-weather）
- 返信のお知らせの本体と、ヘッダーの未読の件数（posts-comments。差し込み口 `notices.ts` は変えない）
- 位置の精度の値の意味（丸め方）。本 spec は 5 つの値の並びと既定値だけを持つ
- 管理の画面、自分の投稿の画面（準備中のまま）
- 共通レイアウト、ヘッダーとメニューの構成、言語とテーマの Cookie の仕組み、エラーの形、利用回数の制限、プライバシーポリシーのページの枠（platform-foundation のものを使い、作り直さない）
- プライバシーポリシーの `location`、`sharing`、`contact` の章（準備中のまま）

### Allowed Dependencies
- `apps/api` → `better-auth@1.7.29`（新しい依存。`@better-auth/drizzle-adapter` は better-auth の依存として入る）、`@menehune/db`、`@menehune/shared`、`@menehune/i18n`（**実行時の import を許す**：`negotiateLocale`、`isLocale`、`loadMessages`。ESLint の規則を変える）
- `apps/web` → `@menehune/shared`、`@menehune/i18n`、API の `AppType`（`import type`）だけ。`better-auth` と `@menehune/db` には依存しない。Better Auth の窓口は fetch で呼ぶ
- `packages/db` → 変更なし（`drizzle-orm` だけ）。本 spec は `DbTransaction` の型を書き出す
- `packages/shared` → どこにも依存しない（本 spec が足すのは純粋な定数と関数）
- 依存の向き（API）：`@menehune/shared` → `auth/`（Better Auth の構成、会員の読み書き）→ `http/member.ts`（ミドルウェア）→ `routes/auth-users.ts` → `app.ts`。逆向きは禁止
- 依存の向き（Web）：`platform/`（`member.ts`、`viewer.ts`、`return-to.ts`、選択のフック）→ `features/auth-users/` → `app/`。`components/shell/` は `platform/` だけを読み、`features/auth-users/` を読まない（layout が両方を置く）

### Revalidation Triggers
- `Member` の形（`id`、`displayName`、`isAdmin`、`locale`、`settings`）、`MemberEnv`、`requireMember`／`requireAdmin` の振る舞いの変更 → posts-comments、moderation-reports、reactions-likes、post-location-weather
- `WithdrawalStep` の形、退会のトランザクションの範囲の変更 → posts-comments（10.4、10.5 の実装と確認は、`.kiro/specs/070-posts-comments/brief.md` の「auth-users からの引き継ぎ」に書いた）
- セッションの Cookie の名前（`SESSION_COOKIE_NAMES`、`cookiePrefix`）の変更 → Web の `getMember`
- `LOCATION_PRECISIONS` の値と順、既定の公開範囲の値の変更 → posts-comments、post-location-weather
- `users.id` の型（uuid）と削除の方針（`ON DELETE`）の変更 → 会員を参照する表を持つすべての spec
- `Viewer` の型、`LoginRequiredNotice` の props の変更 → 会員向けの画面を持つ spec と platform-foundation の共通レイアウト
- API の環境変数（`WEB_ORIGIN`、`TRUSTED_WEB_ORIGINS`、`BETTER_AUTH_SECRET`、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`ADMIN_GOOGLE_SUBS`、`AUTH_TEST_LOGIN`）の追加と変更 → 手順書、`.env.example`、E2E
- Better Auth の版の変更 → 保存しない列の結合テストと、手動のログインの確認のやり直し

## Architecture

### Existing Architecture Analysis
- Web と API は同じ origin に見える（Next.js の rewrites が `/api/*` を API に転送する）。platform-foundation は、Cookie を同じ origin で扱うためにこの経路を選んだ
- Web は DB に依存せず、API の `AppType` を `import type` して型付きのクライアントで呼ぶ。サーバの描画からは `API_INTERNAL_URL` へ直接送る（`getServerApiClient`）
- 差し込み口 `getViewer` は、失敗したら未ログインを返す（`withFallback`）。ヘッダー、未ログインの帯、管理者のメニューは `Viewer` だけを読む
- 言語とテーマは Cookie（`locale`、`theme`）に保存し、Server Action（`setLocale`、`setTheme`）で書く
- エラーのコード `unauthorized`（401）と `forbidden`（403）、文言 `error.login-required`、`error.no-permission` は用意済み
- DB の表はまだない。構造の変更は `drizzle-kit generate` と自前の migrator で適用する

### Architecture Pattern & Boundary Map

```mermaid
graph TB
    subgraph Browser
        LoginView[login view]
        SettingsView[settings view]
        Keeper[session keeper]
    end
    subgraph Web
        Rewrites[api rewrites]
        Complete[login complete route]
        ViewerSeam[viewer and member]
        Shell[shell header band]
    end
    subgraph Api
        AuthRoutes[auth allowlist]
        MeRoutes[me routes]
        MemberMw[member middleware]
        BetterAuth[better auth instance]
        Members[member store]
    end
    Google[Google OAuth]
    Db[(PostgreSQL)]
    Downstream[posts comments and moderation]

    LoginView --> Rewrites
    SettingsView --> Rewrites
    Keeper --> Rewrites
    Rewrites --> AuthRoutes
    Rewrites --> MeRoutes
    AuthRoutes --> BetterAuth
    BetterAuth --> Google
    BetterAuth --> Db
    MeRoutes --> MemberMw
    MemberMw --> BetterAuth
    MemberMw --> Members
    Members --> Db
    Complete --> MeRoutes
    ViewerSeam --> MeRoutes
    Shell --> ViewerSeam
    Downstream --> MemberMw
```

**Architecture Integration**:
- Selected pattern: Better Auth は OAuth、セッション、Cookie だけを受け持ち、会員の設定、役割、退会は本 spec の窓口が持つ（research.md の案 C）。後続の spec は Better Auth を知らずに `memberMiddleware` と `requireMember` を使う
- Domain/feature boundaries: 認証（`auth/better-auth.ts`）、会員の読み書き（`auth/members.ts`）、HTTP の制限（`http/member.ts`）、窓口（`routes/auth-users.ts`）、画面（`features/auth-users/`）
- Existing patterns preserved: `.route()` のチェーン、`ApiError` とエラーの形、`validationHook`、`parseEnv`、`withFallback`、言語とテーマの Server Action、`features/{spec}/`、`content/privacy.ts`
- New components rationale: 下の Components and Interfaces の表のとおり
- Steering compliance: Better Auth を使い、Lucia と Auth.js は使わない。スコープは `openid email profile` の範囲内（実際は `openid profile`）。依存の版を固定する。コメントは日本語

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| 認証 | better-auth 1.7.29（MIT） | Google の OAuth2（PKCE、state）、セッションの表と Cookie、Origin の検査 | 新しい依存。2026-11-28 公開。peer の drizzle-orm `^0.45.2`、依存の zod `^4.5.4` を満たす。1.7.30（2026-12-07）は公開から日が浅いので使わない |
| DB | PostgreSQL 18、Drizzle ORM 0.45.4（既存） | 4 つの表、`transaction: true` のアダプタ | 構造の変更は `pnpm db:generate` |
| API | Hono 4.13、zod 4、@hono/zod-validator（既存） | 窓口、ミドルウェア、入力の検証 | 変更なし |
| Web | Next.js 16、React 19（既存） | 画面、Route Handler、クライアントの部品 | 変更なし |
| 外部 | Google OAuth 2.0 / OpenID Connect | ログイン | スコープは `openid profile` |

## File Structure Plan

### Directory Structure
```
packages/
├── shared/src/
│   └── member.ts                    # 位置の精度の値、表示名の上限と検査、セッションの Cookie の名前（Web と API が同じ値を使う）
├── db/
│   ├── src/schema/auth-users.ts     # users、sessions、accounts、verifications の表
│   └── migrations/0001_auth_users.sql（と meta）  # pnpm db:generate で作る
└── i18n/messages/{ja,en}.json       # 文言を足す、モック用の注記のキーを消す

apps/api/src/
├── auth/
│   ├── better-auth.ts               # createAuth：Better Auth の構成とフック（AuthService を返す）
│   ├── profile.ts                   # 純粋な関数：Google のプロフィールの写像、表示名の初期値、作成時の言語
│   ├── test-login.ts                # テスト専用のログインの Better Auth のプラグイン
│   └── members.ts                   # MemberStore：会員の読み取り、設定と言語の保存、退会
├── http/
│   └── member.ts                    # memberMiddleware、requireMember、requireAdmin、sameOriginGuard
└── routes/
    └── auth-users.ts                # /auth/*（許可の一覧）と /me* の窓口

apps/web/src/
├── platform/
│   ├── member.ts                    # getMember：サーバの描画で /api/me を読む（要求ごとに 1 回）
│   ├── return-to.ts                 # safeReturnPath：戻り先を同じ origin の相対パスに限る
│   ├── preference-cookie.ts         # 言語とテーマの Cookie の属性（Server Action と Route Handler が使う）
│   ├── locale-choice.ts             # useLocaleChoice：言語の切り替え（Cookie と、会員なら API）
│   └── theme-choice.ts              # useThemeChoice：テーマの切り替え（その端末だけ）
├── app/
│   ├── login/page.tsx               # 「ログイン」の画面（準備中から置き換える）
│   ├── login/complete/route.ts      # ログインの完了：端末の言語を会員の言語に合わせ、戻り先へ移す
│   └── settings/page.tsx            # 「設定」の画面（準備中から置き換える）
└── features/auth-users/
    ├── index.ts                     # 後続の spec に見せる部品（LoginRequiredNotice）
    ├── LoginView.tsx                # ログインの画面の中身（ボタン、受け取る情報、結果の表示）
    ├── GoogleSignInButton.tsx       # sign-in/social を呼び、Google へ移る
    ├── LoginRequiredNotice.tsx      # 会員向けの画面の理由の 1 行とログインへの導線
    ├── SettingsView.tsx             # 設定の画面の区画の並び
    ├── SettingsForm.tsx             # 表示名、既定値、お知らせの入力と保存
    ├── AppearanceSettings.tsx       # 言語とテーマの選択（ヘッダーと同じフック）
    ├── PrecisionPicker.tsx          # 既定の位置の精度の 5 段階の選択
    ├── AccountActions.tsx           # ログアウトと退会（確認の表示）
    ├── AccountNotice.tsx            # 退会したことの表示（?account=withdrawn）
    ├── SessionKeeper.tsx            # 会員がページを開いたら /api/me/session を呼ぶ
    └── *.module.css                 # 部品ごとの見た目（トークンだけ）

e2e/
├── helpers/auth.ts                  # loginAs：テスト専用のログインで Cookie を作る（Origin を付けて送る）
└── auth-users.spec.ts               # ログイン、設定、ログアウト、退会、帯、制限
```

テストのファイルは、規約どおりテストするファイルの隣に置く（`*.test.ts`、`*.test.tsx`、`*.int.test.ts`）。

### Modified Files
- `packages/shared/src/index.ts` — `member.ts` を書き出す
- `packages/db/src/schema/index.ts` — `export * from './auth-users'`
- `packages/db/src/client.ts`、`packages/db/src/index.ts` — `DbTransaction` の型を書き出す（`WithdrawalStep` が使う）
- `apps/api/package.json` — `better-auth` を固定の版で足す
- `apps/api/src/env.ts` — 認証の環境変数と、本番でテスト専用のログインを有効にできない検査
- `apps/api/src/app.ts` — `AppDeps` に `auth`、`members`、`trustedOrigins`、`withdrawalSteps` を足し、`.route('/', authUsersRoute(deps))` をチェーンに足す。`AppEnv` に `MemberEnv` を合わせる
- `apps/api/src/server.ts` — `createAuth` と `createMemberStore` を作って `createApp` に渡す
- `eslint.config.mjs`（と `eslint.config.test.ts`） — `apps/api` から `@menehune/i18n` の実行時の import を許す
- `apps/web/src/platform/viewer.ts` — `readViewer` を `getMember` から作る
- `apps/web/src/platform/api-client-server.ts` — 受けた要求の Cookie を API に渡す
- `apps/web/src/platform/preference-actions.ts` — Cookie の属性を `preference-cookie.ts` から読む（振る舞いは変えない）
- `apps/web/src/components/shell/LocaleSwitch.tsx` — `useLocaleChoice` を使い、会員なら API にも保存する。保存できないときの文言を出し分ける
- `apps/web/src/components/shell/ThemeSwitch.tsx` — `useThemeChoice` を使う（振る舞いは変えない）
- `apps/web/src/components/shell/SiteHeader.tsx` — `LocaleSwitch` に会員かどうかを渡す
- `apps/web/src/app/layout.tsx` — 会員のとき `SessionKeeper` を、すべてのとき `AccountNotice`（Suspense の中）を置く
- `apps/web/src/content/privacy.ts` — `collected`、`purpose`、`retention`、`cookies` の `bodyKey` を埋める
- `apps/web/src/components/shell/Pages.test.tsx`、`Viewer.test.tsx` — ログインと設定が準備中でなくなったことに合わせる
- `.env.example` — 認証の環境変数（ローカル用の値と説明）
- `docs/development.md` — Google の OAuth のクライアントの作り方、管理者の sub の調べ方、テスト専用のログイン、手動のログインの確認の手順
- `.kiro/steering/tech.md`、`structure.md` — Better Auth の版と構成、API の i18n への依存、会員の制限の部品の置き場所（完了のときに直す）

## System Flows

### ログイン（1.1–1.7、2.1、2.2、6.2、7.4、7.5）

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Web
    participant A as Api
    participant G as Google
    B->>A: POST api auth sign-in social via rewrites
    A-->>B: url of Google with scope openid profile
    B->>G: consent
    G-->>B: redirect to api auth callback google with code
    B->>A: GET callback with locale cookie
    A->>G: exchange code and verify id token
    A->>A: find account by sub or create user with hooks
    A-->>B: set session cookie and redirect to login complete
    B->>W: GET login complete with next
    W->>A: GET api me with cookie
    A-->>W: member with locale
    W-->>B: set locale cookie and redirect to next or top
```

- 本文の `callbackURL` は `/login/complete?next={戻り先}`、`errorCallbackURL` は `/login?next={戻り先}`。Better Auth は失敗のとき `error` を付けて移す。`error=access_denied` は取り消し（1.6）、それ以外は失敗（1.7）
- 会員の作成（初回）は、利用者の行とアカウントの行を 1 つのトランザクションで作る。作成の前のフックが、表示名を整え（6.2）、要求の `locale` の Cookie と Accept-Language から言語を決め（7.5）、トークン、IP、User-Agent を捨てる（2.1、2.2）
- 2 回目からは、(provider, sub) のアカウントで同じ会員を見つける（1.4）。Google の名前で表示名を上書きしない

### セッションの延長（3.1、3.2）

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Web
    participant A as Api
    B->>W: GET page
    W->>A: GET api me with cookie and no refresh
    A-->>W: member
    W-->>B: html with session keeper
    B->>A: GET api me session via rewrites
    A->>A: get session with refresh when older than update age
    A-->>B: 204 with set cookie when refreshed
```

- SSR の読み取りは期限を延ばさない（Set-Cookie をブラウザに返せないため）。延長はブラウザからの `GET /api/me/session` だけで行い、DB の期限と Cookie の Max-Age を同時に 30 日と 1 時間先にする
- `updateAge` は 1 時間。DB の更新はセッションごとに 1 時間に 1 回まで。期限を 30 日と 1 時間にするので、最後に使ってから終わるまでは 30 日を超え 30 日と 1 時間以内になり、30 日より前には終わらない（3.2）

### 退会（10.2–10.9）

```mermaid
stateDiagram-v2
    [*] --> Member
    Member --> Confirming: press withdraw
    Confirming --> Member: cancel
    Confirming --> Deleting: confirm
    Deleting --> Withdrawn: transaction committed
    Deleting --> Member: transaction rolled back
    Withdrawn --> [*]
```

- 1 つのトランザクションで、登録された `WithdrawalStep`（後続の spec の投稿とコメントの処理）を順に呼び、最後に `users` の行を消す。`sessions` と `accounts` は `ON DELETE CASCADE` で消え、すべての端末のセッションが終わる（10.6）
- どれかが失敗したら全体を戻し、何も消さない（10.9）。Web は失敗を表示し、ログインの状態のまま残る（10.10）
- 成功したら、Web はトップ（`/?account=withdrawn`）に移り、退会したことを表示する（10.7）

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1 | ログインのボタン | LoginView、GoogleSignInButton | `POST /api/auth/sign-in/social` | ログイン |
| 1.2 | 会員としてログイン | AuthService | Better Auth のコールバック | ログイン |
| 1.3 | 初回は会員を作り設定を初期値に | AuthService、profile、users の既定値 | `user.create.before` | ログイン |
| 1.4 | 既存の会員を使う | AuthService | (provider, sub) の照合 | ログイン |
| 1.5 | 元の画面に戻す | LoginCompleteRoute、safeReturnPath | `/login/complete?next=` | ログイン |
| 1.6 | 取り消しの表示 | LoginView | `/login?error=access_denied` | ログイン |
| 1.7 | 失敗の表示 | LoginView | `/login?error=...` | ログイン |
| 1.8 | すでにログインの表示 | LoginView | `getMember` | — |
| 1.9 | 帯と注記を出さない | LoginView、GuestNoticeBandContent（既存） | — | — |
| 1.10 | 言語で表示 | LoginView | 辞書 | — |
| 2.1 | sub と表示名だけを保存 | AuthService、profile、schema | `mapProfileToUser`、作成の前のフック | ログイン |
| 2.2 | メールなどを求めず保存しない | AuthService | `disableDefaultScope`、`scope: openid profile`、仮のメール、トークンと IP と UA を null | ログイン |
| 2.3 | 受け取る情報の一覧 | LoginView | 辞書 | — |
| 2.4 | プライバシーポリシーの 4 章 | privacy.ts | `privacy.*.body` | — |
| 2.5 | ほかの 3 章は準備中 | privacy.ts | `bodyKey: null` | — |
| 2.6 | sub を見せない | MeRoutes、MemberStore | `MeView` に sub を含めない | — |
| 3.1 | ブラウザを閉じても保つ | AuthService | 永続の Cookie（Max-Age 30 日と 1 時間） | セッションの延長 |
| 3.2 | 30 日で終える | AuthService、SessionKeeper | `expiresIn`、`updateAge`、`GET /api/me/session` | セッションの延長 |
| 3.3 | 端末ごとのセッション | AuthService | sessions の行が端末ごと | — |
| 3.4 | スクリプトから読めない | AuthService、AuthUsersRoute | HttpOnly の Cookie、`/get-session` を通さない | — |
| 3.5 | 他のサイトからの操作を拒む | AuthService、sameOriginGuard | `trustedOrigins`、Origin の検査、SameSite=Lax | — |
| 3.6 | 無効なセッションは未ログイン | memberMiddleware | `Member \| null` | — |
| 4.1 | ログアウトは設定の下部だけ | AccountActions | — | — |
| 4.2 | その端末だけ終える | AuthService | `POST /api/auth/sign-out` | — |
| 4.3 | トップへ、未ログインの表示 | AccountActions | 全体の再読み込み | — |
| 4.4 | 言語とテーマを保つ | AccountActions | `locale`、`theme` の Cookie に触れない | — |
| 5.1 | 未ログインはログインへの導線 | HeaderAccount（既存）、ViewerSeam | `getViewer` | — |
| 5.2 | 会員は表示名と設定 | HeaderAccount（既存）、ViewerSeam | `getViewer` | — |
| 5.3 | 未ログインの帯 | GuestNoticeBand（既存）、ViewerSeam | `getViewer` | — |
| 5.4 | 会員には帯を出さない | GuestNoticeBand（既存）、ViewerSeam | `getViewer` | — |
| 5.5 | 会員向けの画面の理由の 1 行 | LoginRequiredNotice、SettingsPage | `LoginRequiredNoticeProps` | — |
| 5.6 | 元の会員向けの画面に戻す | LoginRequiredNotice、safeReturnPath、LoginCompleteRoute | `/login?next=` | ログイン |
| 5.7 | 確かめられないときは未ログインで描く | ViewerSeam | `withFallback`（既存） | — |
| 6.1 | 区画の順 | SettingsView | — | — |
| 6.2 | 表示名の初期値 | profile | `initialDisplayName` | ログイン |
| 6.3 | 1〜30 文字 | checkDisplayName、MemberStore | `checkDisplayName` | — |
| 6.4 | 条件を入力欄の近くに | SettingsForm | `fields.displayName` | — |
| 6.5 | 前後の空白を除いて保存 | checkDisplayName、MeRoutes | `PUT /api/me/settings` | — |
| 6.6 | 同じ表示名を許す | schema | 一意の制約を付けない | — |
| 6.7 | 表示名がほかの人に見えることを示す | SettingsForm | `screen.settings.display-name-hint` | — |
| 6.8 | まとめて保存し、保存したことを表示 | SettingsForm、MeRoutes | `PUT /api/me/settings` | — |
| 6.9 | 保存まで反映しない | SettingsForm | フォームの状態 | — |
| 6.10 | 失敗したら入力を保つ | SettingsForm | — | — |
| 6.11 | 注記を出さない | SettingsView、辞書 | `screen.settings.mock-note` を消す | — |
| 6.12 | 言語で表示 | SettingsView ほか | 辞書 | — |
| 7.1 | 言語をすぐ切り替え、会員の設定に保存 | useLocaleChoice、LocaleSwitch、AppearanceSettings | `setLocale`、`PUT /api/me/locale` | — |
| 7.2 | テーマはすぐ切り替え、端末だけ | useThemeChoice、ThemeSwitch、AppearanceSettings | `setTheme` | — |
| 7.3 | 設定の画面とヘッダーが同じ値 | useLocaleChoice、useThemeChoice | `useLocale`、サーバの `theme` | — |
| 7.4 | ログインで会員の言語に | LoginCompleteRoute | `locale` の Cookie | ログイン |
| 7.5 | 初回は端末の言語 | profile、AuthService | `user.create.before` | ログイン |
| 7.6 | 未ログインは端末だけ | useLocaleChoice | 会員でなければ API を呼ばない | — |
| 7.7 | 保存できないとき | useLocaleChoice、LocaleSwitch | `toggle.lang.not-synced` | — |
| 8.1 | 公開範囲の 2 択 | SettingsForm | — | — |
| 8.2 | 公開範囲の初期値 | schema | `default_guest_visible` の既定 true | — |
| 8.3 | 位置の精度の 5 段階 | PrecisionPicker、member.ts（shared） | `LOCATION_PRECISIONS` | — |
| 8.4 | 位置の精度の初期値 | schema | 既定 `municipality` | — |
| 8.5 | 返信のお知らせのチェックボックス | SettingsForm | — | — |
| 8.6 | お知らせの初期値 | schema | `reply_notices` の既定 true | — |
| 8.7 | 新しい投稿の初期値であることを示す | SettingsForm | `screen.settings.post-defaults-hint` | — |
| 8.8 | 後続の spec が読める | memberMiddleware | `c.var.member.settings` | — |
| 9.1 | 一般と管理者 | MemberStore | `Member.isAdmin` | — |
| 9.2 | 一覧にあれば管理者 | MemberStore | `ADMIN_GOOGLE_SUBS` | — |
| 9.3 | 一覧になければ一般 | MemberStore | 要求のたびに判定 | — |
| 9.4 | 画面から変えられない | AuthUsersRoute | 役割を変える窓口を作らない | — |
| 9.5 | 未ログインは 401 | requireMember | `unauthorized` | — |
| 9.6 | 一般の会員は 403 | requireAdmin | `forbidden` | — |
| 9.7 | ほかの会員の設定を変えない | MeRoutes | 窓口は会員の ID を受け取らない | — |
| 9.8 | 閲覧は未ログインでも同じ | 既存の画面 | 認証を見ない | — |
| 10.1 | 退会のボタンと説明 | AccountActions | `account.withdraw.*` | 退会 |
| 10.2 | もう一度確かめる | AccountActions | 確認の dialog | 退会 |
| 10.3 | sub、表示名、設定を消す | MemberStore | `DELETE /api/me` | 退会 |
| 10.4 | 投稿とコメントを削除されたものに | MemberStore | `WithdrawalStep`（posts-comments が実装） | 退会 |
| 10.5 | 返信のあるコメントは「削除されたコメント」 | MemberStore | `WithdrawalStep`（posts-comments が実装） | 退会 |
| 10.6 | すべての端末のセッションを終える | schema、MemberStore | `ON DELETE CASCADE` | 退会 |
| 10.7 | トップへ、退会したことを表示 | AccountActions、AccountNotice | `/?account=withdrawn` | 退会 |
| 10.8 | もう一度ログインすると新しい会員 | AuthService、MemberStore | アカウントの行が消えている | ログイン |
| 10.9 | 失敗したら何も消さない | MemberStore | 1 つのトランザクション | 退会 |
| 10.10 | 失敗の表示、ログインを保つ | AccountActions | `account.withdraw.failed` | 退会 |

## Components and Interfaces

| Component | Domain/Layer | Intent | Req Coverage | Key Dependencies | Contracts |
|-----------|--------------|--------|--------------|------------------|-----------|
| MemberRules（`shared/member.ts`） | shared | 位置の精度の値、表示名の規則、セッションの Cookie の名前 | 6.3, 6.5, 8.3 | なし | Service |
| AuthSchema（`db/schema/auth-users.ts`） | db | 4 つの表 | 1.3, 2.1, 3.3, 6.6, 8.2, 8.4, 8.6, 10.6 | drizzle-orm (P0) | State |
| AuthService（`auth/better-auth.ts`、`profile.ts`） | api | Better Auth の構成とフック | 1.2–1.4, 2.1, 2.2, 3.1–3.5, 4.2, 6.2, 7.5 | better-auth (P0), Google (P0) | Service |
| TestLoginPlugin（`auth/test-login.ts`） | api | E2E のためのログイン | — （検証の手段） | better-auth (P0) | API |
| MemberStore（`auth/members.ts`） | api | 会員の読み取り、保存、退会 | 2.6, 6.3, 6.5, 7.1, 9.1–9.3, 10.3–10.6, 10.9 | db (P0) | Service |
| MemberHttp（`http/member.ts`） | api | セッションから会員、操作の制限、Origin の検査 | 3.5, 3.6, 8.8, 9.5, 9.6 | AuthService (P0), MemberStore (P0) | Service |
| AuthUsersRoute（`routes/auth-users.ts`） | api | Better Auth の窓口の許可の一覧と `/me*` | 1.1, 3.2, 3.4, 4.2, 6.8, 7.1, 9.4, 9.7, 10.3 | MemberHttp (P0) | API |
| MemberSeam（`platform/member.ts`、`viewer.ts`、`api-client-server.ts`） | web | サーバの描画で会員を読む | 5.1–5.4, 5.7, 2.6 | `/api/me` (P0) | Service |
| ReturnTo（`platform/return-to.ts`） | web | 戻り先の検査 | 1.5, 5.6 | なし | Service |
| LoginCompleteRoute（`app/login/complete/route.ts`） | web | 言語を合わせて戻り先へ | 1.5, 5.6, 7.4 | MemberSeam (P0) | API |
| ChoiceHooks（`platform/locale-choice.ts`、`theme-choice.ts`） | web | 言語とテーマの切り替えの共通の振る舞い | 7.1–7.3, 7.6, 7.7 | Server Action (P0), `/api/me/locale` (P1) | State |
| LoginView、GoogleSignInButton | web UI | ログインの画面 | 1.1, 1.6–1.10, 2.3 | ReturnTo (P0) | — |
| LoginRequiredNotice | web UI | 会員向けの画面の理由の 1 行 | 5.5, 5.6 | ReturnTo (P0) | — |
| SettingsView、SettingsForm、AppearanceSettings、PrecisionPicker、AccountActions | web UI | 設定の画面 | 4.1, 4.3, 4.4, 6.1, 6.4, 6.7–6.12, 7.1–7.3, 8.1, 8.3, 8.5, 8.7, 10.1, 10.2, 10.7, 10.10 | `/api/me/*` (P0) | — |
| AccountNotice、SessionKeeper | web UI | 退会の知らせ、セッションの延長 | 3.2, 10.7 | `/api/me/session` (P1) | — |
| PrivacyContent（`content/privacy.ts`） | web | プライバシーポリシーの 4 章 | 2.4, 2.5 | 辞書 (P0) | — |

### shared

#### MemberRules

| Field | Detail |
|-------|--------|
| Intent | Web と API が同じ規則で表示名を検査し、同じ位置の精度の値を使う |
| Requirements | 6.3, 6.5, 8.3 |

**Contracts**: Service [x]

##### Service Interface
```typescript
// packages/shared/src/member.ts
export const LOCATION_PRECISIONS = ['exact', 'fuzzed-1km', 'municipality', 'prefecture', 'country'] as const;
export type LocationPrecision = (typeof LOCATION_PRECISIONS)[number];
export const DEFAULT_LOCATION_PRECISION: LocationPrecision = 'municipality';
export function isLocationPrecision(value: unknown): value is LocationPrecision;

/** 表示名の上限。コードポイントで数える（絵文字や結合文字を含む名前でも、見た目と大きくずれない） */
export const DISPLAY_NAME_MAX_LENGTH = 30;
export type DisplayNameCheck =
  | { ok: true; value: string }                       // 前後の空白を除いた値
  | { ok: false; reason: 'empty' | 'too-long' };
export function checkDisplayName(raw: string): DisplayNameCheck;
/** 先頭から上限までに切る（前後の空白を除いてから）。空なら null */
export function truncateDisplayName(raw: string): string | null;

/** セッションの Cookie の名前（Better Auth の cookiePrefix 'menehune'。HTTPS では __Secure- が付く） */
export const SESSION_COOKIE_NAMES = ['menehune.session_token', '__Secure-menehune.session_token'] as const;
```
- 前後の空白は Unicode の空白（`String.prototype.trim`）。文字数は `[...value].length`
- 値の順は、設定の画面の選択の順（8.3）。ラベルは `location.precision.{value}` のキー

### db

#### AuthSchema

| Field | Detail |
|-------|--------|
| Intent | Better Auth の 4 つの表と、会員ごとの設定の列 |
| Requirements | 1.3, 2.1, 3.3, 6.6, 8.2, 8.4, 8.6, 10.6 |

**Contracts**: State [x]

##### State Management
- 表の定義は下の Physical Data Model。Better Auth の Drizzle のアダプタに `{ user: users, session: sessions, account: accounts, verification: verifications }` として渡す
- `users` の削除で、`sessions` と `accounts` が消える（`ON DELETE CASCADE`）。後続の spec の表が `users.id` を参照するときの削除の方針は、その spec が決め、`WithdrawalStep` と矛盾しないようにする

**Implementation Notes**
- Integration: `pnpm db:generate` で `0001_auth_users.sql` を作る。Better Auth の CLI の `migrate` は使わない
- Validation: 結合テストで、アダプタの初期化時のスキーマの検査が通ること、追加の列を受け入れることを確かめる

### api

#### AuthService

| Field | Detail |
|-------|--------|
| Intent | Better Auth を、保存を最小にした構成で作り、HTTP の処理とセッションの読み取りを提供する |
| Requirements | 1.2, 1.3, 1.4, 2.1, 2.2, 3.1, 3.2, 3.3, 3.4, 3.5, 4.2, 6.2, 7.5 |

**Responsibilities & Constraints**
- Better Auth の構成（下の「Better Auth の構成」）を 1 か所に持つ。ほかのファイルは Better Auth を直接読まない（`MemberHttp` と `AuthUsersRoute` は `AuthService` を通す）
- 会員の作成のとき、表示名と言語を決め、Google の名前、メール、画像、トークン、IP、User-Agent を保存しない
- 利用者とアカウントの作成を 1 つのトランザクションにする（アダプタの `transaction: true`）

**Dependencies**
- Inbound: AuthUsersRoute、MemberHttp、TestLoginPlugin — HTTP の処理、セッションの読み取り (P0)
- Outbound: db — 4 つの表 (P0)
- External: better-auth 1.7.29 — OAuth とセッション (P0)、Google — ID トークン (P0)、`@menehune/i18n` — `negotiateLocale`、`loadMessages` (P1)

**Contracts**: Service [x]

##### Service Interface
```typescript
// apps/api/src/auth/better-auth.ts
export interface AuthConfig {
  /** 公開の Web の origin（例：https://example.jp）。baseURL は `${webOrigin}/api/auth` */
  webOrigin: string;
  /** Origin の検査で許す origin（webOrigin を含む） */
  trustedOrigins: readonly string[];
  secret: string;
  google: { clientId: string; clientSecret: string };
  /** true のときだけテスト専用のログインのプラグインを登録する */
  testLogin: boolean;
}

export type SessionRead =
  | { kind: 'none' }
  | { kind: 'active'; userId: string; setCookie: readonly string[] };   // setCookie は延長したときだけ

export interface AuthService {
  /** 許可の一覧の窓口に渡す。Request を受けて Response を返す */
  handle(request: Request): Promise<Response>;
  /** Cookie からセッションを読む。refresh が false なら期限を延ばさない */
  readSession(headers: Headers, options: { refresh: boolean }): Promise<SessionRead>;
  /** セッションの Cookie を消す Set-Cookie（退会のあとに付ける） */
  clearSessionCookie(): string;
  /** テスト専用のログインの窓口が有効か */
  readonly testLoginEnabled: boolean;
}

/** logger：Better Auth のログを既存のロガーに渡す（値は出さない） */
export function createAuth(db: Db, config: AuthConfig, logger: Logger): AuthService;
```
- Preconditions: `secret` は 32 文字以上。`trustedOrigins` は `webOrigin` を含む
- Postconditions: 期限切れ、署名の合わない、または DB にないセッションは `none` を返す。DB に接続できないなどの失敗は例外のまま投げ、呼び手のエラーの処理（`errorHandler`）が 500 にする
- Invariants: 作られた `users` の行の `email` は `{UUID}@member.invalid`、`image` は null、`email_verified` は false。`accounts` の行のトークンと期限と scope は null。`sessions` の行の `ip_address` と `user_agent` は null

##### Better Auth の構成
| 項目 | 値 | 理由 |
|---|---|---|
| `baseURL` | `${webOrigin}/api/auth` | OAuth のリダイレクト URI を Web の origin にする（rewrites で API に届く） |
| `trustedOrigins` | `config.trustedOrigins` | 3.5。開発と E2E で origin が違う |
| `database` | `drizzleAdapter(db, { provider: 'pg', schema, transaction: true })` | 作成を 1 つのトランザクションに |
| `advanced.database.generateId` | `'uuid'` | `users.id` などを uuid に。pg では Better Auth は id を作らず、表の既定値（`gen_random_uuid()`）が作る |
| `advanced.ipAddress.disableIpTracking` | `true` | IP を保存しない（2.1）。Better Auth の利用回数の制限も止まる |
| `rateLimit.enabled` | `false` | 既存の hono-rate-limiter（信頼する転送元の判定つき）に任せる |
| `telemetry.enabled` | `false` | 外部への送信をしない |
| `session.expiresIn` | 30 日と 1 時間 | 3.2。`updateAge` の粒度があっても、30 日より前に終わらない |
| `session.updateAge` | 1 時間 | 3.2 の粒度 |
| `session.cookieCache` | 無効（既定） | 退会とログアウトをすぐ効かせる（10.6） |
| `account.updateAccountOnSignIn` | `false` | 2 回目からのログインでトークンを書かない |
| `socialProviders.google` | `disableDefaultScope: true`、`scope: ['openid', 'profile']`、`mapProfileToUser: mapGoogleProfile`、`prompt: 'select_account'` | 2.2。メール、画像を受け取らない |
| `user.additionalFields` | `locale`、`defaultGuestVisible`、`defaultLocationPrecision`、`replyNotices`（どれも `input: false`） | 設定の列を Better Auth に知らせ、Better Auth の窓口から変えられないようにする |
| `databaseHooks.user.create.before` | `prepareNewUser` | 表示名（6.2）と言語（7.5）。`email`、`image`、`emailVerified` を、どの経路から来ても必ず上書きする（2.1、2.2） |
| `databaseHooks.account.create.before` | トークン、期限、scope を null | 2.1 |
| `databaseHooks.session.create.before` | `ipAddress`、`userAgent` を null | 2.1 |
| `onAPIError.errorURL` | `${webOrigin}/login` | state がないなどの失敗も、ログインの画面に戻す（1.7） |
| `plugins` | `testLogin` が true のときだけ `testLoginPlugin()` | E2E |
| `advanced.cookiePrefix` | `'menehune'` | Cookie の名前を固定し、Web が「Cookie がない」を API なしで判定できるようにする（`SESSION_COOKIE_NAMES`） |

```typescript
// apps/api/src/auth/profile.ts（純粋な関数。単体テストの対象）
import type { Locale } from '@menehune/i18n';

/** Google の ID トークンの内容のうち、読むもの */
export interface GoogleProfile { sub: string; name?: string }
export interface MappedProfile { email: string; image: null; emailVerified: false }
/**
 * Better Auth のコールバックの `email_not_found` を避けるためだけの写像。保存する値を決めるのは prepareNewUser で、
 * ここが呼ばれない経路（テスト専用のログイン、版の変更）でも結果は同じになる
 */
export function mapGoogleProfile(profile: GoogleProfile, randomId: () => string): MappedProfile;

/** user.create.before の中身。入力の email、image、emailVerified を捨てて、仮のメール、null、false に必ず置き換え、表示名と言語を決める */
export interface NewUserData { name: string; email: string; image: null; emailVerified: false; locale: Locale }
export function prepareNewUser(input: { name?: string | null }, headers: Headers | undefined, randomId: () => string): NewUserData;

/** 要求の Cookie と Accept-Language から言語を決める（Web の getLocale と同じ規則） */
export function localeOfRequest(headers: Headers | undefined): Locale;
/** Google の名前を先頭から 30 文字に。なければ、その言語の既定の名前（辞書の member.default-name） */
export function initialDisplayName(googleName: string | undefined, locale: Locale): string;
```

**Implementation Notes**
- Integration: `user.create.before` は `(data, context)` を受け、`context.headers`（なければ `context.request.headers`）から言語を決める。`{ data: prepareNewUser(...) }` を返す
- Validation: 結合テストで、テスト専用のログインで作った行の中身（メール、画像、トークン、IP、UA）を確かめる。テスト専用のログインは、わざと本物らしいメールと画像を渡してフックに入れ、それが捨てられることを確かめる（本番の経路と同じフックを検査する）。`prepareNewUser`、`mapGoogleProfile`、`initialDisplayName` は単体テスト
- Risks: Better Auth の版を上げたときにフックの呼ばれ方が変わる。上の結合テストが検知する

#### TestLoginPlugin

| Field | Detail |
|-------|--------|
| Intent | Google に接続せずに、本番と同じ作成とセッションの処理で会員としてログインする（E2E と結合テスト） |
| Requirements | — （要件の検証の手段。本番では無効） |

**Contracts**: API [x]

##### API Contract
| Method | Endpoint | Request | Response | Errors |
|--------|----------|---------|----------|--------|
| POST | /api/auth/test-only/sign-in | `{ subject: string; name?: string }` | 200 `{ ok: true }` と Set-Cookie | 400、403（Origin）、404（無効のとき） |

- `subject` を Google の sub として、(google, subject) のアカウントを探し、なければ `createOAuthUser`（作成の前のフックを通る）で作る。名前は Google の名前の代わり（6.2 の確認に使う）
- Better Auth の Origin の検査を通るので、E2E の補助は `Origin: {E2E のベースの URL}` を付けて送る（`TRUSTED_WEB_ORIGINS` に含める）
- 有効にするのは `AUTH_TEST_LOGIN=enabled` のときだけ。`NODE_ENV=production` で有効にすると、環境変数の検査で起動を止める

#### MemberStore

| Field | Detail |
|-------|--------|
| Intent | 会員を読み、設定と言語を保存し、退会を 1 つのトランザクションで行う |
| Requirements | 2.6, 6.3, 6.5, 7.1, 9.1, 9.2, 9.3, 10.3, 10.4, 10.5, 10.6, 10.9 |

**Responsibilities & Constraints**
- 会員の読み取りは、`users` と `accounts`（provider が google）を 1 つの問い合わせで読み、sub が管理者の一覧にあるかで `isAdmin` を決める。sub は返さない
- 設定の保存は、本人の行だけを変える（ID はセッションから。窓口の入力から受け取らない）
- 退会は、`WithdrawalStep` を順に呼んでから `users` の行を消す。全体を 1 つのトランザクションにする

**Dependencies**
- Inbound: MemberHttp、AuthUsersRoute (P0)
- Outbound: db (P0)
- External: なし

**Contracts**: Service [x]

##### Service Interface
```typescript
// apps/api/src/auth/members.ts
import type { DbTransaction } from '@menehune/db';
import type { Locale } from '@menehune/i18n';
import type { LocationPrecision } from '@menehune/shared';

export interface MemberSettings {
  defaultGuestVisible: boolean;               // true：ログインしていない人にも公開する
  defaultLocationPrecision: LocationPrecision;
  replyNotices: boolean;
}

/** 後続の spec が c.var.member で読む会員（8.8）。sub は含めない */
export interface Member {
  id: string;                                 // users.id（uuid）
  displayName: string;
  isAdmin: boolean;
  locale: Locale;
  settings: MemberSettings;
}

export interface SettingsInput extends MemberSettings {
  displayName: string;                        // checkDisplayName を通した値
}

/** 退会のトランザクションの中で、users の行を消す前に呼ばれる。投げると退会全体が戻る */
export type WithdrawalStep = (tx: DbTransaction, memberId: string) => Promise<void>;

export interface MemberStore {
  find(userId: string): Promise<Member | null>;
  saveSettings(userId: string, input: SettingsInput): Promise<Member | null>;   // 行がなければ null
  saveLocale(userId: string, locale: Locale): Promise<boolean>;                 // 行がなければ false
  withdraw(userId: string): Promise<void>;
}

export function createMemberStore(db: Db, options: { adminSubs: ReadonlySet<string>; withdrawalSteps: readonly WithdrawalStep[]; logger: Logger }): MemberStore;
```
- Preconditions: `saveSettings` の `displayName` は前後の空白を除いた 1〜30 文字（窓口が検査する）
- Postconditions: `withdraw` が戻れば、`users`、`accounts`、`sessions` にその会員の行はない。投げれば、どの行も変わっていない
- Invariants: `find` は sub を返さない。`isAdmin` は呼ぶたびに管理者の一覧と比べる

**Implementation Notes**
- Integration: 本 spec では `withdrawalSteps` は空。posts-comments が自分の処理を `server.ts` で足し、10.4、10.5 の確認のテストを持つ（posts-comments の brief に引き継いだ）
- Validation: 結合テストで、管理者の一覧の有無で `isAdmin` が変わること、`WithdrawalStep` が投げたら何も消えないことを確かめる
- Risks: 会員の読み取りは要求ごとに 1 回。`users.id` と `accounts.user_id` の索引で足りる

#### MemberHttp

| Field | Detail |
|-------|--------|
| Intent | セッションから会員を読んで文脈に置き、会員向けと管理者向けの操作を制限し、他のサイトからの変更を拒む |
| Requirements | 3.5, 3.6, 8.8, 9.5, 9.6 |

**Contracts**: Service [x]

##### Service Interface
```typescript
// apps/api/src/http/member.ts
import type { MiddlewareHandler } from 'hono';

export type MemberEnv = { Variables: { member: Member | null } };

/** Cookie のセッションから会員を読み、c.var.member に置く。無効なセッションは null（3.6）。期限は延ばさない */
export function memberMiddleware(deps: { auth: AuthService; members: MemberStore }): MiddlewareHandler<MemberEnv>;
/** 会員でなければ 401 unauthorized（error.login-required）。データを変えない（9.5） */
export const requireMember: MiddlewareHandler<MemberEnv>;
/** 会員でなければ 401、管理者でなければ 403 forbidden（error.no-permission）（9.6） */
export const requireAdmin: MiddlewareHandler<MemberEnv>;
/** GET、HEAD、OPTIONS 以外で、Origin が許す origin になければ 403 forbidden（3.5）。Content-Type によらない */
export function sameOriginGuard(trustedOrigins: readonly string[]): MiddlewareHandler;
```
- 後続の spec は、自分のルートで `memberMiddleware` を `use` し、変更の窓口に `sameOriginGuard` と `requireMember`（または `requireAdmin`）を付ける。`c.var.member.settings` で既定値を読む（8.8）
- Better Auth の窓口の Origin の検査は Better Auth 自身が行う。`sameOriginGuard` は本 spec と後続の spec の自前の窓口のため

#### AuthUsersRoute

| Field | Detail |
|-------|--------|
| Intent | Better Auth の窓口を必要なものだけ通し、会員の窓口を提供する |
| Requirements | 1.1, 3.2, 3.4, 4.2, 6.5, 6.8, 7.1, 9.4, 9.7, 10.3 |

**Contracts**: API [x]

##### API Contract
| Method | Endpoint | Request | Response | Errors |
|--------|----------|---------|----------|--------|
| POST | /api/auth/sign-in/social | Better Auth の本文（`provider: 'google'`、`callbackURL`、`errorCallbackURL`、`disableRedirect: true`） | 200 `{ url, redirect: false }` | 403（Origin、URL の検査） |
| GET, POST | /api/auth/callback/google | Google からの戻り | 302（Set-Cookie と `callbackURL` へ、または `errorCallbackURL?error=`） | — |
| POST | /api/auth/sign-out | なし | 200 と Cookie を消す Set-Cookie | 403（Origin） |
| POST | /api/auth/test-only/sign-in | TestLoginPlugin を参照 | — | 有効なときだけ通す |
| GET | /api/me | なし | 200 `{ member: MeView \| null }` | 500、503 |
| GET | /api/me/session | なし | 204（延長したら Set-Cookie） | 500 |
| PUT | /api/me/settings | `SettingsBody` | 200 `{ member: MeView }` | 400（`fields.displayName`）、401、403 |
| PUT | /api/me/locale | `{ locale: Locale }` | 204 | 400、401、403 |
| DELETE | /api/me | なし | 204 と Cookie を消す Set-Cookie | 401、403、500 |

- ここにない Better Auth の窓口（`/get-session`、`/update-user`、`/delete-user`、`/list-sessions`、`/sign-in/email` など）は通さず、404 にする。`/get-session` の応答はセッションのトークンを含むので、とくに通さない（3.4）。役割を変える窓口は作らない（9.4）
- `/me*` の窓口は会員の ID を入力に持たず、`c.var.member.id` だけを使う（9.7）
- 変更の窓口（PUT、DELETE）には `sameOriginGuard`、`requireMember` を付ける。`GET /api/me` は未ログインに `{ member: null }` を返す（Web の描画が分岐しやすいように、401 にしない）
- `GET /api/me` は期限を延ばさない（SSR から呼ばれる）。`GET /api/me/session` だけが延ばす
- 退会の Set-Cookie は `AuthService.clearSessionCookie()`

```typescript
// 応答と入力の形（AppType から Web に型が渡る）
interface MeView {
  displayName: string;
  isAdmin: boolean;
  locale: Locale;
  settings: MemberSettings;
}
interface SettingsBody {
  displayName: string;                         // 検査は checkDisplayName。誤りは fields.displayName = 'auth.display-name.invalid'
  defaultGuestVisible: boolean;
  defaultLocationPrecision: LocationPrecision;
  replyNotices: boolean;
}
```

### web

#### MemberSeam

| Field | Detail |
|-------|--------|
| Intent | サーバの描画で、受けた要求の Cookie を付けて `/api/me` を読み、`Viewer` と設定の画面に渡す |
| Requirements | 2.6, 5.1, 5.2, 5.3, 5.4, 5.7 |

**Contracts**: Service [x]

##### Service Interface
```typescript
// apps/web/src/platform/member.ts（サーバ専用）
// hono/client の InferResponseType で、AppType の GET /api/me の応答から作る（API と同じ形が保証される）
export type MeView = NonNullable<InferResponseType<ApiClient['api']['me']['$get'], 200>['member']>;
/**
 * 要求ごとに 1 回だけ API を呼ぶ（React の cache）。セッションの Cookie（SESSION_COOKIE_NAMES）がなければ API を
 * 呼ばずに null。呼び出しは 2 秒で打ち切る（AbortSignal.timeout）。失敗と打ち切りは例外のまま投げる
 */
export function getMember(): Promise<MeView | null>;

// apps/web/src/platform/viewer.ts（型と getViewer は変えない）
// readViewer: getMember() が null なら guest、あれば { kind: 'member', displayName, isAdmin }
```
- `getServerApiClient` は、受けた要求の `cookie` を API に渡す（`x-forwarded-for` と同じ扱い）
- `getViewer` の失敗と打ち切りは、従来どおり `withFallback` で未ログインになる（5.7）。API が応答しなくても、閲覧のページの描画は最大 2 秒で進む（9.8）。未ログインの利用者（Cookie なし）の描画では API を呼ばない。設定の画面は `getMember` の失敗をエラーの画面にする（`error.tsx`）

#### ReturnTo

```typescript
// apps/web/src/platform/return-to.ts
/** 「/」で始まり「//」「/\」で始まらない、制御文字を含まない、/login と /login/ の下でないパスだけを返す */
export function safeReturnPath(raw: string | null | undefined): string | null;
export function loginHref(returnTo: string | null): string;   // "/login" または "/login?next=..."
```

#### LoginCompleteRoute

| Field | Detail |
|-------|--------|
| Intent | ログインの完了で、端末の言語の Cookie を会員の言語に合わせ、戻り先に移す |
| Requirements | 1.5, 5.6, 7.4 |

**Contracts**: API [x]

##### API Contract
| Method | Endpoint | Request | Response | Errors |
|--------|----------|---------|----------|--------|
| GET | /login/complete | `?next=` | 303（`locale` の Cookie と、`safeReturnPath(next) ?? '/'` へ） | 会員でなければ 303 で `/login?error=session_missing` |

- `locale` の Cookie の属性は `preference-cookie.ts`（`setLocale` と同じ。1 年、Path=/、SameSite=Lax、HttpOnly なし、HTTPS なら Secure）
- `/api/me` の読み取りに失敗したら、言語を合わせずに戻り先へ移す（ログイン自体は済んでいる）

#### ChoiceHooks

| Field | Detail |
|-------|--------|
| Intent | ヘッダーと設定の画面の言語とテーマの切り替えを、同じ振る舞いと同じ値にする |
| Requirements | 7.1, 7.2, 7.3, 7.6, 7.7 |

**Contracts**: State [x]

##### State Management
```typescript
// apps/web/src/platform/locale-choice.ts
export type LocaleNotice = 'not-saved' | 'not-synced' | null;
export function useLocaleChoice(options: { isMember: boolean }): {
  current: Locale;                             // useLocale()（サーバが描いた言語）
  choose(locale: Locale): Promise<void>;
  notice: LocaleNotice;
};
// apps/web/src/platform/theme-choice.ts
export function useThemeChoice(initial: ThemePreference): { selected: ThemePreference; choose(theme: ThemePreference): void };
```
- 言語：従来の `LocaleSwitch` の手順（Cookie を書けるかの確認、`setLocale`、Cookie が残ったかの確認、残らなければ描き戻して `not-saved`）のあと、会員なら `PUT /api/me/locale` を呼ぶ。失敗しても画面の言語は保ち、`not-synced`（`toggle.lang.not-synced`）を出す（7.7）。未ログインなら API を呼ばない（7.6）
- テーマ：従来の `ThemeSwitch` の振る舞いをそのまま移す。Server Action の応答でページが描き直され、ヘッダーと設定の画面の両方が新しい `initial` を受け取って同じ値になる（7.3）
- `LocaleSwitch` と `ThemeSwitch` はフックを使う形に直し、見た目と振る舞いは変えない

#### Web の画面の部品（summary-only）

```typescript
// apps/web/src/features/auth-users/LoginRequiredNotice.tsx（後続の spec も使う）
export interface LoginRequiredNoticeProps {
  titleKey: MessageKey;                        // 画面の見出し（例：screen.settings.title）
  reasonKey: MessageKey;                       // 理由の 1 行（例：screen.settings.login-required）
  returnTo: string;                            // ログインのあとに戻る画面（例：/settings）
}

// apps/web/src/features/auth-users/LoginView.tsx
export type LoginResult = 'canceled' | 'failed' | null;   // error=access_denied → canceled、ほかの error → failed
export interface LoginViewProps {
  member: { displayName: string } | null;
  returnTo: string | null;
  result: LoginResult;
}

// apps/web/src/features/auth-users/SettingsView.tsx
export interface SettingsViewProps { member: MeView; theme: ThemePreference }
```

- **LoginView**（1.1、1.6–1.10、2.3）：見出し、案内（`screen.login.intro`）、結果の表示（`role="alert"`）、`GoogleSignInButton`、受け取る情報と受け取らない情報の一覧（メールアドレスの項目を足す）、プライバシーポリシーへのリンク。会員なら、ボタンの代わりに `screen.login.already` と、トップと設定へのリンク。`screen.login.mock-note` は使わず、辞書から消す。未ログインの帯は既存の `GuestNoticeBandContent` が `/login` で出さない
- **GoogleSignInButton**：押すと `POST /api/auth/sign-in/social` を `fetch` で呼び（`credentials: 'same-origin'`）、応答の `url` に `location.assign` で移る。呼び出しに失敗したら、失敗の表示（1.7）。押したあとは二重に押せないようにする
- **LoginRequiredNotice**（5.5、5.6）：見出しと、理由の 1 行と、`loginHref(returnTo)` へのリンク（`guest-notice.login`）。入力や操作は描かない
- **SettingsPage**（`app/settings/page.tsx`）：`getMember()` が null なら `LoginRequiredNotice`（`screen.settings.title`、`screen.settings.login-required`、`/settings`）。あれば `SettingsView`
- **SettingsView**（6.1、6.11、6.12）：区画を、プロフィール、表示、投稿の既定値、お知らせ、アカウントの順に置く。見出しは `screen.settings.*` と `notice.label`、`screen.settings.account`
- **SettingsForm**（6.4、6.7–6.10、8.1、8.5、8.7）：プロフィール、投稿の既定値、お知らせの 3 つの区画の入力を 1 つのフォームの状態に持ち、保存のボタンでだけ `PUT /api/me/settings` を呼ぶ（6.9）。保存の前に `checkDisplayName` で検査し、誤りなら保存せずに入力欄の近くに条件（`auth.display-name.invalid`、`aria-describedby`）を出す。成功で `status.saved` を `role="status"` で出し、`router.refresh()` でヘッダーの表示名を新しくする。失敗で入力を保ったまま `screen.settings.save-failed` を出す。表示（言語とテーマ）の区画は、DOM の順では間に置くが、フォームの状態には含めない
- **AppearanceSettings**（7.1–7.3）：言語とテーマのラジオのグループ（モック集と同じ）。`useLocaleChoice({ isMember: true })`、`useThemeChoice` を使う
- **PrecisionPicker**（8.3）：`fieldset` と `legend`（`location.label`）、`LOCATION_PRECISIONS` の順のラジオ、各項目の説明（`location.precision.{p}.description`、`aria-describedby`）。post-location-weather の投稿の画面と共有するかは、その spec の design で決める
- **AccountActions**（4.1、4.3、4.4、10.1、10.2、10.7、10.10）：ログアウトのボタン（`nav.logout`）は `POST /api/auth/sign-out` のあと `location.assign('/')`（全体を読み直して、ヘッダーと帯を未ログインにする。`locale` と `theme` の Cookie には触れない）。退会は、消えるもの（表示名、設定、すべての投稿とコメント）と元に戻せないことの説明、退会のボタン、確認の `<dialog>`（確認とキャンセル）。確認で `DELETE /api/me`、成功で `location.assign('/?account=withdrawn')`、失敗で `account.withdraw.failed` を出し、何も変えない
- **AccountNotice**（10.7）：`useSearchParams` で `account=withdrawn` のときだけ `account.withdrawn` を `role="status"` で出す。layout が `Suspense` の中に置く
- **SessionKeeper**（3.2）：会員のとき layout が置く。描画とページの移動のたびに `GET /api/me/session` を呼ぶ（失敗は無視する）。何も描かない

#### PrivacyContent
- `collected`：Google アカウントの識別子、表示名、会員ごとの設定（言語、投稿の既定値、お知らせ）。メールアドレス、プロフィールの画像、ほかの Google のサービスのデータは受け取らない
- `purpose`：本人の識別（投稿、コメント、通報、いいね）、表示名の表示、設定の反映
- `retention`：退会するまで保存し、退会したときに消去する。セッションは最後に使ってから 30 日（あと 1 時間以内）で終わる
- `cookies`：ログインの状態を保つ Cookie（`menehune.session_token`、HttpOnly、30 日と 1 時間）、言語とテーマの Cookie（1 年、個人の情報を含まない）
- 本文の文言は `privacy.{id}.body`（ja、en）。後続の spec は、自分の取得するものを同じキーの文に足す

## Data Models

### Domain Model
- **会員**（集約の根）：ID、表示名、言語、設定。Google のアカウント（sub）と 1 対 1 で結び付く。sub は会員の外に出さない
- **セッション**：会員に属し、端末ごとに 1 つ。期限を持つ
- **不変条件**：表示名は前後の空白なしの 1〜30 文字（コードポイント）。1 つの Google アカウントには、同時に 1 人の会員だけ。退会で会員、アカウント、セッションは同時に消える
- **役割**：保存しない。会員を読むたびに、sub と管理者の一覧から決める

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : has
    USERS ||--|| ACCOUNTS : signs_in_with
    USERS {
        uuid id
        text name
        text locale
        boolean default_guest_visible
        text default_location_precision
        boolean reply_notices
    }
    ACCOUNTS {
        uuid id
        uuid user_id
        text provider_id
        text account_id
    }
    SESSIONS {
        uuid id
        uuid user_id
        text token
        timestamptz expires_at
    }
```

### Physical Data Model
すべて PostgreSQL の schema `public`。時刻は `timestamptz`。

**users**
| 列 | 型 | 制約 | 説明 |
|---|---|---|---|
| id | uuid | PK、default gen_random_uuid() | DB が作る。Better Auth 1.7.29 は、pg のアダプタで `generateId: 'uuid'` のとき id を渡さず、DB の既定値に任せる（ほかの 3 つの表の id も同じ） |
| name | text | not null | 表示名（6.3 の検査は API。一意にしない：6.6） |
| email | text | not null、unique | 仮の値 `{UUID}@member.invalid`。Better Auth が必須にするため。表示も利用もしない |
| email_verified | boolean | not null、default false | 常に false |
| image | text | null | 常に null |
| locale | text | not null、default 'ja'、check in ('ja','en') | 言語（7.1、7.5） |
| default_guest_visible | boolean | not null、default true | 8.2 |
| default_location_precision | text | not null、default 'municipality'、check in 5 つの値 | 8.4 |
| reply_notices | boolean | not null、default true | 8.6 |
| created_at、updated_at | timestamptz | not null、default now() | |

**accounts**
| 列 | 型 | 制約 | 説明 |
|---|---|---|---|
| id | uuid | PK、default gen_random_uuid() | |
| user_id | uuid | not null、FK users.id ON DELETE CASCADE、index | |
| provider_id | text | not null | 'google' |
| account_id | text | not null | Google の sub |
| access_token、refresh_token、id_token、scope、password | text | null | 常に null（Better Auth の表の形に合わせて列だけ持つ） |
| access_token_expires_at、refresh_token_expires_at | timestamptz | null | 常に null |
| created_at、updated_at | timestamptz | not null | |
| — | — | unique (provider_id, account_id) | 1 つの Google アカウントに 1 人の会員 |

**sessions**
| 列 | 型 | 制約 | 説明 |
|---|---|---|---|
| id | uuid | PK、default gen_random_uuid() | |
| token | text | not null、unique | Cookie の署名された値の本体 |
| user_id | uuid | not null、FK users.id ON DELETE CASCADE、index | |
| expires_at | timestamptz | not null | |
| ip_address、user_agent | text | null | 常に null |
| created_at、updated_at | timestamptz | not null | |

**verifications**（OAuth の state などの一時の値。Better Auth が使う）
| 列 | 型 | 制約 |
|---|---|---|
| id | uuid | PK、default gen_random_uuid() |
| identifier | text | not null、index |
| value | text | not null |
| expires_at | timestamptz | not null |
| created_at、updated_at | timestamptz | not null |

- 列の名前は snake_case、Drizzle の定義のプロパティは camelCase（Better Auth のフィールド名）。Drizzle の定義の型と制約は、上の表と Better Auth の期待するフィールドの両方に合わせる
- 期限切れのセッションと検証の行は、Better Auth が読むときに消す。定期の掃除は本 spec では作らない（件数が少ない。必要になったら運用で足す）

### Data Contracts & Integration
- 会員の窓口の入力は zod で検証する。`displayName` は文字列（上限は検査の前に 200 文字で切って過大な入力を拒む）、`defaultLocationPrecision` は `LOCATION_PRECISIONS` の列挙、`locale` は `LOCALES` の列挙
- `MeView` と `Member` は sub、メール、セッションのトークンを含まない（2.6、3.4）

## Error Handling

### Error Strategy
- API は既存のエラーの形（`ApiErrorBody`）で答える。新しいエラーのコードは足さない
- Web のサーバの描画では、ヘッダーと帯は `withFallback` で未ログインに落とす（5.7）。会員の画面（設定）の読み取りの失敗は `error.tsx` のエラーの画面にする

### Error Categories and Responses
| 場面 | 応答 | 画面 |
|---|---|---|
| 表示名の誤り | 400 `bad_request`、`fields.displayName = 'auth.display-name.invalid'` | 入力欄の近くに条件（6.4）。クライアントの検査で、ふつうは送る前に止まる |
| 未ログインの変更の要求 | 401 `unauthorized`、`error.login-required` | 設定の画面では起きない（画面を描かない）。後続の spec も同じ応答を使う |
| 一般の会員の管理者向けの要求 | 403 `forbidden`、`error.no-permission` | — |
| 他のサイトからの変更 | 403 `forbidden`、`error.no-permission`（自前の窓口）、Better Auth は 403 | — |
| Google での取り消し | `/login?error=access_denied` | `auth.login.canceled`（1.6） |
| Google での失敗、state の不一致など | `/login?error={code}` | `auth.login.failed` ともう一度試せること（1.7） |
| 設定の保存の失敗（通信、500） | — | 入力を保ち `screen.settings.save-failed`（6.10） |
| 言語の会員への保存の失敗 | — | 画面の言語は保ち `toggle.lang.not-synced`（7.7） |
| 退会の失敗 | 500、トランザクションは戻る | `account.withdraw.failed`、ログインのまま（10.9、10.10） |
| ログアウトの失敗 | — | `auth.logout.failed`、ログインのまま |

### Monitoring
- Better Auth のログは既存のロガーに渡し、ID トークン、Cookie の値、sub をログに出さない
- 会員の作成と退会は、会員の ID（uuid）だけを付けて `info` で記録する

## Testing Strategy

### Unit Tests
- `checkDisplayName`、`truncateDisplayName`：前後の空白、空、30 文字ちょうど、31 文字、絵文字と結合文字（コードポイントで数える）（6.3、6.5）
- `prepareNewUser`：入力にメールと画像があっても、メールは `{UUID}@member.invalid` で sub を含まず、画像は null（2.1、2.2）。`mapGoogleProfile`：同じ形を返す。`initialDisplayName`：名前を 30 文字に切る、名前がないとき ja は「ユーザ」、en は "User"（6.2）。`localeOfRequest`：Cookie、Accept-Language、既定の順（7.5）
- `safeReturnPath`：`//evil`、`/\evil`、`https://...`、制御文字、`/login` を拒み、`/settings?x=1` を通す（1.5、5.6）
- `sameOriginGuard`、`requireMember`、`requireAdmin`：Origin なし・他の origin・JSON の要求で 403、未ログインで 401、一般の会員で 403（3.5、9.5、9.6）
- API の環境変数：`NODE_ENV=production` で `AUTH_TEST_LOGIN=enabled` なら止まる、`BETTER_AUTH_SECRET` が短いと止まる

### Integration Tests（`*.int.test.ts`、Compose の DB）
- テスト専用のログインで初回のログイン：`users` の行の表示名、言語（要求の `locale` の Cookie）、既定値、仮のメール、画像なし。`accounts` のトークンと scope が null。`sessions` の IP と UA が null（1.3、2.1、2.2、6.2、7.5、8.2、8.4、8.6）
- 同じ sub で 2 回目のログイン：行が増えず、編集した表示名が保たれる（1.4）。2 つの端末のセッションが別の行になる（3.3）
- `GET /api/me`：sub もトークンも含まない。管理者の一覧の有無で `isAdmin` が変わる（2.6、9.2、9.3）
- `PUT /api/me/settings`：保存と前後の空白の除去、31 文字で 400、未ログインで 401、他の origin で 403、本人の行だけが変わる（6.3、6.5、6.8、9.5、9.7、3.5）
- `DELETE /api/me`：会員、アカウント、すべてのセッションが消える。投げる `WithdrawalStep` を入れると何も消えない。退会のあと同じ sub でログインすると新しい会員になる（10.3、10.6、10.8、10.9）
- 許可の一覧にない Better Auth の窓口（`/api/auth/get-session`、`/api/auth/update-user`）が 404（3.4、9.4）
- `GET /api/me/session`：`updateAge` を過ぎたセッションで、DB の期限と Set-Cookie の Max-Age が延びる。SSR 用の `GET /api/me` では延びない。期限切れのセッションは未ログイン（3.2、3.6）

### Component Tests（`*.test.tsx`、jsdom）
- LoginView：未ログインのボタンと一覧（メールの項目を含む）、`canceled`／`failed` の表示、会員の「すでにログイン」とリンク、モック用の注記がない（1.1、1.6–1.9、2.3）
- SettingsForm：保存を押すまで API を呼ばない、誤った表示名で送らず条件を出す、失敗で入力を保つ（6.4、6.9、6.10）
- AccountActions：確認の dialog でキャンセルすると API を呼ばない、失敗の表示（10.2、10.10）
- LocaleSwitch：会員のときだけ API を呼び、失敗で `toggle.lang.not-synced`（7.1、7.6、7.7）

### E2E（`e2e/auth-users.spec.ts`、テスト専用のログイン）
- ログインのボタンを押すと、Google への移動（遮断して URL を調べる）のスコープが `openid profile` で `email` を含まない（1.1、2.2）。`/login?error=access_denied` と `/login?error=state_mismatch` の表示（1.6、1.7）
- 未ログインで `/settings` を開くと、理由の 1 行とログインへの導線だけが出て、帯がある。ログインすると `/settings` に戻り、ヘッダーに表示名と設定、帯がない（5.1–5.6、1.5）
- 設定で表示名と既定値を保存し、再読み込みとほかのブラウザの文脈（同じ会員の 2 つ目のセッション）で同じ値。ヘッダーの表示名が変わる（6.8、6.9、3.3）
- ヘッダーで英語に切り替え、別の文脈でログインすると英語で表示される。設定の画面のラジオとヘッダーが同じ値（7.1、7.3、7.4）
- ログアウト：トップに移り、未ログインの表示。言語とテーマが保たれる。別の文脈のセッションは残る（4.2–4.4）
- 退会：確認をキャンセルすると何も起きない。確認するとトップに「退会しました」、すべての文脈で未ログイン。同じ sub で再ログインすると初期値の会員（10.2、10.6–10.8）
- 未ログインで閲覧の画面（トップ、暦、天文現象、星図、出典、プライバシーポリシー）が会員と同じ見出しで表示される。プライバシーポリシーの 4 章に本文、3 章は準備中（9.8、2.4、2.5）
- はみ出しの検査（360〜1920px、日英、ライトとダーク）に「ログイン」と「設定」の画面を加える

### 手動の確認（手順書に書く）
- 本物の Google のクライアントで、初回と 2 回目のログイン、Google の画面での取り消し、同意の画面に表示されるスコープ（名前と基本のプロフィールだけ）を確かめる。Better Auth の版を上げたときもやり直す

## Security Considerations
- **最小の取得**：スコープは `openid profile`。メールの仮の値は無作為で、本人と結び付かない。Google の名前は 30 文字に切って表示名にし、そのまま残す列はない。トークン、IP、User-Agent は保存しない
- **セッション**：Cookie は `menehune.session_token`、HttpOnly、SameSite=Lax、Path=/、HTTPS で Secure と `__Secure-` の接頭辞（`webOrigin` が https のとき）。セッションのトークンを返す窓口（`/get-session`）を通さない
- **CSRF**：Better Auth の Origin の検査と、自前の変更の窓口の `sameOriginGuard`。どちらも `TRUSTED_WEB_ORIGINS` を含む同じ一覧を使う。変更は GET で受けない
- **open redirect**：戻り先は `safeReturnPath` を通した相対パスだけ。Better Auth も `callbackURL` を `trustedOrigins` で検査する
- **テスト専用のログイン**：既定は無効。本番の `NODE_ENV` で有効にすると起動しない。許可の一覧でも、有効なときだけ通す
- **秘密**：`BETTER_AUTH_SECRET`、`GOOGLE_CLIENT_SECRET` は `.env` だけに置き、検査の誤りでも値を出さない（既存の `parseEnv`）

## Migration Strategy
- `0001_auth_users.sql` で 4 つの表を足す。既存のデータはないので、移行の手順はない
- 環境変数を足すので、既存の `.env` を `.env.example` に合わせて直す必要がある（手順書に書く）。足りなければ API は変数の名前を出して起動を止める

### 環境変数（API）
| 変数 | 必須 | 例（.env.example） | 説明 |
|---|---|---|---|
| `WEB_ORIGIN` | はい | `http://localhost:3000` | 公開の Web の origin。baseURL と OAuth のリダイレクト URI |
| `TRUSTED_WEB_ORIGINS` | いいえ | `http://web:3000` | 追加で許す origin（カンマ区切り。E2E のブラウザの origin） |
| `BETTER_AUTH_SECRET` | はい | ローカル用の 32 文字以上の値 | Cookie の署名など |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | はい | ローカル用の仮の値 | Google の OAuth のクライアント。仮の値でも起動はする（ログインは失敗する） |
| `ADMIN_GOOGLE_SUBS` | いいえ | 空 | 管理者の Google の sub（カンマ区切り） |
| `AUTH_TEST_LOGIN` | いいえ | `enabled` | `enabled` のときテスト専用のログインを開く。既定は `disabled` |
