# Design Document: posts-comments

## Overview
**Purpose**: 会員が、今日から先の日付に結び付けて記事を投稿し、投稿とコメントにツリー状のコメントで議論できるようにする。投稿ごとに、ログインしていない人に見せるか（公開範囲）を選べる。自分のコメントへの返信と、自分の投稿へのコメントは、サイト内のお知らせで知らせる。

**Users**:
- 未ログインの利用者は、全員に公開の投稿とそのコメントを読む。
- 会員は、投稿、編集、削除、コメント、返信をし、「自分の投稿」の画面で、自分の投稿とお知らせを見る。
- 運営者は、回数の制限と、削除した本文を残す期間で、サービスを守る。
- 後続の spec の開発者は、本 spec の投稿とコメントに、位置と天気（080）、一時非表示（090）、いいね（100）を足す。

**Impact**:
- DB に `posts`、`comments`、`notices` の 3 つの表を足す。API に `/api/posts*`、`/api/comments/*`、`/api/me/posts`、`/api/me/notices*` を足す。
- 準備中のページのトップ（`/`）と「自分の投稿」（`/my-posts`）を本物の画面にする。投稿の詳細、作成、編集の画面（`/posts/*`）を足し、日の詳細に「投稿」の列を足す。
- 差し込み口の `readUnreadCount` の中身を書き、060 の退会に `WithdrawalStep` を登録する。060 が書いたプライバシーポリシーと設定の文面を、本 spec の方針に合わせて書き直す。

### Goals
- 投稿の作成、編集、削除を、対象日と本文の規則とともに、Web と API の両方で同じ規則で行う（要件 1〜3）
- 公開範囲、削除済み、一時非表示による表示の判定を、1 つのモジュールに集める。一覧、件数、詳細、題名、お知らせが同じ判定を通る（要件 4、13）
- 投稿とコメントのツリーを、1 つの画面で読み書きできる（要件 5、7、8）
- 返信のお知らせを、ヘッダーと「自分の投稿」の画面で扱える（要件 9、10）
- 会員ごとの回数の制限、退会の処理、本文の保存の期間を、運営者の期待どおりに保つ（要件 11、12、14）

### Non-Goals
- 位置、地図、天気（080）、通報、異議申し立て、一時非表示にする操作、管理の画面（090）、いいね（100）
- コメントの編集、削除したものを元に戻すこと、本文の書式（Markdown など）、画像の添付
- トップの「今日の暦」と「今日と直近の天文現象」の節の中身
- サイトの外への通知、検索エンジン向けのサイトマップ、共有用のメタデータ（Open Graph）を新しく出すこと

## Boundary Commitments

### This Spec Owns
- **表とその構造の変更**：`posts`、`comments`、`notices`（`packages/db/src/schema/posts-comments.ts`、`0002_posts_comments.sql`）。一時非表示の印の列（`posts.hidden_at`、`comments.hidden_at`）も、本 spec の表に置く。
- **共有の規則**（`@menehune/shared` の `posts.ts`）：今日（JST）、対象日の範囲、本文の検査、上限の定数（件数、回数、保持の日数、ページの件数、字下げの段数）。
- **表示の判定**（`apps/api/src/posts/visibility.ts`）：公開範囲、削除済み、一時非表示から、閲覧者に見せてよいかを決める唯一の場所。
- **API**：投稿とコメントの窓口、自分の投稿とお知らせの窓口、会員ごとの回数の制限、コメントのツリーの組み立て、お知らせの作成と既読。
- **API の部品**：
  - 退会の手順 `postsWithdrawalStep`
  - 一時非表示の印を書く入口 `ModerationFlags`（090 が呼ぶ）
  - 定期的な処理 `MaintenanceJob`（お知らせの 90 日、削除した本文の 180 日）
- **Web**：
  - 画面：トップ、日の詳細の「投稿」の列、投稿の詳細、作成と編集、「自分の投稿」
  - 部品：ページ送り（`components/pager/`）、本文のリンク化
  - 差し込み口：`readUnreadCount` の中身
- **文言**：本 spec のキー（`post.*`、`comment.*`、`notice.*`、`screen.post-*`、`screen.my-posts.*`、`screen.top.*`）。060 のキーのうち、`privacy.retention.body`、`account.withdraw.description`、`screen.settings.reply-notices`、`screen.settings.reply-notices-hint` の文面。

### Out of Boundary
- 会員、セッション、役割、設定の保存、退会のトランザクション（060）。本 spec は `WithdrawalStep` を 1 つ登録するだけ。
- 一時非表示にする判断と操作、通報の数え方、管理の画面、異議申し立て、090 の通知（090）。本 spec は印の列と、その列を書く関数だけを持つ。
- 投稿の位置、地図、天気、作成と編集の画面の位置の入力欄（080）。
- いいね（100）。
- 共通レイアウト、ヘッダーの構成、`HeaderNotices` の見た目、言語とテーマ、エラーの形、IP ごとの利用回数の制限（020）。
- 暦、天文現象、日月の出没の表示（030、040）。トップでは、それらの節に準備中の表示を置くだけにする。
- 060 の設定の画面の部品と、受け取りの設定の保存。本 spec が変えるのは、受け取りの文言だけ。

### Allowed Dependencies
- `packages/shared` → どこにも依存しない（Intl だけを使う）。
- `packages/db` → `drizzle-orm` だけ。本 spec は、演算子（`sql`、`desc`、`asc`、`or`、`isNull`、`isNotNull`、`gt`、`gte`、`lt`、`inArray`、`count`）の書き出しを足す。
- `apps/api` → `@menehune/shared`、`@menehune/db`、060 の `http/member.ts` と `auth/members.ts` の型（`Member`、`MemberEnv`、`WithdrawalStep`）。新しい npm の依存はない。
- `apps/web` → `@menehune/shared`、`@menehune/i18n`、API の `AppType`（`import type`）、060 の `features/auth-users/index.ts`（`LoginRequiredNotice`）、030 と 040 の部品は使わない。新しい npm の依存はない。
- **依存の向き（API）**：`@menehune/shared` → `@menehune/db` → `posts/visibility.ts`、`posts/comment-tree.ts`（純粋）→ `posts/quota.ts` → `posts/post-store.ts`、`posts/notice-store.ts` → `posts/withdrawal.ts`、`posts/moderation-flags.ts`、`posts/maintenance.ts` → `routes/posts-comments.ts` → `app.ts`、`server.ts`。逆向きは禁止する（`posts/` は `routes/` と `http/errors.ts` を読まない。窓口がストアの結果を `ApiError` に写す）。
- **依存の向き（Web）**：`platform/` → `components/pager/` → `features/posts-comments/` → `app/`。`components/shell/` は `features/posts-comments/` を読まない（ヘッダーの件数は `platform/notices.ts` を通す）。

### Revalidation Triggers
- `visibility.ts` の判定の規則、`posts.hidden_at` と `comments.hidden_at` の意味、`ModerationFlags` の形の変更 → moderation-reports（090）
- `posts` の id の型（uuid）、削除の方針（論理削除、物理削除しない）、`PostView` と `PostSummary` の形の変更 → post-location-weather（080）、reactions-likes（100）、moderation-reports（090）
- 作成と編集の画面（`PostForm`）と詳細の画面（`PostDetailView`）の構成の変更 → 080（位置の入力と表示を足す）、100（いいねを足す）、090（通報の導線を足す）
- `DELETED_CONTENT_RETENTION_DAYS` と `NOTICE_RETENTION_DAYS` の変更 → プライバシーポリシーの文面、090 の通報への対応
- API を 2 台以上にすること → `MaintenanceJob`（1 台だけが動くようにする）と、IP ごとの利用回数の制限（020）
- `notices.ts` の `readUnreadCount` の意味（件数に含めるもの）の変更 → 090 が自分の通知を件数に足すとき
- 060 の `WithdrawalStep` の形、退会のトランザクションの範囲、`users.reply_notices` と `users.default_guest_visible` の意味の変更 → 本 spec の退会とお知らせと作成の画面

## Architecture

### Existing Architecture Analysis
- **API のルート**：API は `routes/{spec}.ts` のルートを `.route()` のチェーンでつなぎ、`AppType` を Web に型として渡す。入力は `@hono/zod-validator` と `validationHook` で検査し、誤りは `ApiError` で共通の形にする。
- **060 の会員の部品**：`memberMiddleware`、`requireMember`（401）、`sameOriginGuard`（403）を、自分のルートで `use` する。退会は `MemberStore.withdraw` が、1 つのトランザクションで `withdrawalSteps` を呼んでから `users` の行を消す。`server.ts` の `withdrawalSteps` は、いまは空の配列。
- **IP ごとの利用回数の制限**：メモリーに数える（`http/rate-limit.ts`）。会員ごとの制限はない。
- **Web の読み取り**：サーバの描画では `getServerApiClient()` が Cookie を API に渡す。ブラウザからは `getBrowserApiClient()` を使う。会員は `getMember()`（React の `cache`、2 秒で打ち切り）で読む。
- **差し込み口**：`platform/notices.ts` の `readUnreadCount(viewer)` は、いまは常に null を返す。`HeaderNotices` は、null なら何も出さず、0 なら「お知らせ」と出す。
- **日の詳細**：暦と日月の出没を 1 つの section にまとめてあり、投稿の列を足せる。
- **準備中のページ**：トップと「自分の投稿」は、`PendingPage` のまま。
- **使える文言**：投稿とお知らせの文言は、モック集から 68 のキーが移っている。

### Architecture Pattern & Boundary Map

```mermaid
graph TB
    subgraph Web
        Pages[top day detail edit my posts pages]
        Features[posts comments features]
        Pager[pager]
        NoticeSeam[notices seam]
        Header[shell header]
    end
    subgraph Api
        Route[posts comments route]
        MemberMw[member middleware]
        Stores[post store and notice store]
        Quota[member quota]
        Visibility[visibility]
        Tree[comment tree]
        Withdrawal[withdrawal step]
        Flags[moderation flags]
        Job[maintenance job]
    end
    Shared[shared post rules]
    Db[(PostgreSQL)]
    Members[member store 060]
    Moderation[moderation reports 090]

    Pages --> Features
    Features --> Pager
    Features --> Route
    Header --> NoticeSeam
    NoticeSeam --> Route
    Route --> MemberMw
    Route --> Stores
    Stores --> Quota
    Stores --> Visibility
    Stores --> Tree
    Stores --> Db
    Members --> Withdrawal
    Withdrawal --> Db
    Moderation --> Flags
    Flags --> Db
    Job --> Db
    Features --> Shared
    Route --> Shared
```

**Architecture Integration**:
- **選んだ形**：表示の判定を `visibility.ts` に集める。そのうえで、読み書きをストア（`PostStore`、`NoticeStore`）に、HTTP を窓口（`routes/posts-comments.ts`）に分ける。060 の `members.ts` と `auth-users.ts` の分け方と同じ。
- **境界**：
  - 表示の判定：`visibility.ts`
  - ツリー：`comment-tree.ts`
  - 回数：`quota.ts`
  - 読み書き：`post-store.ts`、`notice-store.ts`
  - 下流の入口：`moderation-flags.ts`
  - 060 の入口：`withdrawal.ts`
  - 保守：`maintenance.ts`
  - 画面：`features/posts-comments/`
- **残した既存の形**：`.route()` のチェーン、`ApiError` とエラーの形、`validationHook`、`sameOriginGuard`、`requireMember`、`getServerApiClient`、`withFallback`、`features/{spec}/`、`LoginRequiredNotice`。
- **steering に沿うこと**：
  - 可視性を 1 か所に集める（structure.md）。
  - 090 は印を書くだけにする。
  - 依存の版を固定する（新しい依存はない）。
  - API は drizzle-orm を直接持たない。
  - コメントは日本語で書く。

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| Web | Next.js 16、React 19（既存） | 画面、サーバの描画、`generateMetadata`、クライアントの部品 | 変更なし |
| API | Hono 4.13、zod 4、@hono/zod-validator 0.9.1（既存） | 窓口、入力の検証 | 変更なし |
| DB | PostgreSQL 18、Drizzle ORM 0.45.4（既存） | 3 つの表、部分の索引、advisory lock | 構造の変更は `pnpm db:generate` |
| 共有 | `@menehune/shared`（既存） | 投稿の規則と定数 | 依存は増やさない |
| リンク化 | 自前（`linkify.ts`） | http と https の URL をリンクにする | linkify-it は採らない。6.1.0 に DoS があり、修正された版は公開されたばかりのため（research.md） |

## File Structure Plan

### Directory Structure
```
packages/
├── shared/src/
│   └── posts.ts                         # PostRules：今日（JST）、対象日の範囲、本文の検査、上限と日数と件数の定数
├── db/
│   ├── src/schema/posts-comments.ts     # PostsSchema：posts、comments、notices の表
│   └── migrations/0002_posts_comments.sql（と meta）  # pnpm db:generate で作る
└── i18n/messages/{ja,en}.json           # 本 spec の文言を足し、モックだけのキーを外し、060 の 4 つの文面を書き直す

apps/api/src/
├── posts/
│   ├── visibility.ts                    # Visibility：閲覧者ごとの SQL の条件と、行の状態の分類
│   ├── comment-tree.ts                  # CommentTree：コメントの行から、見せてよい形の木を作る（純粋）
│   ├── quota.ts                         # MemberQuota：会員ごとの 1 時間の作成の回数（advisory lock と行の数）
│   ├── post-store.ts                    # PostStore：投稿とコメントの読み書き、自分の投稿の一覧
│   ├── notice-store.ts                  # NoticeStore：お知らせの作成、一覧、件数、既読
│   ├── withdrawal.ts                    # postsWithdrawalStep：退会した会員の投稿、コメント、お知らせの処理
│   ├── moderation-flags.ts              # ModerationFlags：一時非表示の印を書く入口（090 が呼ぶ）
│   └── maintenance.ts                   # MaintenanceJob：90 日を過ぎたお知らせと、180 日を過ぎた削除済みの本文を消す
└── routes/
    ├── posts-comments-schemas.ts        # 窓口の入力の zod スキーマ
    └── posts-comments.ts                # PostsCommentsRoute：/posts*、/comments/*、/me/posts、/me/notices*

apps/web/src/
├── components/pager/
│   ├── Pager.tsx                        # Pager：範囲の文字、前へ、次へ、ページ番号
│   ├── Pager.module.css
│   └── use-paged-list.ts                # usePagedList：1 ページ目はサーバの値、以降はブラウザで読む。見出しにフォーカス
├── app/
│   ├── page.tsx                         # トップ（準備中から置き換える）
│   ├── page.module.css                  # トップの 2 列の配置
│   ├── posts/new/page.tsx               # 投稿の作成
│   ├── posts/[id]/page.tsx              # 投稿の詳細（generateMetadata を含む）
│   ├── posts/[id]/edit/page.tsx         # 投稿の編集
│   └── my-posts/page.tsx                # 自分の投稿（準備中から置き換える）
└── features/posts-comments/
    ├── load.ts                          # PostsLoaders：サーバの描画での読み取り（cache で包む）
    ├── client-api.ts                    # PostsClient：ブラウザからの作成、編集、削除、既読の呼び出しと結果の写像
    ├── linkify.ts                       # linkifyText：本文を文字と URL の並びに分ける（純粋）
    ├── PostBody.tsx                     # 本文を改行を保って描き、URL を外部へのリンクにする
    ├── PostCard.tsx                     # 一覧の 1 件（トップと日の詳細）
    ├── RecentPosts.tsx                  # トップの「新しい投稿」の節
    ├── DayPosts.tsx                     # 日の詳細の「投稿」の列（ページ送り、投稿するの導線）
    ├── PostDetailView.tsx               # 詳細の本体（状態ごとの表示、投稿の内容、コメントの節）
    ├── PostOwnerActions.tsx             # 投稿者の編集の導線と削除（確かめの表示）
    ├── PostForm.tsx                     # 作成と編集のフォーム（対象日、本文、公開範囲）
    ├── CommentSection.tsx               # コメントの節（入力欄、ツリー、上限の表示）
    ├── CommentTreeView.tsx              # コメントの木を描く（字下げ、返信先、削除されたコメント）
    ├── CommentForm.tsx                  # コメントと返信の入力
    ├── CommentFocus.tsx                 # #comment-{id} への移動、フォーカス、目立たせる印
    ├── ConfirmDialog.tsx                # 削除の確かめの表示（投稿とコメントで使う）
    ├── MyPostsView.tsx                  # 自分の投稿の画面の 2 列（投稿の一覧、お知らせ）
    ├── MyPostList.tsx                   # 自分の投稿の一覧（状態、アイコン、件数、ページ送り）
    ├── VisibilityIcon.tsx               # 公開範囲のアイコン（地球、錠前）と凡例
    ├── NoticeSection.tsx                # お知らせの節（すべて既読、受け取りがオフの表示、ページ送り）
    ├── NoticeItem.tsx                   # お知らせの 1 件と「返信を見る」
    └── *.module.css                     # 部品ごとの見た目（トークンだけ）

e2e/
└── posts-comments.spec.ts               # 投稿、公開範囲、コメントのツリー、お知らせ、削除、退会
```

テストのファイルは、規約どおりテストするファイルの隣に置く（`*.test.ts`、`*.test.tsx`、`*.int.test.ts`）。

### Modified Files
- `packages/shared/src/index.ts` — `posts.ts` を書き出す
- `packages/db/src/schema/index.ts` — `export * from './posts-comments'`
- `packages/db/src/index.ts` — 表（`posts`、`comments`、`notices`）と、演算子（`sql`、`desc`、`asc`、`or`、`isNull`、`isNotNull`、`gt`、`gte`、`lt`、`inArray`、`count`）を書き出す
- `apps/api/src/app.ts` — `.route('/', postsCommentsRoute(deps))` をチェーンに足す
- `apps/api/src/server.ts` — `withdrawalSteps` に `postsWithdrawalStep` を入れ、`MaintenanceJob` を始め、終わるときに止める
- `apps/web/src/app/calendar/[date]/page.tsx` — 投稿の列（`DayPosts`）を足し、960px 以上で暦と出没を左の狭い列、投稿を右の広い列にする
- `apps/web/src/platform/notices.ts` — `readUnreadCount` の中身を書く（受け取りがオフなら null。件数を読めなければ 0）
- `apps/web/src/content/privacy.ts` — 変更なし（`retention` の `bodyKey` の文面だけが変わる）。保持の日数と文面が合うかのテストを足す
- `packages/i18n/scripts/import-mock-messages.test.ts` — 本 spec のキーを `LATER_SPEC_KEYS`、`LATER_SPEC_CHANGED_KEYS`、`LATER_SPEC_REMOVED_KEYS` に足す
- `apps/web/src/components/shell/Pages.test.tsx`、`e2e/layout.spec.ts`、`e2e/overflow.spec.ts` — トップと「自分の投稿」が準備中でなくなったことに合わせ、新しい画面をはみ出しの検査に足す
- `docs/development.md` — 投稿の窓口、定期的な処理、保持の日数
- `.kiro/steering/tech.md`、`structure.md` — 投稿の表示の判定の置き場所、定期的な処理、お知らせを共有しない決定（完了のときに直す）

## System Flows

### 投稿の詳細を開く（4.1–4.8、5.1–5.8、7.10、13.1、13.2）
```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Web post page
    participant A as Api posts route
    participant S as Post store
    participant V as Visibility
    B->>W: GET posts id
    W->>A: GET api posts id with cookie
    A->>S: readDetail id viewer
    S->>V: classify post row for viewer
    alt visible
        S->>S: load comments and build tree
        A-->>W: status visible post comments
        W-->>B: title with author and date, post, comments
    else members only or hidden or deleted
        A-->>W: status only without body author date
        W-->>B: generic title and status message
    else missing
        A-->>W: 404
        W-->>B: not found page
    end
```
- `generateMetadata` とページの本体は、同じ `loadPostDetail(id)`（`cache`）を使う。題名に表示名と対象日を入れるのは `visible` のときだけ（5.7、4.5）。

### コメントを送る（7.5、7.11、7.13、10.1–10.5、11.2）
```mermaid
sequenceDiagram
    participant B as Browser
    participant A as Api posts route
    participant S as Post store
    participant Q as Quota
    participant N as Notice store
    participant D as Db
    B->>A: POST api posts id comments
    A->>S: addComment member post parent body
    S->>D: begin and lock post row
    S->>Q: check comment quota for member
    Q-->>S: ok or limited
    S->>D: check post visible and parent alive and count below 500
    S->>D: insert comment
    S->>N: createFor comment
    N->>D: insert notice when recipient accepts
    S->>D: commit
    A-->>B: 201 comment id
```
- 回数の上限は 429、投稿の状態とコメントの上限は 409、返信先が別の投稿や削除済みなら 409 で返す。どれも書き込まずにロールバックする。
- お知らせは同じトランザクションで作る。お知らせの作成が失敗すれば、コメントも保存しない（コメントだけが残って、お知らせが抜けることを防ぐ）。

### 退会（12.1–12.6）
- 060 の `MemberStore.withdraw` が、トランザクションの中で `postsWithdrawalStep(tx, memberId)` を呼ぶ。
- 手順は次の 3 つ：
  1. 会員の削除済みでない投稿とコメントに、`deleted_at = now()` と `deletion_reason = 'withdrawal'` を付ける。
  2. 会員のコメントについてのお知らせを消す。
  3. 会員あてのお知らせは、`users` の行の削除の CASCADE で消える。
- そのあとで `users` の行が消え、`posts.author_id` と `comments.author_id` は `ON DELETE SET NULL` で null になる（12.5）。
- どれかが失敗すれば、060 のトランザクション全体が戻る（12.6）。

### 定期的な処理（3.7、10.14、12.4）
- `MaintenanceJob` は、API の起動の 1 分後と、その後 1 時間ごとに動く。どの処理も、何度動いても同じ結果になる（冪等）。
  1. `notices` のうち、作ってから 90 日を過ぎた行を消す。
  2. 削除から 180 日を過ぎた投稿とコメントの本文（`body`）を null にする。削除済みの投稿の下のコメントも、投稿の削除から 180 日を過ぎたら null にする。
- 一覧と件数は、読み取りの条件でも 90 日を過ぎたお知らせを除く。処理が遅れても、表示は変わらない。

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1, 1.2, 1.3, 1.5, 1.12 | 作成の画面と初期値 | PostForm、`app/posts/new`、PostRules | `GET /api/me`（060）、`targetDateRange` | — |
| 1.4, 1.6, 1.7, 1.8, 1.9, 1.10 | 作成の規則と保存 | PostRules、PostStore、PostsCommentsRoute、PostForm、PostsClient | `POST /api/posts` | — |
| 1.11 | 未ログインの作成の画面 | `app/posts/new`、LoginRequiredNotice（060） | — | — |
| 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8 | 編集 | PostStore、PostsCommentsRoute、PostForm、PostOwnerActions、MyPostList、`app/posts/[id]/edit` | `PUT /api/posts/{id}` | — |
| 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8, 3.9 | 投稿の削除 | PostStore、Visibility、PostOwnerActions、ConfirmDialog、PostDetailView | `DELETE /api/posts/{id}` | 詳細を開く |
| 3.7 | 削除した本文の保存と消去 | MaintenanceJob、PostRules | `DELETED_CONTENT_RETENTION_DAYS` | 定期的な処理 |
| 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8 | 公開範囲と閲覧 | Visibility、PostStore、PostDetailView、`app/posts/[id]`、PostsLoaders | `GET /api/posts/{id}`、`GET /api/posts/recent`、`GET /api/posts?date=` | 詳細を開く |
| 5.1, 5.2, 5.5, 5.6, 5.7, 5.8 | 詳細の画面 | PostDetailView、`app/posts/[id]`、PostsLoaders | `GET /api/posts/{id}` | 詳細を開く |
| 5.3, 5.4 | 本文の表示 | linkifyText、PostBody | — | — |
| 6.1, 6.10, 6.11, 6.12 | トップ | `app/page.tsx`、RecentPosts、PostCard | `GET /api/posts/recent` | — |
| 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9 | 日の詳細の投稿 | DayPosts、PostCard、Pager、usePagedList、PostRules | `GET /api/posts?date=&page=` | — |
| 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.11, 7.12, 7.13, 7.14 | コメントの送信 | CommentSection、CommentForm、PostStore、MemberQuota、PostsClient | `POST /api/posts/{id}/comments` | コメントを送る |
| 7.7, 7.8, 7.9, 7.10 | ツリーの表示 | CommentTree、CommentTreeView、PostBody | `CommentNode` | 詳細を開く |
| 7.15 | コメントの位置 | CommentFocus、CommentTreeView | `#comment-{id}` | — |
| 8.1, 8.2, 8.3, 8.4, 8.8 | コメントの削除 | PostStore、CommentTreeView、ConfirmDialog、PostsClient | `DELETE /api/comments/{id}` | — |
| 8.5, 8.6, 8.7 | 削除されたコメントの表示 | CommentTree、CommentTreeView | `CommentNode` | — |
| 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12, 9.13 | 自分の投稿 | MyPostsView、MyPostList、VisibilityIcon、Pager、usePagedList、PostStore、`app/my-posts` | `GET /api/me/posts?page=` | — |
| 10.1, 10.2, 10.3, 10.4, 10.5 | お知らせの作成 | NoticeStore、PostStore | `notices` の一意の制約 | コメントを送る |
| 10.6, 10.7, 10.19 | ヘッダーの件数 | NoticesSeam、HeaderNotices（020） | `GET /api/me/notices/unread` | — |
| 10.8, 10.9, 10.10, 10.11, 10.12, 10.13, 10.16, 10.17, 10.18 | お知らせの一覧と既読 | NoticeSection、NoticeItem、NoticeStore、PostsClient、Pager | `GET /api/me/notices`、`POST /api/me/notices/{id}/read`、`POST /api/me/notices/read-all` | — |
| 10.14, 10.15 | お知らせの保持と除外 | NoticeStore、Visibility、MaintenanceJob | `NOTICE_RETENTION_DAYS` | 定期的な処理 |
| 11.1, 11.2, 11.3, 11.4, 11.5 | 回数の制限 | MemberQuota、PostStore、PostForm、CommentForm | 429 `rate_limited` | コメントを送る |
| 12.1, 12.2, 12.3, 12.5, 12.6 | 退会 | postsWithdrawalStep、CommentTree | `WithdrawalStep`（060） | 退会 |
| 12.4 | 退会した本文の保存と消去 | MaintenanceJob | `DELETED_CONTENT_RETENTION_DAYS` | 定期的な処理 |
| 13.1, 13.2, 13.3, 13.4, 13.5, 13.6 | 一時非表示 | Visibility、CommentTree、ModerationFlags、PostStore、PostDetailView | `setPostHidden`、`setCommentHidden` | 詳細を開く |
| 14.1, 14.2, 14.3, 14.4 | 060 の文面の書き直し | i18n の辞書、`content/privacy.ts` のテスト | `privacy.retention.body` など | — |
| 14.5, 14.6 | 文言と入力の誤り | i18n の辞書、PostForm、CommentForm | `aria-invalid`、`aria-describedby` | — |

## Components and Interfaces

| Component | Domain/Layer | Intent | Req Coverage | Key Dependencies (P0/P1) | Contracts |
|-----------|--------------|--------|--------------|--------------------------|-----------|
| PostRules | shared | 今日、対象日、本文、上限の規則 | 1.3–1.6, 2.3–2.5, 3.7, 6.5, 6.6, 7.3, 7.8, 7.11, 10.14, 11.1, 11.2, 12.4 | なし | Service |
| PostsSchema | db | 3 つの表と制約 | 1.8, 2.6, 3.3, 7.5, 10.4, 12.5, 13.1 | drizzle-orm (P0) | State |
| Visibility | api | 閲覧者ごとの表示の判定 | 3.3–3.5, 4.1–4.7, 6.6, 9.2, 10.15, 13.1–13.5 | PostsSchema (P0) | Service |
| CommentTree | api | 見せてよい形のコメントの木 | 7.7–7.10, 8.5–8.7, 12.2, 13.4 | Visibility (P0) | Service |
| MemberQuota | api | 会員ごとの 1 時間の回数 | 11.1–11.3, 11.5 | PostsSchema (P0) | Service |
| PostStore | api | 投稿とコメントの読み書き | 1.4–1.10, 2.2–2.7, 3.3–3.8, 4.*, 6.1–6.4, 7.2–7.13, 8.2–8.8, 9.2, 9.5, 9.8, 13.3, 13.6 | Visibility, CommentTree, MemberQuota, NoticeStore (P0) | Service |
| NoticeStore | api | お知らせの作成、一覧、件数、既読 | 10.1–10.5, 10.8–10.15 | Visibility (P0) | Service |
| postsWithdrawalStep | api | 退会のときの処理 | 12.1–12.3, 12.5, 12.6 | WithdrawalStep 060 (P0) | Service |
| ModerationFlags | api | 一時非表示の印を書く入口 | 13.1–13.5 | PostsSchema (P0) | Service |
| MaintenanceJob | api | 保持の期間を過ぎたものを消す | 3.7, 10.14, 12.4 | PostRules (P0) | Batch |
| PostsCommentsRoute | api | 窓口 | 1–13 の API の部分 | PostStore, NoticeStore, MemberHttp 060 (P0) | API |
| PostsLoaders | web | サーバの描画での読み取り | 4.5, 5.7, 6.9, 9.11, 10.18 | ApiClient (P0) | Service |
| PostsClient | web | ブラウザからの変更と結果の写像 | 1.7, 1.10, 2.8, 3.9, 7.4, 7.14, 10.10, 10.12, 11.4 | ApiClient (P0) | Service |
| linkifyText | web | 本文のリンク化 | 5.3, 5.4, 7.9 | なし | Service |
| Pager, usePagedList | web | ページ送り | 6.3, 9.3, 9.4 | ApiClient (P1) | State |
| NoticesSeam | web | ヘッダーの未読の件数 | 10.6, 10.7, 10.19 | getMember 060 (P0) | Service |
| 画面の部品 | web | 下の summary-only の表 | 1–14 の画面の部分 | PostsLoaders, PostsClient (P0) | — |

### shared

#### PostRules

| Field | Detail |
|-------|--------|
| Intent | Web と API が同じ規則で、今日、対象日、本文を扱う |
| Requirements | 1.3, 1.4, 1.5, 1.6, 2.3, 2.4, 2.5, 3.7, 6.5, 6.6, 7.3, 7.8, 7.11, 10.14, 11.1, 11.2, 12.4 |

**Responsibilities & Constraints**
- 純粋な関数と定数だけを持つ。Intl の `DateTimeFormat`（`Asia/Tokyo`）だけを使い、ほかに依存しない
- 文字数は、表示名と同じくコードポイントで数える（`checkDisplayName` と同じ）

**Contracts**: Service [x]

##### Service Interface
```typescript
/** YYYY-MM-DD（JST の日付） */
export type IsoDate = string;

export const POST_BODY_MAX_LENGTH = 10_000;
export const COMMENT_BODY_MAX_LENGTH = 2_000;
export const MAX_COMMENTS_PER_POST = 500;
export const POSTS_PER_HOUR = 10;
export const COMMENTS_PER_HOUR = 60;
export const NOTICE_RETENTION_DAYS = 90;
export const DELETED_CONTENT_RETENTION_DAYS = 180;
export const LIST_PAGE_SIZE = 30;
export const RECENT_POSTS_LIMIT = 10;
/** この段までは字下げし、これより深い段は字下げせずに返信先を示す（7.8） */
export const COMMENT_INDENT_MAX_DEPTH = 6;

export function todayInJst(now: Date): IsoDate;
/** 今日から翌年の 12 月 31 日まで（1.4） */
export function targetDateRange(today: IsoDate): { from: IsoDate; to: IsoDate };
/** 実在する YYYY-MM-DD で、範囲の中か */
export function isAllowedTargetDate(date: string, today: IsoDate): boolean;

export type BodyCheck = { ok: true; value: string } | { ok: false; reason: 'empty' | 'too-long' };
export function checkPostBody(raw: string): BodyCheck;    // 前後の空白を除いて 1〜10,000（1.6）
export function checkCommentBody(raw: string): BodyCheck; // 前後の空白を除いて 1〜2,000（7.3）
```
- 事後条件：`ok: true` の `value` は前後の空白を除いた値で、そのまま保存する（1.8、7.5）
- 不変条件：`targetDateRange(t).from === t`。`to` は `t` の年の翌年の `-12-31`

### db

#### PostsSchema

| Field | Detail |
|-------|--------|
| Intent | 投稿、コメント、お知らせの表と、整合性の制約 |
| Requirements | 1.8, 2.6, 3.3, 7.5, 10.4, 12.5, 13.1 |

**Contracts**: State [x]

##### State Management
- 状態のモデル：投稿とコメントは「公開中」から「削除済み」へ一方向にだけ移る（元に戻さない。3.6）。一時非表示の印（`hidden_at`）は、削除と独立に付いたり外れたりする（13.5）。
- 永続化：論理削除（`deleted_at`、`deletion_reason`）。本文は保持の期間を過ぎたら null にする（行は残し、ツリーの形を保つ）。
- 同時の更新：コメントの作成は、投稿の行を `FOR UPDATE` で取ってから数える。作成の回数は、会員ごとの advisory lock で数える。
- 詳しい列は、下の Physical Data Model に書く。

### api

#### Visibility

| Field | Detail |
|-------|--------|
| Intent | 閲覧者に投稿とコメントを見せてよいかを決める唯一の場所 |
| Requirements | 3.3, 3.4, 3.5, 4.1, 4.2, 4.3, 4.5, 4.6, 4.7, 6.6, 9.2, 10.15, 13.1, 13.2, 13.4, 13.5 |

**Responsibilities & Constraints**
- 同じ規則を、2 つの形で持つ。どちらも同じ fixture のテストで確かめる。
  - SQL の条件：一覧と件数に使う。
  - 行の分類：詳細と、個別の判定に使う。
- 規則：
  - 削除済み → だれにも見せない。
  - 一時非表示 → 投稿者にだけ見せる。
  - 会員だけに公開 → 会員にだけ見せる。
- 投稿者本人の一覧（自分の投稿）は、この判定を通さずに、本人の行をすべて返す。状態の文字は、`postStatus` で付ける。

**Dependencies**
- Outbound: PostsSchema — 列（P0）
- Inbound: PostStore、NoticeStore、CommentTree（P0）

**Contracts**: Service [x]

##### Service Interface
```typescript
import type { SQL } from '@menehune/db';

export type Viewer = { kind: 'guest' } | { kind: 'member'; memberId: string };

export interface PostVisibilityRow {
  authorId: string | null;
  guestVisible: boolean;
  deletedAt: Date | null;
  hiddenAt: Date | null;
}

/** 詳細で返す状態。visible 以外では本文、投稿者、対象日、コメントを返さない（4.5） */
export type PostAccess = 'visible' | 'members-only' | 'hidden' | 'deleted';

export function classifyPost(row: PostVisibilityRow, viewer: Viewer): PostAccess;
/** 一覧と件数の WHERE に使う（削除済み、他人の一時非表示、未ログインへの会員だけに公開を除く） */
export function visiblePostsCondition(viewer: Viewer): SQL;
/** 自分の投稿の一覧の状態の文字（9.5、9.7） */
export type PostStatus = 'public' | 'members-only' | 'hidden' | 'deleted';
export function postStatus(row: PostVisibilityRow): PostStatus;
/** コメントの本文と書いた人を見せてよいか（削除済みと一時非表示は見せない。8.4、13.4） */
export function isCommentShown(row: { deletedAt: Date | null; hiddenAt: Date | null }): boolean;
```
- `classifyPost` の優先の順：`deleted` → 一時非表示で投稿者でなければ `hidden` → 未ログインで会員だけに公開なら `members-only` → `visible`。
- 一時非表示の自分の投稿は `visible` を返す。詳細の応答の `hiddenForOthers: true` で、その旨を示す（13.2）。

#### CommentTree

| Field | Detail |
|-------|--------|
| Intent | 1 つの投稿のコメントの行（500 件まで）から、見せてよい形の木を作る |
| Requirements | 7.7, 7.8, 7.9, 7.10, 8.5, 8.6, 8.7, 12.2, 13.4 |

**Responsibilities & Constraints**
- 純粋な関数。DB を読まない。
- 同じ親の子は、投稿した日時の古い順、同じ日時なら id の順に並べる（7.7）。
- 見せないコメント（削除済み、一時非表示）の扱い：
  - 見せるコメントが子孫にあれば、`removed` の節（本文と書いた人なし）にして、ツリーの形を保つ（8.5、12.2、13.4）。
  - 見せるコメントが子孫になければ、木から外す（8.6）。
- `replyTo` を付けるのは、次の 2 つのとき：
  - 深さが `COMMENT_INDENT_MAX_DEPTH` を超える節（7.8）
  - 親が `removed` の節（8.7）

**Contracts**: Service [x]

##### Service Interface
```typescript
export interface CommentRow {
  id: string;
  parentId: string | null;
  authorId: string | null;
  authorName: string | null;
  body: string | null;
  createdAt: Date;
  deletedAt: Date | null;
  hiddenAt: Date | null;
}

export type ReplyTo = { kind: 'member'; displayName: string } | { kind: 'removed' };

export type CommentNode =
  | {
      state: 'shown';
      id: string;
      depth: number; // 1 から
      authorName: string;
      isOwn: boolean;
      body: string;
      createdAt: string; // ISO 8601（UTC）
      replyTo: ReplyTo | null;
      children: CommentNode[];
    }
  | { state: 'removed'; id: string; depth: number; replyTo: ReplyTo | null; children: CommentNode[] };

export function buildCommentTree(rows: readonly CommentRow[], viewerId: string | null): CommentNode[];
/** 自分の投稿の件数：見せるコメントの数（削除済みと一時非表示を除き、その下の返信は数える。9.8） */
export function countShownComments(rows: readonly Pick<CommentRow, 'deletedAt' | 'hiddenAt'>[]): number;
```
- 不変条件：`removed` の節は、`shown` の子孫を必ず持つ。

#### MemberQuota

| Field | Detail |
|-------|--------|
| Intent | 会員ごとに、直近 1 時間の作成の回数を数える |
| Requirements | 11.1, 11.2, 11.3, 11.5 |

**Contracts**: Service [x]

##### Service Interface
```typescript
import type { DbTransaction } from '@menehune/db';

export type QuotaKind = 'post' | 'comment';
export type QuotaResult = { ok: true } | { ok: false; retryAfterSeconds: number };

/** トランザクションの中で呼ぶ。会員と種類ごとの advisory lock を取り、直近 1 時間の行（削除済みを含む）を数える */
export function checkQuota(tx: DbTransaction, memberId: string, kind: QuotaKind, now: Date): Promise<QuotaResult>;
```
- 上限は `POSTS_PER_HOUR`、`COMMENTS_PER_HOUR`。数えるのは、作成した行（`created_at`）だけ。編集と削除は数えない（11.5）。
- 削除した行も数える。削除しても上限は戻らない。
- `retryAfterSeconds` は、窓の中でいちばん古い行が、窓から出るまでの秒数（1 以上）。

#### PostStore

| Field | Detail |
|-------|--------|
| Intent | 投稿とコメントの読み書き。作成はトランザクションで、回数、状態、上限を確かめる |
| Requirements | 1.4, 1.6, 1.8, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 3.3, 3.5, 3.6, 3.8, 4.1, 4.2, 4.6, 4.7, 6.1, 6.2, 6.4, 7.2, 7.3, 7.5, 7.11, 7.13, 8.2, 8.4, 8.8, 9.2, 9.5, 9.8, 13.3, 13.6 |

**Responsibilities & Constraints**
- 書き込みは、投稿者本人の行に限る（`author_id = member.id`）。合わなければ `forbidden` を返す（2.7、3.8、8.8）。
- 削除済みの投稿は編集できない（2.7）。一時非表示の自分の投稿は、編集と削除ができる（13.6）。
- 対象日の検査：
  - 作成は、`isAllowedTargetDate` で確かめる。
  - 編集は、対象日を変えたときだけ確かめる（2.3、2.4）。
- コメントの作成は、投稿の行を `FOR UPDATE` で取ってから、次の順に確かめる。
  1. 回数
  2. 投稿の状態：見られること、削除済みでないこと、一時非表示でないこと
  3. 返信先：同じ投稿のコメントで、見せる状態であること
  4. 件数：500 件未満であること
- コメントの作成が通ったら、`NoticeStore.createFor` を同じトランザクションで呼ぶ。
- コメントの削除は、自分のコメントに `deleted_at` と `deletion_reason='author'` を付けるだけ（8.4）。編集の操作は持たない（8.2）。
- 読み取りの時刻は UTC の ISO 8601 で返す。Web が JST で書く。

**Dependencies**
- Outbound: Visibility、CommentTree、MemberQuota、NoticeStore、PostRules（P0）
- External: PostgreSQL（P0）

**Contracts**: Service [x]

##### Service Interface
```typescript
export interface PostInput {
  targetDate: string;
  body: string;
  guestVisible: boolean;
}

export type FieldErrors = Partial<Record<'targetDate' | 'body', 'out-of-range' | 'empty' | 'too-long'>>;

export type WriteResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: 'invalid'; fields: FieldErrors }
  | { ok: false; error: 'quota'; retryAfterSeconds: number }
  | { ok: false; error: 'not-found' | 'forbidden' }
  | { ok: false; error: 'unavailable' | 'comment-limit' };

export interface PostView {
  id: string;
  authorName: string;
  targetDate: string;
  body: string;
  guestVisible: boolean;
  createdAt: string;
  editedAt: string | null;
}

export interface PostSummary {
  id: string;
  authorName: string;
  targetDate: string;
  excerpt: string; // 本文の冒頭 120 コードポイント
  guestVisible: boolean;
  createdAt: string;
}

export interface MyPostSummary {
  id: string;
  targetDate: string;
  excerpt: string | null;     // 削除済みは null（3.3）
  guestVisible: boolean;
  status: PostStatus;
  commentCount: number | null; // 削除済みは null（9.9）
  createdAt: string;
}

export type PostDetail =
  | {
      status: 'visible';
      post: PostView;
      isAuthor: boolean;
      hiddenForOthers: boolean;     // 13.2
      comments: CommentNode[];
      canComment: boolean;          // 会員で、一時非表示でなく、上限未満
      commentLimitReached: boolean; // 7.11
    }
  | { status: 'members-only' | 'hidden' | 'deleted' };

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PostStore {
  create(member: Member, input: PostInput, now: Date): Promise<WriteResult<{ id: string }>>;
  update(member: Member, postId: string, input: PostInput, now: Date): Promise<WriteResult<{ id: string }>>;
  remove(member: Member, postId: string, now: Date): Promise<WriteResult<null>>;
  /** 存在しなければ null（4.8） */
  readDetail(postId: string, viewer: Viewer): Promise<PostDetail | null>;
  recent(viewer: Viewer): Promise<PostSummary[]>;                                // 6.1
  byTargetDate(date: string, page: number, viewer: Viewer): Promise<Page<PostSummary>>; // 6.2、6.3
  mine(member: Member, page: number): Promise<Page<MyPostSummary>>;             // 9.2、9.5
  addComment(member: Member, postId: string, input: { body: string; parentId: string | null }, now: Date): Promise<WriteResult<{ id: string }>>;
  removeComment(member: Member, commentId: string, now: Date): Promise<WriteResult<{ postId: string }>>;
}

export function createPostStore(db: Db, deps: { notices: NoticeStore; logger: Logger }): PostStore;
```
- 並びの規則：
  - `recent` と `byTargetDate`：`created_at desc, id desc`
  - `mine`：`target_date desc, created_at desc, id desc`（9.2）
- 編集の事後条件：`edited_at = now`（2.6）。

#### NoticeStore

| Field | Detail |
|-------|--------|
| Intent | お知らせの作成、一覧、件数、既読 |
| Requirements | 10.1, 10.2, 10.3, 10.4, 10.5, 10.8, 10.10, 10.12, 10.14, 10.15 |

**Responsibilities & Constraints**
- `createFor` は、1 つのコメントについて、受け取る人を多くても 1 人に決める。
  - 返信：返信先のコメントが削除済みでなく、筆者が書いた本人でなければ、返信先の筆者に `reply` を届ける（10.1）。
  - 直接のコメント：投稿者が書いた本人でなければ、投稿者に `comment` を届ける（10.2）。
  - 本人には届けない（10.3）。
  - 受け取る人の `users.reply_notices` が false なら、作らない（10.5）。
  - `UNIQUE(recipient_id, comment_id)` で、同じお知らせを 2 つ作らない（10.4）。
- 一覧と件数から除くもの（10.14、10.15）：
  - 作ってから 90 日を過ぎたもの
  - コメントが見せない状態のもの
  - 投稿が削除済み、または一時非表示のもの
- 既読は、本人のお知らせだけに付ける。ほかの人のお知らせの id なら `not-found` を返す。

**Contracts**: Service [x]

##### Service Interface
```typescript
export type NoticeKind = 'reply' | 'comment';

export interface NoticeView {
  id: string;
  kind: NoticeKind;
  read: boolean;
  createdAt: string;            // コメントの日時
  actorName: string;            // コメントした人の表示名
  myCommentExcerpt: string | null; // reply のときの自分のコメントの冒頭
  commentExcerpt: string;
  postId: string;
  commentId: string;
  postAuthorName: string;
  postTargetDate: string;
}

export interface NoticeStore {
  createFor(tx: DbTransaction, comment: { id: string; postId: string; parentId: string | null; authorId: string }): Promise<void>;
  list(member: Member, page: number, now: Date): Promise<Page<NoticeView> & { unread: number; receiving: boolean }>;
  /** 受け取りがオフなら null（10.7） */
  unreadCount(member: Member, now: Date): Promise<number | null>;
  markRead(member: Member, noticeId: string): Promise<'ok' | 'not-found'>;
  markAllRead(member: Member, now: Date): Promise<void>;
}
```

#### postsWithdrawalStep

| Field | Detail |
|-------|--------|
| Intent | 060 の退会の中で、会員の投稿とコメントを削除済みにする |
| Requirements | 12.1, 12.2, 12.3, 12.5, 12.6 |

**Contracts**: Service [x]

##### Service Interface
```typescript
import type { WithdrawalStep } from '../auth/members';
export const postsWithdrawalStep: WithdrawalStep;
```
- 事前条件：060 のトランザクションの中で、`users` の行を消す前に呼ばれる。
- 事後条件：
  - 会員のすべての投稿とコメントが、`deleted_at` と `deletion_reason='withdrawal'` を持つ。
  - 会員のコメントについてのお知らせは消えている。
- 投げたら、060 が退会全体を戻す（12.6）。
- `users` の行が消えると、`author_id` は `SET NULL` で null になる。同じ Google アカウントの新しい会員に結び付かない（12.5）。

#### ModerationFlags

| Field | Detail |
|-------|--------|
| Intent | 090 が一時非表示の印を付け外しする入口 |
| Requirements | 13.1, 13.2, 13.3, 13.4, 13.5 |

**Contracts**: Service [x]

##### Service Interface
```typescript
export interface ModerationFlags {
  setPostHidden(tx: DbTransaction, postId: string, hidden: boolean, now: Date): Promise<'ok' | 'not-found'>;
  setCommentHidden(tx: DbTransaction, commentId: string, hidden: boolean, now: Date): Promise<'ok' | 'not-found'>;
}
export const moderationFlags: ModerationFlags;
```
- 本 spec の中では、だれも呼ばない（090 が使う）。結合テストで、印を付けたときと外したときの表示（13.1〜13.5）を確かめる。

#### MaintenanceJob

| Field | Detail |
|-------|--------|
| Intent | 保持の期間を過ぎたお知らせを消し、削除した本文を消去する |
| Requirements | 3.7, 10.14, 12.4 |

**Contracts**: Batch [x]

##### Batch / Job Contract
- 起動の仕方：`server.ts` が `startMaintenance(db, logger)` を呼ぶ。最初の実行は起動の 1 分後で、その後 1 時間ごと。`stop()` を、終わるときの処理（SIGTERM）から呼ぶ。
- 入力：`now`。
- 処理：
  1. `notices` のうち `created_at < now - 90 日` の行を消す。
  2. `posts` と `comments` のうち `deleted_at < now - 180 日` で `body` が null でない行の `body` を null にする。
  3. 削除済みの投稿の下のコメントのうち、投稿の `deleted_at < now - 180 日` のものの `body` を null にする。
- 出力：消した件数を `logger.info('maintenance done', {...})` に出す。
- 冪等と回復：
  - 条件つきの UPDATE と DELETE なので、何度動いても同じ結果になる。
  - 失敗したら `logger.error` に出し、次の回にやり直す。API の処理は止めない。

```typescript
export function startMaintenance(db: Db, logger: Logger, options?: { now?: () => Date }): { stop(): void; runOnce(): Promise<void> };
```

#### PostsCommentsRoute

| Field | Detail |
|-------|--------|
| Intent | 投稿、コメント、自分の投稿、お知らせの窓口 |
| Requirements | 1.4, 1.7–1.10, 2.2–2.8, 3.3, 3.8, 4.1–4.8, 6.1–6.4, 7.2–7.5, 7.11, 7.13, 8.4, 8.8, 9.2, 9.3, 10.6–10.15, 11.3, 13.3 |

**Responsibilities & Constraints**
- すべての窓口で `memberMiddleware` を使う。変更の窓口には `sameOriginGuard` と `requireMember` を付ける。`/me/*` の窓口には、GET にも `requireMember` を付ける。
- ストアの結果を、次のように写す。

| ストアの結果 | HTTP | エラーのコード | 文言のキー |
|---|---|---|---|
| `invalid` | 400 | `bad_request` | 欄ごと（`fields`）：`post.error.target-date`、`post.error.body-empty`、`post.error.body-too-long`、`comment.error.body-empty`、`comment.error.body-too-long` |
| `quota` | 429 | `rate_limited` | `post.error.quota` または `comment.error.quota`（`retryAfterSeconds` 付き） |
| `forbidden` | 403 | `forbidden` | `error.no-permission` |
| `not-found` | 404 | `not_found` | `error.not-found` |
| `unavailable` | 409 | `conflict` | `comment.error.unavailable` |
| `comment-limit` | 409 | `conflict` | `comment.error.limit-reached` |

- 時刻は `now()`（注入できる）から取る。対象日の範囲は、その時刻の JST の今日で決める。

**Contracts**: API [x]

##### API Contract
| Method | Endpoint | Request | Response | Errors |
|--------|----------|---------|----------|--------|
| GET | /api/posts/recent | — | `{ posts: PostSummary[] }` | 500 |
| GET | /api/posts?date=YYYY-MM-DD&page=N | query | `Page<PostSummary>` | 400, 500 |
| GET | /api/posts/{id} | — | `PostDetail` | 404, 500 |
| POST | /api/posts | `PostInput` | 201 `{ id }` | 400, 401, 403, 429 |
| PUT | /api/posts/{id} | `PostInput` | `{ id }` | 400, 401, 403, 404 |
| DELETE | /api/posts/{id} | — | 204 | 401, 403, 404 |
| POST | /api/posts/{id}/comments | `{ body, parentId: string \| null }` | 201 `{ id }` | 400, 401, 403, 404, 409, 429 |
| DELETE | /api/comments/{id} | — | 204 | 401, 403, 404 |
| GET | /api/me/posts?page=N | query | `Page<MyPostSummary>` | 401 |
| GET | /api/me/notices?page=N | query | `Page<NoticeView> & { unread, receiving }` | 401 |
| GET | /api/me/notices/unread | — | `{ count: number \| null }` | 401 |
| POST | /api/me/notices/{id}/read | — | 204 | 401, 403, 404 |
| POST | /api/me/notices/read-all | — | 204 | 401, 403 |

- `page` は 1 以上の整数（既定は 1）。範囲を超えたページは、空の `items` と、正しい `total` を返す。
- 未ログインへの `GET /api/posts/{id}`（会員だけに公開）は `{ status: 'members-only' }` だけを返す（4.5）。
- 投稿の id とコメントの id は uuid。uuid でなければ 404 にする（存在しないのと同じに扱う）。

### web

#### PostsLoaders

| Field | Detail |
|-------|--------|
| Intent | サーバの描画で API を読み、失敗を画面の状態に写す |
| Requirements | 4.5, 5.7, 6.9, 9.11, 10.18 |

**Contracts**: Service [x]

##### Service Interface
```typescript
export type Loaded<T> = { ok: true; data: T } | { ok: false; messageKey: MessageKey };

/** generateMetadata とページの本体で共有する（React の cache）。null は 404 */
export const loadPostDetail: (id: string) => Promise<Loaded<PostDetail> | null>;
export function loadRecentPosts(): Promise<Loaded<PostSummary[]>>;
export function loadDayPosts(date: string): Promise<Loaded<Page<PostSummary>>>;
export function loadMyPosts(): Promise<Loaded<Page<MyPostSummary>>>;
export function loadNotices(): Promise<Loaded<Page<NoticeView> & { unread: number; receiving: boolean }>>;
```
- 失敗（ネットワーク、5xx、429）は、`Loaded` の `ok: false` にして、その節だけに出す（6.9、9.11、10.18）。

#### PostsClient

| Field | Detail |
|-------|--------|
| Intent | ブラウザからの変更を呼び、結果を、フォームが使う形に写す |
| Requirements | 1.7, 1.10, 2.8, 3.9, 7.4, 7.14, 10.10, 10.12, 11.4 |

**Contracts**: Service [x]

##### Service Interface
```typescript
export type MutationResult<T> =
  | { ok: true; value: T }
  | { ok: false; kind: 'fields'; fields: Partial<Record<'targetDate' | 'body', MessageKey>> }
  | { ok: false; kind: 'message'; messageKey: MessageKey }; // 失敗、回数の上限、権限、状態

export function createPost(input: PostInput): Promise<MutationResult<{ id: string }>>;
export function updatePost(id: string, input: PostInput): Promise<MutationResult<{ id: string }>>;
export function deletePost(id: string): Promise<MutationResult<null>>;
export function addComment(postId: string, body: string, parentId: string | null): Promise<MutationResult<{ id: string }>>;
export function deleteComment(id: string): Promise<MutationResult<null>>;
export function markNoticeRead(id: string): Promise<MutationResult<null>>;
export function markAllNoticesRead(): Promise<MutationResult<null>>;
```
- `getBrowserApiClient()` と `readApiErrorMessageKey` を使う。
- 呼び出す側は、失敗しても入力を消さない（1.10、2.8、7.14、11.4）。

#### Pager と usePagedList

| Field | Detail |
|-------|--------|
| Intent | 30 件ごとのページ送り。ページを URL に残さない |
| Requirements | 6.3, 9.3, 9.4 |

**Contracts**: State [x]

##### State Management
```typescript
export interface PagedListState<T> {
  page: number;
  items: readonly T[];
  total: number;
  status: 'idle' | 'loading' | 'error';
}
export function usePagedList<T>(options: {
  initial: Page<T>;                                  // 1 ページ目（サーバの描画の値）
  load: (page: number) => Promise<Loaded<Page<T>>>;  // 2 ページ目から
  headingRef: RefObject<HTMLHeadingElement | null>; // ページを変えたらフォーカスを移す
}): PagedListState<T> & { goTo(page: number): void };

export interface PagerProps {
  page: number;
  total: number;
  pageSize: number;
  onChange(page: number): void;
  label: string; // 読み上げ用の navigation の名前
}
```
- 状態は部品の中だけに持つ。開き直すと 1 ページ目に戻る（9.4）。
- `initial` が変わったとき（`router.refresh()` でサーバの描画の値が新しくなったとき）は、手元の状態を捨てずに、いまのページを読み直す。
  - 1 ページ目なら、新しい `initial` をそのまま使う。
  - 2 ページ目から先なら、`load(page)` で読み直す。
  - 読み直したページが範囲を超えていれば（件数が減ったとき）、最後のページに移る。
  - こうして、「すべて既読にする」（10.13）や投稿の削除のあとの一覧が、ヘッダーや API の状態と食い違わないようにする。
- `total <= pageSize` なら `Pager` は何も描かない（6.3、9.3）。
- 範囲の文字（「31〜60件目 / 全75件」）、前へ、次へ、すべてのページ番号を出す（モック集の `mk-pager`）。

#### NoticesSeam（`platform/notices.ts` の中身）

| Field | Detail |
|-------|--------|
| Intent | ヘッダーの未読の件数 |
| Requirements | 10.6, 10.7, 10.19 |

**Contracts**: Service [x]

##### Service Interface
```typescript
// 型と関数の名前は 020 の契約のまま
async function readUnreadCount(viewer: Viewer): Promise<number | null>;
```
- 未ログインなら null（10.7）。
- 会員なら `getMember()`（同じ要求の cache）の `settings.replyNotices` を見る。false なら null（10.7）。
- 件数は `GET /api/me/notices/unread` から読む。1.5 秒で打ち切る。
  - 読めなければ 0 を返し、件数のない「お知らせ」を出す（10.19）。
  - 応答の `count` が null なら null を返す（受け取りがオフ）。

#### linkifyText と PostBody

| Field | Detail |
|-------|--------|
| Intent | 本文の URL を、外部のサイトへのリンクにする |
| Requirements | 5.3, 5.4, 7.9 |

**Contracts**: Service [x]

##### Service Interface
```typescript
export type BodySegment = { kind: 'text'; text: string } | { kind: 'url'; url: string };
export function linkifyText(body: string): BodySegment[];
```
- 走査の規則：
  - 対象は、`http://` か `https://` で始まり、ASCII の URL の文字（非予約の文字、予約の文字、`%`）が続く部分。
  - 日本語の文字と空白で URL を終える。
  - 末尾の `.,;:!?'"` と、対になっていない `)` `]` を URL から外す。
  - 長さは 2,048 文字まで。超えた部分は文字のまま描く。
- 走査は 1 回で、量指定子を入れ子にしない（DoS を避ける）。
- `PostBody` は、段落を `white-space: pre-wrap` で描き、`url` を `<a href rel="nofollow ugc noopener noreferrer">` で描く。リンクには「外部のサイト」の印（見える記号と、読み上げ用の文字）を付ける。
- HTML は React の文字として描き、`dangerouslySetInnerHTML` を使わない（5.4）。

#### 画面の部品（summary-only）

| 部品 | 要件 | 要点 |
|---|---|---|
| `app/page.tsx`（トップ） | 6.1, 6.10, 6.11, 6.12 | 題名、「今日の暦」の節、「新しい投稿」の節、「今日と直近の天文現象」の節を置く。暦と天文現象の節は、見出しと `screen.top.section-pending` だけ。960px 以上は 1:3 の 2 列（左に暦と天文現象、右に投稿）。狭い幅は、暦、投稿、天文現象の順の 1 列（DOM の順も同じ） |
| RecentPosts | 6.1, 6.7, 6.8 | 10 件の `PostCard`。0 件なら投稿がないことを出す。失敗は節の中に出す（`Loaded` の文言のキー） |
| DayPosts | 6.2–6.9 | 読み上げ用の見出し「投稿」、`PostCard` の一覧、`Pager`。「投稿する」は、会員で、日付が範囲の中のときだけ（`/posts/new?date=`）。取得の失敗は列の中だけに出す |
| PostCard | 6.7, 4.6 | 投稿者の表示名、対象日、本文の冒頭、公開範囲の文字（`post-card.visibility.*`）、詳細への導線 |
| PostDetailView | 3.4, 4.3, 4.4, 5.1, 5.2, 5.5, 5.6, 5.8, 13.1, 13.2 | 状態ごとの表示：`visible`、`members-only`（ログインの導線。戻り先は詳細）、`hidden`、`deleted`。`visible` では、投稿者、対象日（日の詳細への導線）、投稿の日時、編集済みの日時、公開範囲の文字、本文、コメントの節を描く。960px 以上は投稿 2：コメント 1 の 2 列 |
| PostOwnerActions | 2.1, 3.1, 3.2, 3.9 | 投稿者だけに、編集の導線と削除のボタン。削除は `ConfirmDialog` で確かめ、元に戻せないことを示す。成功したら `router.refresh()` で削除済みの表示にする |
| PostForm | 1.1–1.3, 1.5, 1.7, 1.10, 2.3–2.5, 2.8, 11.4, 14.6 | 対象日（`min`／`max` と範囲の説明）、本文、公開範囲のチェックボックス。送る前に `PostRules` で確かめる。誤りは欄の直下（`aria-invalid`、`aria-describedby`）とフォームの先頭の要約に出す。作成の成功は詳細へ、編集の成功も詳細へ移る |
| `app/posts/new`、`app/posts/[id]/edit` | 1.3, 1.11, 1.12, 2.1, 2.7 | 未ログインは `LoginRequiredNotice`（`screen.post-edit.login-required`）。編集は、本人で削除済みでないときだけ。そうでなければ `notFound()`。初期値：作成は会員の既定の公開範囲と `?date=`（範囲の外なら今日）、編集は保存した値 |
| CommentSection | 7.1, 7.10–7.12 | 会員で `canComment` なら、先頭に入力欄。`commentLimitReached` なら、入力欄の位置に上限の文言。未ログインは、ツリーだけ |
| CommentTreeView | 7.7–7.9, 8.1, 8.5–8.7 | `shown` は、表示名、日時、`PostBody`、返信の導線、自分のものなら削除を描く。`removed` は「削除されたコメント」。深さ 1〜6 は字下げし、7 以上は字下げせずに `replyTo` を出す（`comment.reply-to`、`comment.reply-to-deleted`） |
| CommentForm | 7.3–7.6, 7.14, 11.4, 14.6 | 本文の入力と送信。返信のときは返信先の下に開く。成功したら `router.refresh()` のあとで、新しいコメントの位置（`#comment-{id}`）へ移る |
| CommentFocus | 7.15, 10.9 | hash が `#comment-{id}` なら、その要素へ移り、フォーカスを置き、`data-targeted` を付ける。hash の変化にも応じる |
| ConfirmDialog | 3.2, 8.3 | `<dialog>` で確かめる。開いたら確かめのボタンにフォーカスを置き、閉じたら元のボタンに戻す（060 の `AccountActions` と同じ） |
| `app/my-posts/page.tsx`、MyPostsView | 9.1, 9.12, 9.13 | 未ログインは `LoginRequiredNotice`（`screen.my-posts.login-required`）。会員は、投稿の一覧（先）とお知らせ（`id="notices"`）を、960px 以上は 5:2 の 2 列で並べる |
| MyPostList | 9.2–9.11 | 凡例（閉じた `details`）、`VisibilityIcon`、状態（公開中と会員だけは記号、一時非表示と削除済みは文字）、コメントの件数（0 件も出す。削除済みは出さない）、編集の導線（削除済みは出さない）、空のときは新しく投稿する導線、`Pager` |
| VisibilityIcon | 9.6 | 地球と錠前の SVG。`role="img"`、`aria-label`、`title` を付ける。フォーカスはしない |
| NoticeSection | 10.8, 10.11–10.13, 10.16–10.18 | 新しい順の一覧、`Pager`。未読があるときだけ「すべて既読にする」を出し、押したら `router.refresh()` で、ヘッダーと一覧を既読に合わせる。受け取りがオフなら、その旨と設定への導線を出し、これまでのお知らせを出す。空と取得の失敗を出し分ける |
| NoticeItem | 10.8–10.10 | 未読か既読かの文字、日時、した人、冒頭、どの投稿か、「返信を見る」。押したら `markNoticeRead` を待ち（最長 2 秒。失敗しても移る）、`/posts/{postId}#comment-{commentId}` へ移る |

## Data Models

### Domain Model
- **集約**
  - 投稿：投稿と、そのコメントの木。コメントの作成は、投稿の行を取ってから行う。
  - お知らせ：受け取る会員ごと。
- **不変条件**
  - 対象日：作成と変更のときは、今日から翌年の 12 月 31 日まで（1.4、2.3）。保存したあとは、今日より前になってよい（2.4）。
  - 削除：元に戻らない（3.6）。`deleted_at` と `deletion_reason` は、両方あるか両方ないか。
  - 本文：投稿は、削除済みのときだけ null になる。コメントは、コメントか、その投稿が削除済みのときだけ null になる（削除済みの投稿の下のコメントは、コメント自体が削除済みでなくても、保持の期間を過ぎたら本文を消す。3.7）。
  - 返信：返信先は、同じ投稿のコメントに限る。
  - コメントの数：1 つの投稿に 500 件まで（削除済みを含む）。
  - お知らせ：1 つのコメントにつき、多くても 1 つ。

### Physical Data Model

**posts**
| 列 | 型 | 制約 |
|---|---|---|
| id | uuid | PK、`gen_random_uuid()` |
| author_id | uuid | null 可、`users.id` への FK、`ON DELETE SET NULL` |
| target_date | date | not null |
| body | text | null 可（削除済みで、保持の期間を過ぎたら null） |
| guest_visible | boolean | not null |
| created_at | timestamptz | not null、`now()` |
| edited_at | timestamptz | null 可 |
| deleted_at | timestamptz | null 可 |
| deletion_reason | text | null 可、`'author' \| 'withdrawal'` |
| hidden_at | timestamptz | null 可（090 が書く） |

- 検査の制約：
  - `(deleted_at is null) = (deletion_reason is null)`
  - `body is not null or deleted_at is not null`
  - `deletion_reason in ('author','withdrawal')`
- 索引：
  - `(target_date, created_at desc) where deleted_at is null`：日の詳細
  - `(created_at desc) where deleted_at is null`：トップ
  - `(author_id, target_date desc, created_at desc)`：自分の投稿
  - `(author_id, created_at)`：回数

**comments**
| 列 | 型 | 制約 |
|---|---|---|
| id | uuid | PK |
| post_id | uuid | not null、`posts.id` への FK（`ON DELETE CASCADE`。投稿は物理削除しないので、実際には動かない） |
| parent_id | uuid | null 可。`(post_id, parent_id)` から `comments(post_id, id)` への複合の FK（同じ投稿に限る） |
| author_id | uuid | null 可、`users.id` への FK、`ON DELETE SET NULL` |
| body | text | null 可 |
| created_at | timestamptz | not null |
| deleted_at、deletion_reason、hidden_at | | posts と同じ |

- 一意の制約：`(post_id, id)`。複合の FK の参照先にする。
- 検査の制約：
  - `(deleted_at is null) = (deletion_reason is null)`
  - `deletion_reason in ('author','withdrawal')`
  - posts と違い、`body is not null or deleted_at is not null` は置かない。投稿の削除の状態は別の表にあり、検査の制約では表せないため。本文の不変条件は、Domain Model のとおり、書き込みの処理（`PostStore` と `MaintenanceJob`）で守り、結合テストで確かめる。
- 索引：
  - `(post_id, created_at)`
  - `(author_id, created_at)`

**notices**
| 列 | 型 | 制約 |
|---|---|---|
| id | uuid | PK |
| recipient_id | uuid | not null、`users.id` への FK、`ON DELETE CASCADE` |
| comment_id | uuid | not null、`comments.id` への FK、`ON DELETE CASCADE` |
| kind | text | `'reply' \| 'comment'` |
| created_at | timestamptz | not null |
| read_at | timestamptz | null 可 |

- 一意の制約：`(recipient_id, comment_id)`（10.4）。
- 索引：
  - `(recipient_id, created_at desc)`
  - `(recipient_id) where read_at is null`

### Data Contracts & Integration
- 日付は `YYYY-MM-DD` の文字列（JST の日付）。時刻は UTC の ISO 8601 の文字列。
- 本文は、前後の空白を除いて保存する。文字数は、コードポイントで数える。
- 窓口の入力の zod スキーマで、型と最大の長さを確かめる。
  - 本文の生の入力は、20,000 文字（コメントは 4,000 文字）を超えたら、数えずに 400 にする。
  - 中身の規則は、`PostRules` で確かめる。

## Error Handling

### Error Strategy
- **入力の誤り**：Web が送る前に `PostRules` で確かめる。API でも同じ規則で、もう一度確かめる。誤りは欄ごとのキー（`fields`）で返し、フォームが欄の近くに出す（1.7、7.4、14.6）。
- **権限と状態**：
  - 他人の投稿やコメント → 403
  - 存在しない → 404
  - コメントできない状態、上限 → 409
- **回数の上限**：429 と `retryAfterSeconds`。フォームは入力を保ったまま、文言を出す（11.4）。
- **読み取りの失敗**：節ごとに、`Loaded` の文言のキーで出し、ほかの節の表示を続ける（6.9、9.11、10.18）。ヘッダーの件数の失敗は、件数のない「お知らせ」にする（10.19）。
- **書き込みの失敗**：入力を保ち、保存できなかったことを出す（1.10、2.8、3.9、7.14）。

### Monitoring
- 作成、編集、削除、退会の処理、定期的な処理は、`logger.info` に操作の種類と id を出す。本文と表示名は出さない。
- 定期的な処理の失敗は、`logger.error` に出す。

## Testing Strategy

### Unit Tests
- `PostRules`：
  - `todayInJst` の日付の境目（UTC 14:59 と 15:00）
  - `targetDateRange` の年末と年始
  - `isAllowedTargetDate` の実在しない日付
  - `checkPostBody`、`checkCommentBody` の前後の空白、上限ちょうど、絵文字の数え方
- `Visibility`：
  - `classifyPost` と `visiblePostsCondition` が、同じ fixture（未ログインと会員、公開範囲、削除、一時非表示、投稿者本人）で同じ結果になる
  - `postStatus` の優先の順
- `CommentTree`：
  - 古い順の並び
  - 深さ 7 の `replyTo`
  - 削除済みで子孫に見せるものがあれば `removed`、なければ外す
  - 一時非表示の扱い
  - 削除されたコメントへの返信の `replyTo: removed`
  - `countShownComments`（9.8 の数え方）
- `linkifyText`：
  - 句読点、括弧、日本語の直後と直前
  - `javascript:` を無視すること
  - 2,048 文字の上限
  - 10,000 文字の入力が線形の時間で終わること
- `usePagedList`、`Pager`：30 件以下で何も出さない、ページの切り替え、見出しへのフォーカス、失敗の状態、`initial` が変わったときに、いまのページを読み直すこと（1 ページ目と 2 ページ目、件数が減ってページが範囲を超えたとき）

### Integration Tests（`*.int.test.ts`、Compose の DB）
- 窓口ごとの公開範囲：
  - 未ログインでは、会員だけに公開の投稿が `recent`、`?date=`、詳細（`members-only` だけを返す）のどれにも出ない（4.1、4.5、4.6）
  - 会員には出る（4.2）
- 作成と編集：
  - 対象日の範囲（今日、翌年の 12 月 31 日、その翌日）
  - 編集で過去の対象日を変えないなら通る（2.4）
  - 他人の投稿は 403（2.7）
  - `edited_at` が付く（2.6）
- コメント：
  - 返信先が別の投稿なら 409
  - 削除済みの投稿へのコメントは 409
  - 500 件目は通り、501 件目は 409（7.11）
  - 自分のコメントの削除と、他人のコメントの削除（8.8）
- お知らせ：
  - 返信は返信先の筆者に、直接のコメントは投稿者に届き、本人には届かない（10.1〜10.3）
  - 受け取りがオフなら作らない（10.5）
  - 既読とすべて既読（10.10、10.12）
  - 90 日を過ぎたもの、削除済みの投稿とコメントのものを除く（10.14、10.15）
- 回数の制限：11 件目の投稿は 429 で、`retryAfterSeconds` が付く。削除しても戻らない（11.1、11.3、11.5）
- 退会：060 の `withdraw` で、投稿とコメントが `withdrawal` で削除済みになり、`author_id` が null になる。返信のある退会者のコメントが `removed` で出る。手順が投げたら何も変わらない（12.1〜12.6）
- 一時非表示：`ModerationFlags` で付けると、ほかの人の一覧と詳細から消え、投稿者には `hiddenForOthers` で見え、コメントを受け付けない。外すと戻る（13.1〜13.6）
- 定期的な処理：`runOnce` で、90 日を過ぎたお知らせが消え、180 日を過ぎた削除済みの本文が null になる。削除済みの投稿の下の、削除済みでないコメントの本文も、制約に違反せずに null になる。2 回目は何も変えない（3.7、10.14、12.4）

### Component Tests（`*.test.tsx`、jsdom）
- `PostForm`：誤りの欄の関連付け、要約、失敗のときに入力を保つ、作成のときの既定の公開範囲
- `CommentTreeView`：字下げの段、返信先の文字、削除されたコメント、未ログインでは入力欄と返信の導線がない
- `NoticeSection`：未読があるときだけの「すべて既読」、受け取りがオフの表示、空と失敗の出し分け、「すべて既読」と refresh のあとに、2 ページ目の表示も既読になること（10.13）
- `MyPostList`：状態の文字とアイコン、件数の 0 件、削除済みの扱い
- `NoticesSeam`：未ログイン、受け取りがオフ、件数の失敗（0）、件数あり

### E2E（`e2e/posts-comments.spec.ts`、`loginAs` で 2 人の会員）
- 会員 A が会員だけに公開で投稿する。未ログインでは、トップと日の詳細に出ず、詳細はログインの案内になる。ログインすると詳細に戻る（4.3、4.4）
- 会員 B が A の投稿にコメントし、A がそれに返信し、B が返信の返信をする。ツリーの形を確かめる。A のヘッダーに「お知らせ（未読 1 件）」が出て、「返信を見る」でコメントの位置に移り、既読になる（7.*, 10.*）
- 自分のコメントを削除すると、返信が残る位置に「削除されたコメント」が出る（8.5）
- 自分の投稿の画面で、状態、件数、編集を確かめる（9.*）。ページ送りは、会員ごとの回数の上限（1 時間に 10 件）があるので、日の詳細で 4 人の会員が 31 件を投稿して確かめる（6.3）。自分の投稿とお知らせのページ送りは、部品のテストと結合テスト（DB に直接入れた 31 件）で確かめる
- E2E は、実行ごとに別の対象日（翌年の日付から選ぶ）を使い、前の実行の投稿に左右されないようにする
- 投稿の削除と、詳細の削除済みの表示（3.4）
- 退会すると、退会者の投稿が消え、返信のあるコメントが「削除されたコメント」になる（12.1、12.2）
- トップの 3 つの節と、トップ、詳細、作成、自分の投稿のはみ出し（360〜1920px、日英、ライトとダーク）

## Security Considerations
- **公開範囲**：表示の判定は `visibility.ts` だけで行う。Web は、API が返したものだけを描く。題名も、状態が `visible` のときだけ表示名と対象日を使う。
- **XSS**：本文と表示名は React の文字として描く。リンクは `http:` と `https:` だけ。`rel="nofollow ugc noopener noreferrer"` を付ける。
- **CSRF**：変更の窓口は、すべて `sameOriginGuard` を通す。
- **認可**：書き込みは、SQL の条件に `author_id = 会員の id` を入れて行う（確かめてから書くまでの間の競合を避ける）。
- **個人の情報**：
  - 退会した会員の投稿とコメントは、`author_id` を null にして結び付きを切る。
  - 本文は 180 日だけ表示せずに残し、そのあと消去する。
  - ログに本文と表示名を出さない。
- **DoS**：
  - リンク化は線形の走査にする。
  - 入力は、zod で長さの上限を超えたら数えずに拒む。
  - 1 つの投稿のコメントは 500 件まで。
  - 会員ごとの回数の制限を、IP ごとの制限に重ねる。

## Performance & Scalability
- 一覧の取得は、索引のある条件と `limit` で、1 回の問い合わせにする。件数は、同じ条件の `count` で数える。
- 詳細は、投稿 1 行とコメント 500 行までを 2 回の問い合わせで読み、木はメモリーで作る。
- 自分の投稿のコメントの件数は、そのページの投稿の id だけで集計する。
- API を 2 台以上にするときは、`MaintenanceJob` に advisory lock を足す（Revalidation Trigger）。

## Migration Strategy
- `pnpm db:generate` で `0002_posts_comments.sql` を作り、`pnpm db:migrate` で適用する。表を足すだけで、既存の表は変えない。
- 検査の制約、部分の索引、複合の FK は、Drizzle のスキーマで書く。生成した SQL を確かめる。
- 060 の `users` の行の削除は、`posts.author_id` と `comments.author_id` の `SET NULL` で妨げられない。結合テストで確かめる。
