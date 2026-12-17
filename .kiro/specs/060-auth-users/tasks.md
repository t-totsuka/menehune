# Implementation Plan

> **進め方の前提**
> - 依存の向き（shared の規則 → DB の表 → API の認証と会員 → API の窓口 → Web の基盤 → Web の画面 → E2E）の順に積む。Web は `better-auth` と `@menehune/db` に依存せず、API の `AppType` と fetch だけで呼ぶ
> - 依存の追加と検査は、コンテナの中の pnpm で行う（`docker compose run --rm --no-deps deps pnpm add …`、`docker compose run --rm -w /workspace api pnpm …`）。ホストの pnpm は使わない
> - `mockups/` は読むだけで書き換えない
> - Google との実際の通信は自動のテストでは確かめない。自動のテストは、テスト専用のログイン（`AUTH_TEST_LOGIN=enabled`）で会員を作る
>
> **並列化の注意**
> - 辞書（`messages/*.json`）を変えるのは 1.3 だけ。以降のタスクで足りないキーに気づいたら、1.3 の一覧に入っているかを確かめ、入っていなければ設計に戻る
> - `apps/api/src/app.ts` と `server.ts` を変えるのは 2.6 と 2.7 だけ（順に行う）。API の窓口のファイル `routes/auth-users.ts` も 2.6 → 2.7 の順に書く
> - 準備中のページの一覧を持つ部品のテスト（`Pages.test.tsx`）は、ページを置き換える 4.2 と 4.3 がそれぞれ直す（並列にしない）。準備中のページや未ログインの前提を持つ既存の E2E（`e2e/layout.spec.ts`、`e2e/preferences.spec.ts`、`e2e/overflow.spec.ts`）を直すのは 5.3 だけ
> - `apps/web/src/app/layout.tsx` を変えるのは 4.7 だけ

- [x] 1. 基盤：共有の規則、DB の表、文言、依存と環境変数
- [x] 1.1 表示名と位置の精度の共有の規則を作る
  - 位置の精度の 5 つの値（正確な位置、約 1 km、市区町村、都道府県、国の順）と既定値（市区町村）、値かどうかの判定を、共有のパッケージに置く
  - 表示名の検査（前後の空白を除いて 1〜30 文字。コードポイントで数える）と、先頭から 30 文字に切る処理を作る
  - セッションの Cookie の名前（接頭辞 `menehune`。HTTPS では `__Secure-` 付き）を定数として置く
  - 完了状態：単体テストで、空白だけ、30 文字ちょうど、31 文字、絵文字と結合文字を含む名前、前後の空白の除去がそれぞれ期待どおりになり、`pnpm typecheck` と `pnpm test` が通る
  - _Requirements: 6.3, 6.5, 8.3_

- [x] 1.2 会員、セッション、アカウント、検証の表と構造の変更を作る
  - 1.1 の位置の精度の値を、既定の位置の精度の列の検査の制約に使う（そのため 1.1 と並列にしない）
  - 設計の Physical Data Model のとおりに 4 つの表を定義する。会員の表に、言語、既定の公開範囲、既定の位置の精度、返信のお知らせの列と、それぞれの既定値（ja、公開する、市区町村、オン）と検査の制約を置く。表示名は一意にしない
  - アカウントは (提供元, Google の識別子) を一意にし、セッションとアカウントは会員の削除で消える（`ON DELETE CASCADE`）ようにする
  - 退会の処理が使うトランザクションの型を、DB のパッケージから書き出す
  - `pnpm db:generate` で構造の変更の SQL を作り、Compose の `migrate` で適用する
  - 完了状態：`migrate` が新しい変更を適用して記録し、2 回目は飛ばす。結合テストで、会員を消すとそのセッションとアカウントが消えること、同じ (提供元, 識別子) のアカウントを 2 つ作れないこと、既定値が入ることを確かめる
  - _Boundary: AuthSchema_
  - _Depends: 1.1_
  - _Requirements: 1.3, 2.1, 3.3, 6.6, 8.2, 8.4, 8.6, 10.6_

- [x] 1.3 (P) 本 spec の文言を日英の辞書に足し、モック用の注記を消す
  - 足すキー：ログインの取り消しと失敗とログアウトの失敗（`auth.login.canceled`、`auth.login.failed`、`auth.logout.failed`）、表示名の条件（`auth.display-name.invalid`）、受け取らない情報のメールアドレス（`screen.login.not-received.email`）、アカウントの区画の見出しと保存の失敗（`screen.settings.account`、`screen.settings.save-failed`）、言語を会員の設定に保存できないこと（`toggle.lang.not-synced`）、既定の表示名（`member.default-name`：「ユーザ」／"User"）、退会の説明・ボタン・確認・キャンセル・失敗・完了（`account.withdraw.*`、`account.withdrawn`）、プライバシーポリシーの 4 章の本文（`privacy.collected.body`、`privacy.purpose.body`、`privacy.retention.body`、`privacy.cookies.body`。文面は設計の PrivacyContent のとおり）
  - 使わなくなるモック用の注記のキー（`screen.login.mock-note`、`screen.settings.mock-note`）を両方の辞書から消す
  - 完了状態：`pnpm check` の辞書の検査が通り、上のキーが日英の両方にあり、消したキーがどこからも参照されていない
  - _Boundary: i18n の辞書_
  - _Requirements: 1.6, 1.7, 1.10, 2.3, 2.4, 6.2, 6.4, 6.10, 6.11, 6.12, 7.7, 10.1, 10.7, 10.10_

- [x] 1.4 (P) Better Auth の依存、API の環境変数、依存の規則を整える
  - API に `better-auth` を 1.7.29 に固定して足す
  - API の環境変数に、公開の Web の origin、追加で許す origin、認証の秘密（32 文字以上）、Google のクライアントの ID と秘密、管理者の Google の識別子の一覧（任意）、テスト専用のログインの有効・無効（任意、既定は無効）を足す。本番（`NODE_ENV=production`）でテスト専用のログインを有効にすると起動を止める
  - `.env.example` に、変数ごとの説明とローカル用の値（テスト専用のログインは有効、E2E のブラウザの origin を追加の origin に）を書く。手順書に、既存の `.env` の直し方、Google の OAuth のクライアントの作り方（リダイレクト URI）、管理者の識別子の調べ方、手動のログインの確認の手順を書く
  - 静的解析の規則を変え、API から i18n のパッケージを実行時に読めるようにする（規則のテストも直す）
  - 完了状態：環境変数の単体テストで、秘密が短い、origin が URL でない、本番でテスト専用のログインが有効のときに変数の名前を出して止まり、値を出さない。`pnpm lint` と規則のテストが通り、Compose の `api` が新しい `.env` で healthy になる
  - _Boundary: EnvConfig_
  - _Requirements: 3.5, 9.2, 9.4_

- [x] 2. API：認証、会員、操作の制限、窓口
- [x] 2.1 会員の作成のときの値を決める純粋な関数を作る
  - 要求の言語の Cookie と Accept-Language から、Web と同じ規則で言語を決める
  - 表示名の初期値を、Google の名前の先頭から 30 文字にし、名前がなければその言語の既定の表示名（辞書）にする
  - 作成の前に使う値を作る：入力のメールと画像を捨て、メールを Google の識別子を含まない無作為の仮の値（`{UUID}@member.invalid`）に、画像を null、メールの確認を false に必ず置き換える。Google のプロフィールの写像も同じ形を返す
  - 完了状態：単体テストで、本物らしいメールと画像を渡しても仮のメールと null になり、仮のメールに識別子が含まれず、31 文字の名前が 30 文字になり、名前がないとき ja は「ユーザ」・en は "User" になり、Cookie、Accept-Language、既定の順で言語が決まる
  - _Requirements: 2.1, 2.2, 6.2, 7.5_

- [x] 2.2 Better Auth を、保存を最小にした構成で作る
  - 設計の「Better Auth の構成」の表のとおりに作る：Web の origin を基準の URL にし、Drizzle のアダプタをトランザクション付きで使い、ID を uuid にし、IP の記録、Better Auth の利用回数の制限、テレメトリを止め、期限を 30 日と 1 時間、延長の間隔を 1 時間にし、Cookie の接頭辞を固定する
  - Google は既定のスコープを外して `openid profile` だけを求め、2 回目からのログインでトークンも表示名も上書きしない
  - 作成の前のフックで、会員の値（2.1）、アカウントのトークンと期限と scope を null、セッションの IP と User-Agent を null にする。設定の列は Better Auth の窓口から変えられない追加の列として宣言する。失敗の戻り先を Web のログインの画面にする。Better Auth のログは既存のロガーに渡し、ID トークン、Cookie の値、Google の識別子をログに出さない
  - 要求を受けて応答を返す処理、期限を延ばすかどうかを選べるセッションの読み取り、セッションの Cookie を消す値を、設計の AuthService の形で提供する
  - 完了状態：結合テストで、Google の認可の URL を作らせると、スコープが `openid profile` で `email` を含まず、リダイレクト URI が Web の origin の `/api/auth/callback/google` になる。偽のセッションの Cookie と期限切れのセッションの読み取りが「なし」になる
  - _Requirements: 1.2, 1.4, 2.1, 2.2, 3.1, 3.2, 3.4, 3.5, 3.6, 4.2_

- [x] 2.3 テスト専用のログインを作り、保存される行を確かめる
  - 有効なときだけ登録する Better Auth のプラグインとして、Google の識別子と名前を受け取り、同じアカウントがあればその会員で、なければ本番と同じ作成の処理（作成の前のフックを通る）で会員を作ってセッションの Cookie を付ける窓口を作る。わざと本物らしいメールと画像をフックに渡す
  - 完了状態：結合テストで、初回のログインの会員の行が、表示名（Google の名前の先頭 30 文字）、要求の Cookie の言語、既定値、仮のメール、画像なしになり、アカウントのトークンと scope、セッションの IP と User-Agent が null になる。同じ識別子の 2 回目で行が増えず、編集した表示名が保たれ、セッションの行は端末（ログイン）ごとに別になる。無効のときは窓口がない
  - _Requirements: 1.3, 1.4, 2.1, 2.2, 3.3, 6.2, 7.5, 8.2, 8.4, 8.6_

- [x] 2.4 (P) 会員の読み取り、設定の保存、退会を作る
  - 会員を、会員の表と Google のアカウントから 1 回の問い合わせで読み、識別子が管理者の一覧にあるかで管理者かどうかを決める（列は持たない）。返す会員に識別子を含めない
  - 本人の設定（表示名と 3 つの既定値）と言語を保存する。行がなければ「なし」を返す
  - 退会は、1 つのトランザクションで、登録された退会の処理（後続の spec が足す。本 spec では空）を順に呼んでから会員の行を消す。どれかが失敗したら全体を戻す。後続の spec のための退会の処理の型を書き出す。退会は会員の ID（uuid）だけを付けて記録する
  - 完了状態：結合テストで、管理者の一覧の有無で管理者かどうかが変わり、一覧から外すと次の読み取りで一般の会員になる。読み取りの結果に識別子がない。退会でアカウントとすべてのセッションが消える。失敗する退会の処理を登録すると、会員、アカウント、セッションのどれも消えない
  - _Boundary: MemberStore_
  - _Depends: 1.2_
  - _Requirements: 2.6, 9.1, 9.2, 9.3, 10.3, 10.4, 10.5, 10.6, 10.9_

- [x] 2.5 セッションから会員を読むミドルウェアと、操作の制限を作る
  - セッションの Cookie から会員を読み、要求の文脈に置く（期限は延ばさない）。無効なセッションは未ログインとして扱う
  - 会員でなければ 401（ログインが必要）、管理者でなければ 403（権限がない）で答え、データを変えない制限を作る
  - GET、HEAD、OPTIONS 以外の要求で、Origin が許す origin になければ、Content-Type によらず 403 で拒む検査を作る
  - 完了状態：単体テストで、未ログインの変更の要求が 401、一般の会員の管理者向けの要求が 403、Origin のない・他の origin の JSON の要求が 403、許す origin の要求が通り、会員の文脈に設定の値が入る
  - _Depends: 2.2, 2.4_
  - _Requirements: 3.5, 3.6, 8.8, 9.5, 9.6_

- [x] 2.6 Better Auth の窓口の許可の一覧と、会員の読み取りの窓口を API に組み込む
  - ログインの開始、Google からの戻り、ログアウト、（有効なときだけ）テスト専用のログインだけを Better Auth に通し、ほかの Better Auth の窓口は 404 にする
  - 会員を返す窓口（未ログインは会員なし。期限を延ばさない）と、ブラウザから呼ぶセッションの延長の窓口（延長したときだけ Cookie を付け直し、本文を返さない）を作る
  - API のアプリの依存に、認証、会員の読み書き、許す origin、退会の処理の一覧を足し、サーバの起動で作って渡す。アプリの型に新しい窓口が載る
  - 完了状態：結合テストで、`/api/auth/get-session` と `/api/auth/update-user` が 404、会員の窓口の応答に識別子もトークンも含まれない、延長の間隔を過ぎたセッションで延長の窓口が DB の期限と Cookie の Max-Age を延ばし、会員の窓口では延びない。ログアウトでその端末のセッションだけが消える。`pnpm typecheck` が通る
  - _Requirements: 1.1, 2.6, 3.2, 3.4, 3.6, 4.2, 9.4_

- [x] 2.7 設定、言語、退会の窓口を作る
  - 本人の設定をまとめて保存する窓口（表示名は共有の規則で検査し、誤りは表示名の欄の誤りとして 400）、言語を保存する窓口、退会の窓口（成功でセッションの Cookie を消す）を作る。どれも会員の ID を入力に持たず、他のサイトからの要求と未ログインを拒む
  - 完了状態：結合テストで、前後の空白を除いて保存され、31 文字と空白だけで 400 と欄の誤り、未ログインで 401、他の origin で 403、本人の行だけが変わる。退会のあと同じ識別子でテスト専用のログインをすると、初期値の新しい会員になる
  - _Requirements: 6.3, 6.5, 6.8, 7.1, 9.5, 9.7, 10.3, 10.6, 10.8_

- [x] 3. Web の基盤：会員の読み取り、戻り先、ログインの完了、言語とテーマの選択
- [x] 3.1 (P) 戻り先の検査と、言語の Cookie の属性を共通にする
  - API に依存しないので、2 の完了を待たずに始めてよい
  - 戻り先を、`/` で始まり、`//` や `/\` で始まらず、制御文字を含まず、ログインの画面とその下でない相対パスだけに限る処理と、ログインの画面への URL を作る処理を作る
  - 言語とテーマの Cookie の属性（1 年、Path=/、SameSite=Lax、HttpOnly なし、HTTPS なら Secure）を、Server Action と Route Handler の両方が使える 1 か所に移す。Server Action の振る舞いは変えない
  - 完了状態：単体テストで、`//evil`、`/\evil`、`https://…`、制御文字、`/login`、`/login/complete` が拒まれ、`/settings?x=1` が通る。既存の言語とテーマの保存のテストが変わらずに通る
  - _Boundary: ReturnTo, PreferenceCookie_
  - _Requirements: 1.5, 5.6_

- [x] 3.2 サーバの描画で会員を読み、ログイン状態の差し込み口の中身にする
  - サーバ用の API のクライアントが、受けた要求の Cookie を API に渡すようにする
  - 会員を要求ごとに 1 回だけ読む処理を作る。セッションの Cookie がなければ API を呼ばずに未ログイン、呼び出しは 2 秒で打ち切る
  - 差し込み口のログイン状態を、この結果から作る（会員なら表示名と管理者かどうか）。失敗と打ち切りは従来どおり未ログインになる
  - 完了状態：部品のテストで、Cookie がないと API を呼ばない、会員の応答でヘッダーに表示名と設定、帯が出ない、API が失敗・応答しないと未ログインの表示で描かれる（2 秒で進む）。既存のヘッダーと帯のテストが通る
  - _Depends: 2.6_
  - _Requirements: 2.6, 5.1, 5.2, 5.3, 5.4, 5.7_

- [x] 3.3 ログインの完了の Route Handler を作る
  - ログインの完了で会員を読み、端末の言語の Cookie を会員の言語に合わせてから、検査した戻り先（なければトップ）に移す。会員でなければログインの画面に失敗として戻す。会員の読み取りに失敗したら、言語を合わせずに戻り先に移す
  - 完了状態：単体テストで、会員の言語が en のとき `locale=en` の Cookie を付けて戻り先へ 303、外部の URL の戻り先はトップへ、会員でなければ `/login?error=…` へ移る
  - _Requirements: 1.5, 5.6, 7.4_

- [x] 3.4 (P) 言語とテーマの選択の共通の振る舞いを作り、ヘッダーの切り替えに使う
  - 言語の選択：従来の Cookie の保存と確かめの手順のあと、会員なら会員の言語も保存し、失敗しても画面の言語を保って「ほかの端末に反映できなかった」を出す。未ログインなら API を呼ばない
  - テーマの選択：従来の振る舞い（すぐに切り替え、その端末だけに保存、サーバから届いた値に合わせる）を共通にする
  - ヘッダーの言語とテーマの切り替えを、この 2 つを使う形に直し、ヘッダーから会員かどうかを渡す。見た目と未ログインのときの振る舞いは変えない
  - 完了状態：部品のテストで、会員のときだけ言語の保存の API を呼び、その失敗で `toggle.lang.not-synced` が出て画面の言語は変わったまま、Cookie を書けないときは従来の `toggle.lang.not-saved` が出る。既存の切り替えのテストが通る
  - _Boundary: ChoiceHooks, LocaleSwitch, ThemeSwitch, SiteHeader_
  - _Depends: 2.7_
  - _Requirements: 7.1, 7.2, 7.3, 7.6, 7.7_

- [x] 4. Web の画面：ログイン、設定、プライバシーポリシー、共通レイアウト
- [x] 4.1 会員向けの画面の理由の 1 行の部品を作る
  - 画面の見出し、理由の 1 行、ログインへのリンク（戻り先付き）だけを描き、入力や操作を描かない部品を作り、後続の spec が使えるように書き出す
  - 完了状態：部品のテストで、見出しと理由の 1 行と `/login?next=…` へのリンクだけが描かれる
  - _Requirements: 5.5, 5.6_

- [x] 4.2 「ログイン」の画面を作る
  - 準備中のページを置き換え、案内、Google でログインするボタン、受け取る情報（識別子と表示名）と受け取らない情報（パスワード、ほかの Google のサービスのデータ、位置情報、メールアドレス）の一覧、プライバシーポリシーへのリンクを描く
  - ボタンはログインの開始の窓口を呼び（戻り先とエラーの戻り先をログインの完了と、この画面に）、返った URL に移る。呼び出しの失敗は失敗の表示にし、二重に押せないようにする
  - `error=access_denied` は取り消し、ほかの `error` は失敗ともう一度試せることを表示する。会員が開いたときは、ボタンの代わりに「すでに {表示名} さんとしてログインしています。」とトップと設定へのリンクを描く。モック用の注記は描かない
  - 部品のテストの準備中のページの一覧から、ログインを外す
  - 完了状態：部品のテストで、未ログインのボタンと一覧（メールの項目を含む）、取り消しと失敗の表示、会員の「すでにログイン」とリンクが日英で描かれ、注記がない。ボタンを押すと開始の窓口に戻り先付きで送る
  - _Depends: 3.1_
  - _Requirements: 1.1, 1.6, 1.7, 1.8, 1.9, 1.10, 2.3_

- [x] 4.3 「設定」の画面の骨格と、表示の区画を作る
  - 準備中のページを置き換える。未ログインなら理由の 1 行の部品（設定の見出し、`screen.settings.login-required`、戻り先 `/settings`）だけを描き、会員ならプロフィール、表示、投稿の既定値、お知らせ、アカウントの区画をこの順に描く
  - 表示の区画に、言語とテーマのラジオのグループを置き、3.4 の共通の振る舞いを使う。ヘッダーの切り替えと同じ値になる
  - 部品のテストの準備中のページの一覧から、設定を外す
  - 完了状態：部品のテストで、未ログインでは入力が 1 つもなく理由の 1 行とリンクだけ、会員では 5 つの区画が順に並び、言語のラジオを選ぶと言語の選択が呼ばれる。モック用の注記がない
  - _Depends: 3.2, 3.4, 4.1_
  - _Requirements: 5.5, 6.1, 6.11, 6.12, 7.1, 7.2, 7.3_

- [x] 4.4 表示名、投稿の既定値、お知らせの入力と保存を作る
  - 表示名の入力欄（ほかの人に表示されることの案内）、既定の公開範囲の 2 択、既定の位置の精度の 5 段階（項目ごとの説明付き）、返信のお知らせのチェックボックスを、1 つのフォームの状態に持つ。投稿の既定値が新しい投稿の初期値で投稿ごとに変えられることを示す
  - 保存のボタンでだけ設定の窓口を呼ぶ。送る前に表示名を検査し、誤りなら送らずに欄の近くに条件を出す。成功で「保存しました。」を出してヘッダーの表示名を新しくし、失敗で入力を保ったまま保存できなかったことを出す
  - 完了状態：部品のテストで、保存を押すまで API を呼ばない、31 文字と空白だけで送らずに条件を出す、失敗で入力が残る、成功で保存の表示が出る。位置の精度が 5 つの順に並び、初期値が会員の値になる
  - _Requirements: 6.3, 6.4, 6.5, 6.7, 6.8, 6.9, 6.10, 8.1, 8.3, 8.5, 8.7_

- [x] 4.5 ログアウトと退会を作る
  - アカウントの区画に、ログアウトのボタン（押すとログアウトの窓口を呼び、トップを読み直す。言語とテーマの Cookie には触れない）を置く。ヘッダーには置かない
  - 退会のボタンと、消えるもの（表示名、設定、すべての投稿とコメント）と元に戻せないことの説明を置く。押すと確認の dialog を出し、確認で退会の窓口を呼ぶ。成功でトップ（退会の知らせ付き）に移り、失敗で退会できなかったことを出してログインのまま残る
  - 完了状態：部品のテストで、確認でキャンセルすると API を呼ばない、確認で退会の窓口を呼ぶ、失敗の表示が出る、ログアウトの失敗の表示が出る
  - _Requirements: 4.1, 4.3, 4.4, 10.1, 10.2, 10.7, 10.10_

- [x] 4.6 (P) プライバシーポリシーの 4 章を埋める
  - 取得する情報、利用の目的、保存の期間と削除、Cookie の章に、本 spec の文面のキーを結び付ける。位置情報、第三者への提供、お問い合わせの章は準備中のまま
  - 完了状態：部品のテストで、4 章に本文、3 章に準備中の表示が出る
  - _Boundary: PrivacyContent_
  - _Requirements: 2.4, 2.5_

- [x] 4.7 共通レイアウトに、セッションの延長と退会の知らせを置く
  - 会員のとき、描画とページの移動のたびにセッションの延長の窓口を呼ぶ部品（何も描かない。失敗は無視する）を置く
  - URL に退会の知らせがあるときだけ「退会しました」を読み上げ付きで出す部品を、Suspense の中に置く
  - 完了状態：部品のテストで、会員のときだけ延長の窓口を呼び、ページの移動で再び呼ぶ。`?account=withdrawn` のときだけ知らせが出る。`pnpm typecheck`、`pnpm lint`、`pnpm test` がすべて通る
  - _Depends: 2.6_
  - _Requirements: 3.2, 10.7_

- [x] 5. 検証：E2E と回帰
- [x] 5.1 ログイン、戻り先、会員向けの画面の E2E を作る
  - テスト専用のログインで Cookie を作る E2E の補助（Origin を付けて送る）を作る
  - ログインのボタンで Google へ移る要求を遮断し、スコープが `openid profile` で `email` を含まないことを確かめる。取り消しと失敗の URL の表示を確かめる
  - 未ログインで設定を開くと理由の 1 行とログインへのリンクだけが出て帯があり、ログインの画面には帯がない。テスト専用のログインのあとログインの完了を通ると設定に戻り、ヘッダーに表示名と設定が出て帯がない
  - 完了状態：`docker compose --profile e2e run --rm e2e e2e/auth-users.spec.ts` のこの範囲のテストが通り、コンソールの警告がない
  - _Requirements: 1.1, 1.5, 1.6, 1.7, 1.8, 1.9, 2.2, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_

- [x] 5.2 設定、言語、ログアウト、退会の E2E を作る
  - 表示名と既定値を保存し、再読み込みと同じ会員の別の文脈（2 つ目のセッション）で同じ値になり、ヘッダーの表示名が変わる
  - ヘッダーで英語に切り替えると、別の文脈で同じ会員としてログインしたとき英語で表示される。設定の画面のラジオとヘッダーが同じ値になる
  - ログアウトでトップに移り未ログインの表示になり、言語とテーマが保たれ、別の文脈のセッションは残る
  - 退会の確認をキャンセルすると何も起きず、確認するとトップに知らせが出て、すべての文脈が未ログインになり、同じ識別子でログインし直すと初期値の会員になる
  - 完了状態：上のテストが通り、コンソールの警告がない
  - _Requirements: 3.1, 3.3, 4.2, 4.3, 4.4, 6.8, 6.9, 7.1, 7.3, 7.4, 10.2, 10.6, 10.7, 10.8_

- [x] 5.3 既存の E2E を直し、閲覧とはみ出しの回帰を確かめる
  - ログインと設定を準備中のページとして扱っている既存の E2E を、本物の画面に合わせて直す
  - 未ログインと会員で、トップ、暦、天文現象、星図、出典、プライバシーポリシーが同じ見出しで表示されることと、プライバシーポリシーの 4 章に本文、3 章に準備中が出ることを確かめる
  - はみ出しの検査（360〜1920px、日英、ライトとダーク）に、ログインと設定（未ログインと会員）を加える
  - 完了状態：`docker compose --profile e2e run --rm e2e` の E2E がすべて通る
  - _Requirements: 2.4, 2.5, 9.8_

## Implementation Notes
- 1.1：`truncateDisplayName` は 30 コードポイントに切ったあと末尾の空白も除く（切った結果が必ず `checkDisplayName` を通るように。6.2 の初期値が 6.3 を満たす）。文字数はコードポイントで数えるので、結合文字（例：か＋濁点の結合文字）は 2 と数える
- 1.2：Better Auth 1.7.29 は、pg のアダプタで `generateId: 'uuid'` のとき id を渡さずに挿入し、DB の既定値に任せる（`@better-auth/core` の get-id-field：`shouldGenerateId = !supportsUUIDs`）。そのため 4 つの表の id は `DEFAULT gen_random_uuid()`。設計の Physical Data Model も直した。結合テストは id を渡さない挿入で確かめる
- 1.2：構造の変更を足すと、migrator と migrate-cli の結合テストは `_journal.json` から tag と件数を読むので、直さなくてよい。会員の表と同じ 4 つの表は `@menehune/db` からも書き出している（2.2 のアダプタ用）。言語の一覧は db が i18n を読めないので、db の中の定数にした
- 1.3：退会の文言は `account.withdraw.{title,description,button,confirm-title,confirm-body,confirm,failed}` と `account.withdrawn`。キャンセルは既存の `button.cancel` を使う。辞書のキー集合は `packages/i18n/scripts/import-mock-messages.test.ts` の `LATER_SPEC_KEYS` でも確かめているので、キーを足す spec はそこにも足す
- 1.4：`.env` を変えたあとは `docker compose restart` ではなく `docker compose up -d` で作り直す（restart は `.env` を読み直さない）。API の環境変数は `loadApiEnv` の `ApiEnv` にあり、`WEB_ORIGIN`、`TRUSTED_WEB_ORIGINS`（`WEB_ORIGIN` を先頭に含む）、`ADMIN_GOOGLE_SUBS`（ReadonlySet）、`AUTH_TEST_LOGIN`、`NODE_ENV` を後のタスクはここから読む（キーは大文字のまま）
- 2.1：言語の Cookie の名前 `locale` は、Web の `apps/web/src/platform/preference-values.ts` と API の `apps/api/src/auth/profile.ts` の両方に書いてある（API は web を読めない）。名前を変えるときは両方を直す
- 2.2：`createAuth(db, config, logger)` はロガーを 3 つ目の引数に取る（設計も直した）。2.6 の server.ts で渡す。Better Auth 1.7.29 は `NODE_ENV=test` のとき Origin の検査を既定で止めるので、`advanced.disableOriginCheck: false` を明示している。Better Auth の Origin の検査は Cookie のある要求だけなので、Cookie のない POST は 2.5 の sameOriginGuard で覆い、2.6 で `/api/auth/*` にもガードを掛ける
- 2.2：`readSession(..., { refresh: true })` は、延長の直前に別の要求がセッションを消すと Better Auth が `APIError('UNAUTHORIZED')` を投げる。2.6 の延長の窓口では、これを none（204 か 401）として扱うかを決める
- 2.3：テスト専用のログインの本文は `{ subject, name? }`（`sub` ではない）。E2E の補助はこの形で送る。窓口はプラグインを登録したときだけあるので、2.6 の許可の一覧でも有効なときだけ通す
- 2.4：apps/api に drizzle-orm を直接足すと、better-auth の peer（kysely）付きの別のコピーになり、`@menehune/db` の表と型が合わない。演算子（`and`、`eq`）は `@menehune/db` から import する。`createMemberStore` は `logger` も取り（設計も直した）、2.6 の server.ts で渡す
- 2.6：Origin の検査は `/api/auth/*` 全体ではなく、許可した変更の道（sign-in/social、sign-out、test-only/sign-in）ごとに掛ける（許可しない道は 404 のまま。callback/google の POST は GET へ移すだけ）。memberMiddleware は会員を読む道ごとに use する（2.7 も同じ）。テストで AppDeps を作るときは `apps/api/src/test-support.ts` の `testAppDeps` を使う
- 3.1：戻り先は `apps/web/src/platform/return-to.ts` の `safeReturnPath` と `loginHref`（`loginUrl` ではない）。言語とテーマの Cookie の属性は `platform/preference-cookie.ts` の `preferenceCookieOptions(headers)` を使う（Route Handler でも同じ）
- 3.2：会員は `apps/web/src/platform/member.ts` の `getMember()`（React の cache、2 秒で打ち切り、失敗は投げる）で読む。`MeView` もここにある。サーバ用の API のクライアントは受けた Cookie をそのまま API に渡す。Vitest では cache が素通りなので、要求ごとに 1 回であることは E2E で確かめる
- 3.3：Next 16 の `NextResponse.redirect` は相対の URL を拒むので、Web のリダイレクトは `new NextResponse(null, { status: 303, headers: { location } })` で相対パスの Location を返す（内部のホストを漏らさない）。ログインの開始（4.x）の callbackURL は `/login/complete?next={戻り先}`、errorCallbackURL は `/login?next=...`
- 3.4：言語とテーマの選択は `apps/web/src/platform/locale-choice.ts` の `useLocaleChoice({ isMember })` と `theme-choice.ts` の `useThemeChoice(initial)`。設定の画面（4.x）は `useLocaleChoice({ isMember: true })` を使う。ブラウザの API のクライアントは同じ origin に送るので、credentials の指定は要らない
- 4.1：`LoginRequiredNotice` は h1 を描くので、使うページは別の h1 を描かない。Web の画面の部品は `apps/web/src/features/auth-users/` に置き、後続の spec に見せるものは `index.ts` から書き出す
- 4.2：サーバのページから呼ぶ関数は `'use client'` のファイルに置かない（置くと 500。jsdom の部品のテストでは見つからないので、画面は curl などでも確かめる）。ログインの開始の本文には `disableRedirect: true` を付ける（ないと 200 に Location が付く）
- 4.3：設定の画面の区画は `features/auth-users/SettingsSection.tsx`（h2 と aria-labelledby）で描く。プロフィール、投稿の既定値、お知らせ、アカウントの 4 区画は見出しだけで、4.4 と 4.5 が中身を入れる（4.4 の SettingsForm は 3 区画を 1 つのフォームの状態に持つので、SettingsView の並びを組み替える）。設定の画面は getMember の失敗を投げて error.tsx に任せる（ログインの画面は未ログインに落とす）
- 4.4：SettingsView は h1 → SettingsForm（表示の区画は `appearance` で DOM の間に入れるが、フォームの状態には含めない）→ アカウントの区画（フォームの外。4.5 が中身を入れる）。区画の id は `SettingsSection.tsx` の `SETTINGS_SECTION_IDS`
- 4.5：退会の成功の移り先は `AccountActions.tsx` の `WITHDRAWN_PATH`（`/?account=withdrawn`）で、4.7 の知らせはこれに合わせる。jsdom 31 には dialog の showModal と close がないので、モーダルと Escape の振る舞いは E2E で確かめる。退会の失敗の alert が、閉じる前の dialog の外（inert）で読み上げられるかも E2E か手で見る
- 4.6：プライバシーポリシーの Cookie の章は `menehune.session_token` と書くが、https では `__Secure-menehune.session_token` になる。文面を見直すときに接頭辞を足すか検討する
- 4.7：`SessionKeeper` は layout に常に置き、`isMember` で切り替える（会員のときだけ、描画とページの移動で `/api/me/session` を呼ぶ）。`AccountNotice` は `<main>` の先頭の Suspense の中。E2E（5.x）で、延長の呼び出しと、最初の HTML にある `role="status"` の知らせが読み上げられるかを確かめる
- 5.1：E2E の会員は `e2e/helpers/auth.ts` の `loginAs(context, { subject?, name? })` で作る（Origin は E2E_BASE_URL の origin `http://web:3000`。API の WEB_ORIGIN `http://localhost:3000` とは別なので、redirect_uri はパスだけを確かめる）
- 5.2：`RATE_LIMIT_WRITE=30/60` は送り元ごとで、開発のブラウザと E2E は同じ `web` のコンテナの IP として数えられる。auth-users.spec.ts は 1 回で約 23 回書き込むので、60 秒以内に続けて走らせると 429 で落ちる。モーダルは `:modal` と背景の inert で、延長は `/` と `/calendar` での `GET /api/me/session` で確かめている
- 5.3：開発と E2E の上限は `.env.example` で `RATE_LIMIT_READ=3000/60`、`RATE_LIMIT_WRITE=600/60`（本番は小さく）。020-platform-foundation の design.md の表は古い既定値（300/60、30/60）のままで、デプロイの文書を作るときにまとめて直す。E2E で `getByRole('alert')` を使うときは `main` の中に絞る（Next のページの移動の読み上げも role=alert）。`/api/me` が要求ごとに 1 回であることは、api のログを数えて手で確かめた
