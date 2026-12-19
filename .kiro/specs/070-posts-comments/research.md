# Gap Analysis: 070-posts-comments

_実施日：2026-12-18。要件（requirements.md）は未承認の段階で行った。要件の見直しにも使う。_

## 1. 分析の要約

- **新しく作るものが大半**：投稿、コメント、お知らせの表、窓口、画面は、どれもまだない。
- **土台はそろっている**：次の差し込み口と仕組みは用意済みで、そのまま使える。
  - 060 が用意したもの：会員の読み取り（`memberMiddleware`）、会員向けの制限（`requireMember`、`sameOriginGuard`）、既定の公開範囲と受け取りの設定（`users` の列）、退会の手順（`WithdrawalStep`）
  - 020 が用意したもの：ヘッダーのお知らせの差し込み口（`platform/notices.ts`、`HeaderNotices`）
- **要件の範囲に関わる見落とし**：トップ（`/`）は、まだ準備中のページである。要件 6.1 は「新しい投稿」の列を足す形で書いたが、どの spec も「今日の暦」「天文現象」の列を作っていない。トップの画面を本 spec がどこまで作るかを決める必要がある（4.1）。
- **今の仕組みにないもの**：
  - 定期的な処理。お知らせの 90 日での削除と、削除済みの本文の消去に必要。
  - 会員ごとの回数の制限。今の制限は IP ごとで、メモリーに数えている。
  - 本文の URL のリンク化
  - ページ送りの部品
  - 投稿ごとのページの題名（共有したときの見え方を含む）
- **おすすめ**：表と窓口と画面は新しく作る（Option B に近い Hybrid）。表示してよいかの判定は 1 つのモジュールに集め、moderation-reports が一時非表示の印を足せる形にする。

## 2. 今の状態（関係する資産）

### DB（`packages/db`）
- `src/schema/auth-users.ts`：`users` に、表示名、`default_guest_visible`（既定は true）、`reply_notices`（既定は true）がある。id は uuid（`gen_random_uuid()`）。
- `src/schema/index.ts` は spec ごとのファイルを `export *` する規約。本 spec は `src/schema/posts-comments.ts` を足す。
- マイグレーションは `0000_platform.sql` と `0001_auth_users.sql`。本 spec は `0002_*` を足す。
- 結合テストは `createTempDatabase()` で、使い捨ての DB を作る。
- `index.ts` は `and` と `eq` だけを再び書き出している（API は drizzle-orm を直接の依存に持たない。tech.md）。`sql`、`desc`、`inArray`、`isNull`、`gt` などが要るなら、書き出しを足す。

### API（`apps/api`）
- `http/member.ts`：
  - `memberMiddleware` で `c.var.member` を置く
  - `requireMember` は 401、`requireAdmin` は 403
  - `sameOriginGuard` で、他のサイトからの変更を 403 にする
- `auth/members.ts`：`withdraw` は、1 つのトランザクションで `withdrawalSteps` を順に呼んでから `users` の行を消す。`sessions` と `accounts` は CASCADE で消える。`server.ts` の `withdrawalSteps` は空の配列。
- `http/rate-limit.ts`：`hono-rate-limiter`、IP ごと、メモリー上の数え方で、読み取りと書き込みの 2 種類。会員ごとの制限はない。
- `http/errors.ts` と `@menehune/shared` の `ERROR_HTTP_STATUS`：`bad_request`（`fields` で欄ごとのキー）、`unauthorized`、`forbidden`、`not_found`、`conflict`、`rate_limited`（`retryAfterSeconds`）。
- `routes/*.ts`：`@hono/zod-validator` と `validationHook` で検査する。`app.ts` は `.route()` をつないで `AppType` を書き出し、Web は `hc<AppType>` で型付きの呼び出しをする。
- 今日の求め方：`almanac.ts` は `now` を注入できる（テストで差し替える）。JST の日付は `@menehune/almanac-core` の `jstDateOf` などにある（API は almanac-core の本体に依存してよい）。

### Web（`apps/web`）
- `app/page.tsx`（トップ）と `app/my-posts/page.tsx` は、`PendingPage`（準備中）のまま。
- `app/calendar/[date]/page.tsx`（日の詳細）：コメントに「070 が投稿の列を足せるよう、暦と出没を 1 つの section にまとめる」とある。題名は `pendingMetadata('screen.day-detail.title')`。
- `platform/notices.ts`：`readUnreadCount(viewer)` は常に null で、中身は「posts-comments が引き継ぐ」契約。`HeaderNotices` は、null なら何も出さず、0 なら「お知らせ」と出す。
- `platform/viewer.ts`：`Viewer` は `{kind:'guest'} | {kind:'member', displayName, isAdmin}` で、受け取りの設定を持たない。`platform/member.ts` の `getMember()` は `MeView`（`settings.replyNotices` を含む）を返す。
- `features/auth-users/index.ts`：`LoginRequiredNotice` を書き出している（会員向けの画面の理由の 1 行）。
- `features/astronomy-events/dates.ts`：`todayInTokyo()` がある（Web の今日）。
- ページ送りの部品、投稿のカード、コメントのツリー、お知らせの一覧、本文のリンク化は、どれもない。
- ページの題名は `pendingMetadata` 型の `{ title }` だけ。Open Graph などの共有用のメタデータは、まだどこも出していない。
- 依存：hono、next、react、zod、workspace のパッケージだけ。リンク化のライブラリはない。

### 文言（`packages/i18n/messages`）
- モック集から 68 のキーが移っている（`post-card.*`、`comment.*`、`notice.*`、`screen.post-detail.*`、`screen.post-edit.*`、`screen.my-posts.*`、`post.status.*`、`screen.top.*` など）。モックだけのキー（`screen.post-edit.mock-note`、`screen.post-detail.comment-note`）は、本 spec で外す。
- 060 が持つ文面で、本 spec が書き直すもの（要件 14）：
  - `privacy.retention.body`（「すべての投稿とコメントを削除します」）
  - `account.withdraw.description`（「すべての投稿とコメントが消えます」）
  - `screen.settings.reply-notices` と `screen.settings.reply-notices-hint`（返信だけを前提にしている）
- `import-mock-messages.test.ts` の `LATER_SPEC_KEYS`、`LATER_SPEC_CHANGED_KEYS`、`LATER_SPEC_REMOVED_KEYS` に、本 spec の分を足す規約がある。

### E2E
- `e2e/helpers/auth.ts` の `loginAs(context, {subject?, name?})` で、会員のセッションを作れる。2 人の会員でのやりとり（返信とお知らせ）も書ける。
- `overflow.spec.ts` と `layout.spec.ts` は、準備中のページの一覧とはみ出しの対象を持つ。トップと「自分の投稿」を本物にしたら直す。

## 3. 要件と資産の対応

| 要件 | 使える資産 | 差（Missing／Unknown／Constraint） |
|---|---|---|
| 1 作成 | `requireMember`、`sameOriginGuard`、`users.default_guest_visible`、zod の検査 | **Missing**：posts の表、窓口、作成の画面。**Constraint**：対象日の上限（翌年の 12 月 31 日）を JST の今日から求める。Web と API で同じ規則にするなら `@menehune/shared` に置く（shared は依存なし） |
| 2 編集 | 同上 | **Missing**：編集の窓口と画面、`edited_at` |
| 3 削除 | — | **Missing**：論理削除の列、確かめの表示。**Unknown**：本文の保存の期間（090 と合わせる）と、消去の仕組み（定期的な処理がない） |
| 4 公開範囲 | `c.var.member` | **Missing**：表示してよいかの判定の層。**Constraint**：ページの題名とメタデータも同じ判定を通す（`generateMetadata` が会員の Cookie を付けて API を呼ぶ） |
| 5 詳細 | `getFormatDate`、`white-space: pre-wrap` | **Missing**：画面と本文のリンク化。**Unknown**：自前の正規表現にするか、ライブラリ（linkify-it など）を使うか |
| 6 一覧 | 日の詳細の section の構造 | **Missing**：トップの画面そのもの（準備中）、ページ送りの部品。**Constraint**：日の詳細の取得の失敗を、暦の表示から切り離す（要件 6.9） |
| 7 コメント | — | **Missing**：comments の表（親への参照）、ツリーの組み立て、コメントごとの位置の URL。**Constraint**：1 つの投稿に 500 件までなので、まとめて読んでメモリーで木にできる（再帰の問い合わせは要らない見込み） |
| 8 コメントの削除 | — | **Missing**：「削除されたコメント」の位置取りの規則（削除済みでない子孫があるときだけ出す） |
| 9 自分の投稿 | `LoginRequiredNotice`、`nav-items` の `/my-posts` | **Missing**：画面、コメントの件数の集計（削除済みを除く）、アイコンと凡例、ページ送り（URL に残さない、クライアントでの切り替え） |
| 10 お知らせ | `platform/notices.ts`、`HeaderNotices`、`users.reply_notices` | **Missing**：notices の表、既読、「すべて既読にする」、件数の窓口。**Constraint**：`readUnreadCount(viewer)` は受け取りの設定を知らない（窓口がオフのときに null を返すか、`getMember` を併用する）。**Unknown**：90 日での削除の仕組み。moderation-reports の通知と共有するか（brief の未決） |
| 11 回数の制限 | `hono-rate-limiter`、`rate_limited` の形 | **Missing**：会員ごとの制限。**Unknown**：DB の件数で数えるか、メモリーで数えるか |
| 12 退会 | `WithdrawalStep`、`server.ts` の `withdrawalSteps` | **Missing**：手順の実装と登録。**Constraint**：手順のあとで `users` の行が消えるので、投稿者の参照は `ON DELETE SET NULL`（または参照を持たない列）にし、行の削除を妨げない |
| 13 一時非表示 | — | **Missing**：印を受け取る形。**Unknown**：印の列を本 spec の表に置くか、090 の表を判定の層が読むか |
| 14 文言 | 060 の辞書、`content/privacy.ts` | **Constraint**：060 のキーの文面を書き直す。辞書の移行のテストの一覧を更新する |

## 4. 実装の方針の候補

### 4.1 トップの画面（要件の範囲の決め直しが必要）
- **A：本 spec がトップ全体を作る**
  - 今日の暦（040 の `AlmanacSummary`）、日月の出没（030 の `RiseSetSection`）、直近の天文現象（030）、新しい投稿を、モック集の 1:3 の 2 列に並べる。
  - ✅ トップが準備中のまま残らない。
  - ❌ 本 spec の範囲が暦と天文の配置にまで広がる。要件を足す必要がある。
- **B：本 spec は「新しい投稿」の列だけを作り、ほかの列は準備中の表示を置く**
  - ✅ 範囲が投稿に限られる。
  - ❌ 半分だけ本物のトップになり、見た目と読み上げの順が中途半端になる。
- **C：トップは別の小さな spec（または 080 の前の作業）に回し、本 spec は日の詳細と「自分の投稿」だけに一覧を出す**
  - ✅ 境界がはっきりする。
  - ❌ 要件 6.1 を外すことになり、新しい投稿の入口がなくなる。

### 4.2 表示してよいかの判定（Boundary Candidates の「可視性判定」）
- **A：判定の関数を 1 つにし、どの読み取りもそれを通す**
  - 例：`visiblePostsFor(viewer)` が条件の式を返す。投稿の一覧、詳細、件数、お知らせ、メタデータが同じ条件を使う。
  - 090 は、一時非表示の列（または表）を足し、その条件に加える。
- **B：DB のビューで判定する**
  - ✅ 漏れにくい。
  - ❌ 会員かどうかで条件が変わるので、引数を持てないビューでは書きにくい。
- 今の構成（Drizzle、API が判定する）では A が自然。

### 4.3 データの持ち方
- **posts**：id、author_id（users への参照、`ON DELETE SET NULL`）、target_date（date）、body、guest_visible、created_at、edited_at、deleted_at、deleted_reason（本人／退会）
- **comments**：id、post_id、parent_id（同じ投稿のコメントへの参照）、author_id、body、created_at、deleted_at、deleted_reason
- **notices**：id、recipient_id（`ON DELETE CASCADE`）、comment_id、kind（返信／投稿へのコメント）、created_at、read_at
- **一時非表示**：本 spec の表に `hidden_at` を置き、090 が書く形と、090 の表を判定が読む形を、design で比べる。
- 論理削除と、削除済みの表への移動の比較（brief の未決）：要件は「本文を一定の期間保存し、その期間を過ぎたら消去」なので、論理削除に、期間を過ぎたら本文を消す処理を足す形が素直。

### 4.4 定期的な処理（お知らせの 90 日、本文の消去）
- **A：API の処理の中で定期的に動かす**（起動時と一定の間隔）
  - ✅ 新しいサービスが要らない。
  - ❌ API を複数台にすると重複して動く。
- **B：Compose に一度だけ動くサービス（または CLI）を足し、ホストの cron などで呼ぶ**
  - ✅ 役割が分かれる。
  - ❌ ローカルの運用の手順が増える。
- **C：読むときに期間で除き、消去は A または B で遅れて行う**
  - 表示の正しさ（90 日を過ぎたら見せない）を、消去の仕組みから切り離せる。

### 4.5 会員ごとの回数の制限
- **A：DB で、直近 1 時間のその会員の行の数を数える**
  - ✅ API を再起動しても正しく、複数台でも同じに数える。
  - ❌ 書くたびに数える問い合わせが要る（索引で軽くできる）。
- **B：今の `hono-rate-limiter` を、会員の id を鍵にして足す**
  - ✅ 今の仕組みと同じ。
  - ❌ メモリーなので、再起動で数え直しになる。

### 4.6 全体の方針
- **Option A（今のものを広げる）**：`routes/auth-users.ts` などに足すのは、責務が混ざるので向かない。
- **Option B（新しく作る）**：`routes/posts-comments.ts`、`posts/`（判定、ツリー、回数）、`features/posts-comments/`、`schema/posts-comments.ts`。060 と同じ形。
- **Option C（Hybrid、おすすめ）**：B を基本にし、今の差し込み口に足す。
  - 差し込み口：`notices.ts` の中身、`server.ts` の `withdrawalSteps`、日の詳細の section、`nav-items`、060 の文面
  - 共通の部品：ページ送りと、本文のリンク化は、ほかの spec（090 の管理の画面など）も使える場所に置く。

### 4.1 の決定（2026-12-18）
- **B を採る**：本 spec は「新しい投稿」の節だけを作る。
- トップを準備中のページから外し、「今日の暦」と「今日と直近の天文現象」の節には、見出しと準備中の表示だけを置く。
- requirements.md の要件 6.10〜6.12 と Boundary Context に反映した。中身は後続の spec が作る。

## 5. 作業の量と危険

- **作業の量：L（1〜2 週間）**
  - 3 つの表、10 前後の窓口、5 つの画面（トップ、日の詳細の列、詳細、作成と編集、自分の投稿）、お知らせ、退会の手順、E2E が要る。
  - 060 と同じ程度か、それより大きい。
- **危険：Medium**
  - 技術は今のものの延長で、新しい外部の依存はほぼない。
  - 一方で、公開範囲の漏れを防ぐことは、画面、題名、API、お知らせ、件数のすべてにかかる。また、定期的な処理と 090 との差し込み口は、新しい形になる。

## 6. design に持ち越す調べもの（Research Needed）

1. 本文の URL のリンク化：自前の正規表現か、linkify-it などか。末尾の句読点、括弧、日本語の文字に続く URL の扱い。`rel="nofollow ugc noopener"` と新しいタブの扱い。
2. 定期的な処理の置き場所（4.4）と、削除済みの本文を残す期間（090 の通報と異議申し立ての流れ、情報流通プラットフォーム対処法での記録の要否）。
3. 一時非表示の印の持ち方（4.3）と、moderation-reports の「対象の会員への通知」を、本 spec のお知らせと共有するか。
4. 会員ごとの回数の制限の数え方（4.5）。
5. ページの題名と共有用のメタデータ：Next.js の `generateMetadata` とページの本体で、同じ API の結果を 1 回で使い回す方法（React の `cache`）。会員だけに公開の投稿を、未ログインの人の題名に出さないことの確かめ方。
6. ページ送りの部品：URL に残さない（再読み込みで 1 ページ目）切り替えを、Server Components と Client Components のどちらで持つか。日の詳細と「自分の投稿」で同じ部品にするか。
7. コメントごとの位置（`#comment-{id}`）へ移ったときに目立たせる方法と、フォーカスの扱い（読み上げ）。
8. 投稿の URL の形（例：`/posts/{id}`、`/posts/new?date=`、`/posts/{id}/edit`）と、ナビの現在地の表示（`nav-items` の判定）。
9. 対象日の上限（翌年の 12 月 31 日）と今日（JST）の規則を、Web と API の両方で同じに使う置き場所（`@menehune/shared` か、almanac-core の契約か）。

## 7. design への提案

- Option C（Hybrid）で進める。
- 表示してよいかの判定は、API の 1 つのモジュールに集める。
- `WithdrawalStep` を本 spec の結合テストで確かめる。
- design の前に、トップの範囲（4.1）を決める。A を選ぶなら、requirements.md に、トップの「今日の暦」「日月の出没」「天文現象」の列の要件を足す。

---

# Design の調べものと決定（2026-12-18、/kiro-spec-design）

## Summary
- **Feature**: `070-posts-comments`
- **Discovery Scope**: Extension（light discovery）。060 の会員の部品、020 の差し込み口、040 の日の詳細に足す。新しい外部の依存は入れない
- **Key Findings**:
  - linkify-it の安全な版（6.1.2、2026-12-14）は、公開から 4 日しかたっていない。その前の 6.1.0 には DoS の弱点（ReDoS）がある。要る機能は http と https の URL だけなので、自前の線形の走査にする
  - API は 1 台という前提（tech.md）があるので、定期的な処理は API の中の間隔のタイマーで足りる
  - 会員ごとの回数の制限は、DB の行の数で数える。トランザクションの中で、会員ごとの advisory lock を取る
- **使った steering と規則**：`tech.md`（版の固定、公開されたばかりの版を使わない、API は drizzle-orm を直接持たない、API は 1 台）、`structure.md`（可視性を 1 か所に集める、`WithdrawalStep`、`features/{spec}/`）、kiro-spec-design の design-principles、design-synthesis、design-review-gate

## Research Log

### 本文の URL のリンク化（gap の調べもの 1）
- **Context**: 要件 5.3（http と https の URL をリンクにする）、5.4（記号を解釈しない）
- **Sources Consulted**:
  - npm registry の `linkify-it`：latest は 6.1.2（2026-12-14）。6.1.1 は 2026-12-13、6.1.0 は 2026-07-22。MIT、依存は uc.micro
  - GitHub `markdown-it/linkify-it` の CHANGELOG
    - 6.1.2：ドメイン名の照合での指数的なさかのぼりによる DoS を修正
    - 6.1.1：不正な相対プロトコルのリンクの繰り返しの走査による DoS を修正
    - 6.0.0：fuzzyLink を既定で無効にした。Unicode の句読点で URL を終える（CJK の改善）
- **Findings**:
  - 6.1.0 以前には DoS がある。修正された版は、steering の「公開されたばかりの版は使わない」に当たる
  - 本 spec に要るのは、スキームの付いた http と https の URL だけ。あいまいなリンク（`example.com` だけ）、メール、IDN は要らない
- **Implications**: 自前の `linkifyText` を作る。仕様は次のとおり
  - URL に使える文字は、ASCII の非予約の文字、予約の文字、`%` だけ。日本語の文字と空白で URL を終える
  - 末尾の `.,;:!?'"` と、対になっていない `)` `]` は URL から外す
  - 長さは 2,048 文字まで
  - 量指定子を入れ子にしない、1 回の走査にする。DoS を避ける

### 定期的な処理（gap の調べもの 2）
- **Context**: お知らせを 90 日で消す（10.14）。削除済みの本文を期間が過ぎたら消去する（3.7、12.4）。リポジトリには、定期的に動く仕組みがない
- **Findings**:
  - API は 1 台（tech.md「利用回数の制限はメモリに置く」）
  - 消去の SQL は条件つきの UPDATE と DELETE なので、何度動いても同じ結果になる（冪等）
  - 表示の正しさは、読み取りの条件（作ってから 90 日以内）で保てる
- **Implications**:
  - API の起動のときと 1 時間ごとに `MaintenanceJob` を動かす。`server.ts` が始め、終わるときに止める
  - 複数台にするときは、advisory lock で 1 台だけが動くようにする（Revalidation Trigger に書く）

### 削除済みの本文を残す期間（gap の調べもの 2）
- **Context**: 3.7「通報と異議申し立て（090）への対応を踏まえて design で決める」
- **Findings**:
  - 090 の brief：通報が n 件で一時非表示、管理者がすぐに非表示、異議申し立てがある
  - 削除したあとでも、通報の判断と異議への応答のために、本文を確かめられる期間が要る
- **Implications**:
  - 180 日にする（`DELETED_CONTENT_RETENTION_DAYS`、`@menehune/shared`）
  - プライバシーポリシーの文面に同じ日数を書き、辞書の文面が定数と合うことをテストで確かめる
  - 090 が別の期間を要るなら、この定数とポリシーの文面を一緒に変える（Revalidation Trigger）

### 一時非表示の印と、通知の共有（gap の調べもの 3）
- **Findings**:
  - 印を 090 の表に置くと、本 spec の可視性の判定が下流の 090 に依存し、依存の向きが逆になる
  - お知らせ（本 spec）と、090 の「対象の会員への通知」は、送る相手も表示の形も違う
- **Implications**:
  - `posts.hidden_at` と `comments.hidden_at` を本 spec の表に置く。090 は本 spec の `ModerationFlags`（`setPostHidden`、`setCommentHidden`）を呼んで書く
  - お知らせの表は本 spec の返信とコメントのものだけにし、090 とは共有しない。090 は自分の通知を持ち、ヘッダーの件数を合わせるなら `notices.ts` の差し込み口で足す（Revalidation Trigger）

### 会員ごとの回数の制限（gap の調べもの 4）
- **Findings**:
  - `hono-rate-limiter` はメモリーに数え、IP を鍵にしている。会員ごとの 1 時間の窓を、再起動のあとも正しく保つには、DB の行が正確
- **Implications**:
  - 作成のトランザクションの中で、`pg_advisory_xact_lock(会員と種類から作る鍵)` を取ってから、直近 1 時間の行の数を数える
  - 上限なら `rate_limited`（429）と `retryAfterSeconds`（窓の中でいちばん古い行が窓から出るまでの秒数）を返す
  - 削除した行も数える（削除で上限を回避できないようにする。要件 11.5 は「削除の操作を数えない」の意味）

### ページの題名と共有用のメタデータ（gap の調べもの 5）
- **Findings**:
  - Next.js では、`generateMetadata` とページの本体が同じ関数を React の `cache` で包めば、1 回の要求で API を 1 回だけ呼ぶ
  - 今のアプリは、Open Graph の情報を出していない
- **Implications**:
  - `loadPostDetail(id)` を `cache` で包む
  - 題名は、状態が `visible` のときだけ表示名と対象日を含める
  - `description` と `openGraph` は設定しない（本文を出さない）

### ページ送り（gap の調べもの 6）
- **Findings**:
  - ページを URL に残さない（9.4）ので、Server Components の searchParams では切り替えられない
  - 日の詳細（6.3）と「自分の投稿」の 2 つの一覧（9.3）は、同じ振る舞いになる
- **Implications**:
  - 1 ページ目はサーバで描く。2 ページ目からは、ブラウザが API を呼ぶ
  - 共通の部品 `Pager` と、フック `usePagedList` を `components/pager/` に置く
  - ページを変えたら、一覧の見出しにフォーカスを移す（モック集の `mk-pager` と同じ）

### コメントの位置（gap の調べもの 7）
- **Implications**:
  - コメントの要素の id を `comment-{id}` にし、`tabIndex=-1` を付ける
  - 部品の `CommentFocus` が、読み込んだときと hash が変わったときに、その要素へ移ってフォーカスを置き、目立たせる印（`data-targeted`）を付ける
  - 印の見た目は CSS の `:target` とトークンで描く

### URL の形（gap の調べもの 8）
- **Implications**:
  - `/posts/new?date=YYYY-MM-DD`、`/posts/{id}`、`/posts/{id}/edit`
  - ナビの現在地は、`/posts/*` に付けない（`nav-items` の対象の外）

### 今日と対象日の規則（gap の調べもの 9）
- **Implications**:
  - `@menehune/shared` の `posts.ts` に、`todayInJst`、`targetDateRange`、`isAllowedTargetDate`、本文の検査、上限の定数を置く
  - shared は何にも依存しない。Intl だけを使う
  - Web と API が同じ規則を使う

## Architecture Pattern Evaluation

| Option | Description | Strengths | Risks / Limitations | Notes |
|--------|-------------|-----------|---------------------|-------|
| 可視性の関数（採用） | `visibility.ts` が、SQL の条件と、行の状態の分類の両方を持つ | 一覧、件数、詳細、お知らせが同じ規則になる。090 は列を書くだけ | SQL と分類の 2 つの表し方がずれる恐れ | 同じ fixture で両方を確かめるテストを置く |
| DB のビュー | 可視性をビューで表す | 漏れにくい | 閲覧者で条件が変わるので、引数のないビューに向かない | 不採用 |
| 090 の表を読む | 印を 090 が持つ | 090 の自由度が高い | 上流が下流に依存する | 不採用 |

## Design Decisions

### Decision: リンク化は自前で作る
- **Context**: 5.3、5.4
- **Alternatives Considered**:
  1. linkify-it 6.1.2：公開されたばかり
  2. linkify-it 6.1.0：DoS の弱点がある
  3. 自前の走査
- **Selected Approach**: 3。`features/posts-comments/linkify.ts` の純粋な関数が、文字列を `{text}|{url}` の並びに分け、React の要素で描く（`dangerouslySetInnerHTML` を使わない）
- **Rationale**: 要る範囲が狭い。依存を増やさずに、線形の走査で DoS を避けられる
- **Trade-offs**: IDN、スキームのない URL、URL の中の日本語は、リンクにならない（URL はそこで終わる）
- **Follow-up**: 単体テストで、句読点、括弧、日本語の直後、長い入力（10,000 文字）の時間を確かめる

### Decision: 一般化（ページつきの一覧）
- 日の詳細の投稿、「自分の投稿」の投稿の一覧、お知らせの一覧は、どれも「30 件ごと、URL に残さない、見出しにフォーカス」の一覧になる。窓口の形は `{ items, total, page, pageSize }` にそろえ、Web は 1 つの `usePagedList` で扱う

### Decision: 単純化
- コメントのツリーは、1 つの投稿に 500 件までなので、投稿ごとにまとめて読み、API の純粋な関数で木にする。再帰の問い合わせ、materialized path、コメントのページ送りは作らない
- お知らせは、1 つのコメントにつき受け取る人が 1 人までになる。返信は返信先の筆者、直接のコメントは投稿者に届き、自分のコメントへの返信は投稿者に届かない。そのため `UNIQUE(recipient_id, comment_id)` だけで、重複を防げる（10.4）
- 削除済みの表への移動はせず、論理削除の列と、期間が過ぎたら本文を null にする処理にする

## Risks & Mitigations
- 公開範囲の漏れ：一覧、件数、詳細、題名、お知らせが、同じ `visibility.ts` を通るようにする。会員だけに公開の投稿を、未ログインで読む結合テストと E2E を、窓口ごとに置く
- 定期的な処理が動かない：表示は読み取りの条件で保つ。処理の結果（消した件数）をログに出す
- 同時の作成で上限を超える：会員ごとの advisory lock を取る
- コメントが 500 件に同時に達する：投稿の行を `FOR UPDATE` で取ってから数える

## References
- [linkify-it (npm)](https://www.npmjs.com/package/linkify-it) — 版と公開日
- [markdown-it/linkify-it CHANGELOG](https://github.com/markdown-it/linkify-it/blob/master/CHANGELOG.md) — 6.1.1、6.1.2 の DoS の修正
- [Next.js generateMetadata](https://nextjs.org/docs/app/api-reference/functions/generate-metadata) — `cache` で、データの取得を共有する
