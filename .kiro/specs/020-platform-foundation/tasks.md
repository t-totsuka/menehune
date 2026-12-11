# Implementation Plan

> **進め方の前提**
> - 依存の向き（shared → i18n・design-tokens・db → api → web）の順に積む。設計の「依存の向き」に反する import は、静的解析で誤りにする（1.1 で設定する）
> - `mockups/` は読むだけで書き換えない。ルートの検査の対象にも含めない
> - Compose の中で動かすのが基本。ホストの pnpm は任意（使うなら Node 24 と corepack の pnpm）
>
> **並列化の注意**
> - ルートの `package.json` の `check`、`test` などは、1.1 で「各パッケージの同じ名前のスクリプトを順に呼ぶ」形にしておく。以降のタスクは自分のパッケージの `package.json` だけにスクリプトを足し、ルートの `package.json` を取り合わない
> - 辞書（`messages/*.json`）にキーを足すのは 2.1 だけ。以降のタスクで足りないキーに気づいたら、2.1 で足したキーの一覧（設計の「本 spec で足すキー」）に入っているかを確かめ、入っていなければ設計に戻る
> - Web の共通レイアウト（4.3〜4.6）は、`layout.tsx` と `SiteHeader` を共有するので並列にしない

- [ ] 1. 基盤：ワークスペースと開発環境
- [x] 1.1 pnpm のワークスペースと共通の検査の骨格を作る
  - ルートに、ワークスペースの定義（`apps/*`、`packages/*`。`mockups/` は含めない）、pnpm の版の固定、共通の TypeScript の設定（strict）、静的解析の設定、単体テストと結合テストの 2 つの枠、Git の管理外にするもの（`node_modules`、`.next`、`.env`、テストの出力）を置く
  - ルートのスクリプト（typecheck、lint、test、test:integration、check）は、各パッケージの同じ名前のスクリプトを呼ぶだけにする
  - 静的解析で、設計の依存の向き（`packages/*` から `apps/*` への import、`apps/api` から `apps/web` への import など）を誤りにする
  - 最初のパッケージとして共有のパッケージを空の状態で作り、単体テストの例を 1 つ置く
  - 完了状態：ロックファイルがコミットされ、`pnpm typecheck`、`pnpm lint`、`pnpm test` がすべて成功する。わざと `packages` から `apps` を import すると `pnpm lint` が失敗する
  - _Requirements: 2.1, 2.2, 2.3, 2.5_

- [x] 1.2 開発用のイメージと、依存のインストール・DB のサービスを作る
  - Node 24 と corepack の pnpm を入れた開発用のイメージを 1 つ作り、依存のインストール、DB の変更の適用、API、Web が共有する
  - Compose に、依存のインストールを行う使い捨てのサービス（pnpm のストアは named volume）と、PostgreSQL + PostGIS のサービス（PGDATA は named volume、`pg_isready` の稼働の確認）を置く。ポートは 127.0.0.1 だけに開く
  - 環境変数の見本のファイルに、設計の環境変数の表のすべての名前と説明を、開発用の値で載せる。Compose は Git の管理外の `.env` を読む
  - 完了状態：`node_modules` のない状態で `docker compose up deps db` を実行すると、依存のインストールが終了コード 0 で終わり、DB が healthy になる。DB に行を入れて `docker compose down`（`-v` なし）から `up` しても行が残る
  - _Requirements: 1.2, 1.4_

- [x] 1.3 環境変数の検証と共通のエラーの形を共有のパッケージに作る
  - 起動時に環境変数をスキーマで検証し、足りない・不正な変数の名前を 1 行ずつ出して終了する仕組みを作る
  - Web と API が共有するエラーの種類（設計の 8 種類）とエラーの応答の形、その形かを判定する関数を作る
  - 完了状態：単体テストで、足りない変数の名前が出力され、終了コードが 1 になる。正しい値なら型の付いた設定が返る。エラーの応答の形の判定が、正しい形と壊れた形を区別する
  - _Requirements: 1.3, 1.5, 10.3_

- [ ] 2. 共有パッケージ：文言、トークン、DB
- [x] 2.1 (P) モック集の辞書を製品の辞書に移す
  - モック集の日英の辞書を読み、キーと文言を変えずに言語ごとの JSON に書き出す一度きりのスクリプトを作り、実行した結果をコミットする
  - モック集だけで使う文言（サンプルデータが見つからないときの文、架空のデータの断り書き）は移さない
  - 設計の「本 spec で足すキー」（サーバのエラー、回数の超過、トップページへ、準備中のページと章、言語を保存できない、出典の欄の名前）を日英の両方に足す
  - 完了状態：日英の JSON のキーの集合が一致し、除いた 2 つのキーが無く、足したキーが両方にある。モック集の辞書と比べて、移したキーの文言がすべて同じであることを確かめるテストが成功する
  - _Boundary: I18nCore_
  - _Requirements: 5.5_

- [x] 2.2 文言の取り出し、日付の書式、言語の決定を作る
  - 使える言語の一覧と表示名、基準の言語（日本語）の辞書のキーから作る文言のキーの型、辞書の読み込み、`{name}` を差し込む文言の取り出し（辞書に無いキーは `⟦key⟧`）を作る
  - モック集の 6 つの日付の書式を移し、端末のタイムゾーンによらず日本時間の 24 時間表記で出す。日本時間以外のタイムゾーンを渡すと、末尾にオフセットを付ける
  - 保存した言語、ブラウザの言語の優先順、日本語の順で言語を決める関数を作る
  - 言語を足すときに変える場所（辞書、一覧、表示名、日付の書式の分岐）を、パッケージの説明に書く
  - 完了状態：単体テストで、設計の Testing Strategy の例（`fr, en;q=0.8` は英語、`fr, ja;q=0.9, en;q=0.8` は日本語、ヘッダーなしは日本語、Cookie が優先）と、モック集の書式の表の日英 12 通り、タイムゾーンを `America/New_York` にしても日本時間で出ることが成功する
  - _Requirements: 4.1, 4.3, 4.5, 5.1, 5.4, 6.1, 6.2, 6.3, 6.4_

- [x] 2.3 辞書の検査を作る
  - すべての言語のキーの集合が日本語の辞書と一致すること、キーの規約（ドット区切りの英小文字・数字・ハイフンで、分類から始める）、値が空でないこと、言語の一覧と辞書のファイルが一致することを検査する
  - 違反を「ファイル: 内容」の形で 1 行ずつ出し、1 件でもあれば終了コード 1 にする。パッケージの `check` のスクリプトから呼ぶ
  - 完了状態：今の辞書で `pnpm check` が成功する。片方にしかないキー、規約に合わないキーを入れた見本の辞書で、そのキーを示して失敗することを単体テストで確かめる
  - _Requirements: 5.2, 5.3_

- [x] 2.4 (P) デザイントークンと、コントラスト・トークンの検査を作る
  - モック集の `tokens.css` とコントラストの組の一覧を、値も名前も変えずにデザイントークンのパッケージに写す（ワイヤーフレーム用の値と段階の規則は写さない）
  - モック集のコントラストの検査を移し、組ごとのコントラストをライトとダークで計算し、2 つのダークの定義の一致も確かめる
  - モック集のトークンの検査を移し、Web の CSS でトークン以外の色と寸法を検出する。メディアクエリの幅は、ブレークポイントのトークンと同じ値であることを確かめる
  - 完了状態：写した `tokens.css` がモック集のものとバイト単位で同じ（ヘッダーのコメントを除く）であることをテストで確かめ、`pnpm check` が成功する。コントラストの足りない組と、リテラルの色を書いた CSS の見本で、それぞれ失敗することを単体テストで確かめる
  - _Boundary: DesignTokens, TokenChecks_
  - _Requirements: 8.2, 8.5, 8.6, 8.7_

- [x] 2.5 (P) DB の接続と、最初の構造の変更を作る
  - 接続の作成と終了、2 秒の制限で接続を確かめる関数を作る
  - 変更を生成する設定と、各 spec のスキーマを書き出す空の入口を置く
  - 最初の変更（`platform` スキーマと PostGIS の拡張機能）を、空の変更として生成して書く
  - 完了状態：結合テストで、Compose の DB に対して接続の確認が成功を返し、存在しない接続先では `unreachable` を返す
  - _Boundary: DbClient_
  - _Depends: 1.2_
  - _Requirements: 1.6, 3.5_

- [x] 2.6 DB の構造の変更を適用する仕組みを作る
  - 変更の一覧（journal）の順に、まだ適用していない変更を、変更ごとに 1 つのトランザクションで適用し、記録の表に名前とファイルの checksum を残す。advisory lock で同時に動かないようにする
  - 適用済みは飛ばす。失敗したら、その変更を巻き戻し、変更の名前と DB のエラーの文を出して終了コード 1。適用済みのファイルが変わっていたら適用せずに失敗する
  - 変更の生成と適用のコマンドを、DB のパッケージのスクリプトとして足す（ルートからも呼べる）
  - 完了状態：結合テストで、空の DB に適用すると PostGIS が使え（版を問い合わせられる）、2 回目は何も適用しない。わざと失敗する変更を足した一時的なディレクトリで、その名前が出て、その変更で作ろうとした表が残らない。適用済みのファイルを変えると失敗する
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

- [ ] 3. API の土台
- [x] 3.1 API のアプリ、共通のエラーの応答、稼働の確認の窓口を作る
  - API の環境変数のスキーマ、1 行の JSON のログ、`/api` の下にルートをチェーンで足すアプリの組み立てと、アプリの型の書き出し（Web が型だけを読めるようにパッケージの exports に足す）を作る
  - 共通のエラーの応答を作る。想定外の例外は `internal` にして、詳細はログだけに出し、応答の本文にはスタックトレース、DB のエラーの文、接続先を入れない。未定義の窓口は `not_found`、入力の検証の失敗は `bad_request`
  - 稼働の確認の窓口：DB が使えれば 200、使えなければ 503 の共通の形を返し、ログに接続できない理由を出す
  - 完了状態：結合テストで、DB があれば 200、壊した接続先なら 503 で本文に接続先の文字列を含まない。テスト用に例外を投げるルートで、500 の本文が共通の形で例外の文を含まない
  - _Depends: 1.3, 2.2, 2.5_
  - _Requirements: 1.6, 1.7, 10.3, 10.4_

- [x] 3.2 送り手の判定と利用回数の制限を作る
  - 直接の接続元が信頼する転送元のときだけ `X-Forwarded-For` から送り手を決める
  - 読むだけの要求と書き込む要求で別に数え、上限と時間を環境変数（`回数/秒` の形）で決める。超えたら 429、`Retry-After`、共通の形（回数の超過、秒数）を返す。稼働の確認の窓口は数えない
  - 完了状態：単体テストで、信頼しない接続元の `X-Forwarded-For` を無視する。結合テストで、上限 2 回の設定で 3 回目が 429 になり、`Retry-After` と秒数がある。稼働の確認は何回でも 200。GET と POST は別に数える
  - _Requirements: 11.1, 11.3, 11.4_

- [x] 3.3 Compose に DB の変更の適用と API のサービスを足す
  - 使い捨ての変更の適用のサービス（依存のインストールの完了と DB の healthy を待つ）と、API のサービス（変更の適用の成功を待ち、ファイルの変更で再起動する。稼働の確認を Compose の healthcheck に使う）を足す
  - 完了状態：`docker compose up deps db migrate api` で変更の適用が終了コード 0 で終わり、API が healthy になる。`curl` で `/api/health` が 200 を返す。DB を止めると 503 になり、API のログに接続できない旨が出る
  - _Requirements: 1.1, 1.6, 3.1_

- [ ] 4. Web の土台と共通レイアウト
- [x] 4.1 Web のアプリの骨格、言語とテーマの読み取り、文言の Provider を作る
  - Web の環境変数のスキーマ、`/api/*` を API に転送する設定、トークンと基本のスタイル（モック集の base.css を移す）の読み込みを作る
  - サーバで Cookie と Accept-Language から言語を、Cookie からテーマを読み、`<html>` の言語の属性とテーマの属性を最初の HTML に付ける。「システム設定に合わせる」のときはテーマの属性を付けない
  - サーバ用の文言の取り出しと日付の書式、クライアント用の Provider（その言語の辞書を丸ごと渡す）を作る
  - Compose に Web のサービス（API の healthy を待つ。稼働の確認を healthcheck に使う）を足す
  - Web の部品を描画して確かめる単体テストの環境（DOM の模擬、部品のテスト用のライブラリ、言語の Provider を包む補助）を用意する。4.4、4.8 がこれを使う
  - 完了状態：Web の単体テストの例（文言の Provider の中で部品を描画する）が成功する。`docker compose up` でトップページ（仮の本文）が開き、`Accept-Language: en` なら `<html lang="en">`、Cookie でダークにすると最初の HTML に `data-theme="dark"` がある
  - _Depends: 2.2, 2.4, 3.3_
  - _Requirements: 1.1, 4.4, 5.1, 8.4_

- [x] 4.2 Web から API を呼ぶ型付きのクライアントと、エラーの文言の対応を作る
  - サーバ用（API の内部の URL へ。利用者の IP を `X-Forwarded-For` に入れる）とブラウザ用（同じ origin の `/api`）のクライアントを作る
  - エラーの応答から文言のキーを決める（共通の形で辞書にあるキーならそのキー、それ以外はデータを取得できなかった旨のキー。回数の超過は「時間をおいて」のキー）
  - 完了状態：型テストで、稼働の確認の応答に無い項目を読むと型検査が失敗する。単体テストで、回数の超過の応答が回数の超過のキーに、壊れた本文が取得の失敗のキーになる
  - _Requirements: 2.4, 10.5, 11.2_

- [x] 4.3 ヘッダー、スキップリンク、メインメニュー、装飾、フッターを作る
  - モック集のヘッダーとフッターの構成と順、文言のキー、600px のブレークポイントのまま、React の部品に移す。部品ごとの CSS はトークンだけを使う
  - URL から現在のメニューの項目を決め、`aria-current` と色以外の見た目（下線と太字）で示す
  - スキップリンクをヘッダーの最初の要素にし、本文（`<main>`）へ移す。ヘッダーの背景の星（モック集の座標）を、読み上げず、操作できず、動かない装飾として描く
  - フッターに出典表示とプライバシーポリシーへのリンクを置く
  - 完了状態：トップページで、最初の Tab がスキップリンクに当たり、ヘッダーの項目がモック集と同じ順で並び、`/calendar` では「カレンダー」に `aria-current="page"` が付く。装飾の SVG が `aria-hidden="true"` である。`pnpm check` のトークンの検査が成功する
  - _Requirements: 7.1, 7.2, 7.3, 7.8, 8.8_

- [x] 4.4 ログイン状態とお知らせの差し込み口、未ログインの帯、アカウントの表示を作る
  - ログイン状態の差し込み口（常に未ログインを返す）と、お知らせの件数の差し込み口（常に「機能なし」を返す）を、設計のとおり別のファイルに作る。どちらも失敗したら既定の値を返す
  - 未ログインのとき、ログインのページ以外で、ヘッダーの直下に名前付きの領域として案内の帯とログインへのリンクを出し、ヘッダーにログインへのリンクを出す
  - ログイン中は帯を出さず、表示名と設定へのリンクを出す。管理者ならメニューに管理を足す。件数が提供されるときだけお知らせのリンクを出す（0 件は件数なし）
  - 完了状態：単体テスト（差し込み口を差し替えて描画）で、未ログイン、ログイン中、管理者、お知らせ 0 件・2 件・機能なしの 6 通りの表示が設計のとおりになる。`/login` では帯が出ない
  - _Requirements: 7.4, 7.5, 7.6, 7.7_

- [x] 4.5 狭い幅のメニューの開閉を作る
  - 600px 未満でメニューと切り替えをボタンの後ろにまとめ、ボタンで開閉する。開閉の状態と制御する領域を属性で示す
  - Escape で閉じてボタンにフォーカスを戻す
  - 完了状態：幅 375px で、ボタンを押すとメニューが開き、Escape で閉じてボタンにフォーカスが戻る（E2E は 5.2 で確かめる）
  - _Requirements: 7.9_

- [x] 4.6 言語とテーマの切り替えと保存を作る
  - 言語とテーマを Cookie に保存する Server Action を作る（不正な値は保存しない）
  - 言語の切り替えは、使える言語の一覧からボタンを作り、URL を変えずに再描画する。保存できなかったとき（Cookie が残らない）は再描画せず、切り替えの近くに保存できない旨を出す
  - テーマの切り替えは、3 つのボタンで、押すとすぐにテーマの属性を書き換え、保存する
  - 完了状態：ヘッダーで English を押すと URL が同じまま英語になり、別のページに移っても英語のまま。ダークを押すとすぐにダークになり、再読み込みしてもダーク（E2E は 5.3 で確かめる）
  - _Requirements: 4.2, 4.3, 4.6, 5.4, 8.1, 8.3_

- [x] 4.7 (P) 準備中のページとエラーのページを作る
  - 準備中のページの部品を作り、トップ、カレンダー、天文現象、星図、自分の投稿、設定、ログイン、管理の 8 つの行き先に置く（題名はモック集の画面の題名のキー）
  - 見つからないページ（404。トップへのリンク）、描画中のエラーのページ（共通レイアウトの中。詳細を出さない）、レイアウト自体が失敗したときの最後の手段のページ（日英の固定の文）を作る
  - 完了状態：メニューとヘッダーのすべてのリンクの行き先が 200 で準備中の表示になる。存在しない URL が 404 で、トップへのリンクがある。テスト用に例外を投げるページで、共通レイアウトの中にサーバのエラーの文が出る
  - _Boundary: PendingPage, NotFoundPage, ErrorPage_
  - _Requirements: 7.11, 10.1, 10.2_

- [x] 4.8 (P) 出典表示とプライバシーポリシーのページを作る
  - 出典表示の 6 章とプライバシーポリシーの 7 章の章立てのデータを、モック集と同じ順と見出しのキーで作る（本 spec では中身は空）
  - 章の中身が空のときに文面を準備中である旨を出す部品を作る。出典の項目があるときは、名前、提供元、ライセンス、リンクを出す
  - どちらのページもログイン状態を見ない
  - 完了状態：未ログインで 2 つのページが開き、すべての章に準備中の表示が出る。単体テストで、項目を 1 つ入れた出典の章が名前、提供元、ライセンス、リンクを出す
  - _Boundary: AttributionPage, PrivacyPage, PendingNote_
  - _Requirements: 9.1, 9.2, 9.3, 9.4_

- [ ] 5. 検証と仕上げ
- [x] 5.1 Compose の中で動く E2E の枠を作る
  - Compose に、プロファイル `e2e` のときだけ動く、ブラウザ入りの Playwright のイメージのサービスを足す（Web の healthy を待つ。`@playwright/test` とイメージの版をそろえる）
  - Playwright の設定（`baseURL` は環境変数）と、モック集のはみ出しの検査を移した補助を作る。ルートからも呼べるようにする
  - 完了状態：`docker compose --profile e2e run --rm e2e` で、トップページが開くことを確かめる最小のテストが成功する
  - _Requirements: 2.3_

- [x] 5.2 共通レイアウトとエラーの E2E を書く
  - トップで最初の Tab がスキップリンク、ヘッダーの順、未ログインの帯、フッターのリンク、準備中のページの見出し、`/login` で帯が出ないことを確かめる
  - 幅 375px でメニューを開き、Escape で閉じ、フォーカスがボタンに戻ることを確かめる
  - 存在しない URL で 404 とトップへのリンクを確かめる
  - `/test-only/throw` で、共通レイアウト（ヘッダーとフッター）の中に `error.server` の文とトップへのリンクが出て、例外の文が出ないことを確かめる（4.7 から回した確認）
  - 完了状態：上の E2E がすべて成功する
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.8, 7.9, 7.11, 10.1, 10.2_

- [x] 5.3 言語とテーマの E2E を書く
  - `Accept-Language: en` で開くと英語。切り替えると URL が同じまま日本語になり、別のページに移っても、開き直しても日本語。`<html lang>` が表示の言語と一致する
  - Cookie を保存させない設定で切り替えると、案内が出て表示の言語が変わらない
  - ダークを選んで再読み込みすると、JavaScript を止めても最初の HTML でダーク。端末がダークの外観で「システム設定に合わせる」ならダークの背景色
  - 完了状態：上の E2E がすべて成功する
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.6, 8.1, 8.2, 8.3, 8.4_

- [x] 5.4 はみ出しの E2E を書く
  - 幅 360、600、960、1280、1920px × 日英 × ライト・ダークの 20 通りで、トップ、出典表示、プライバシーポリシー、見つからないページに横のはみ出しがないことを確かめる
  - 完了状態：80 通りの検査がすべて成功する
  - _Requirements: 7.10_

- [x] 5.5 手順書を書き、空の状態からの起動を確かめ、steering を直す
  - 手順書に、起動（ホストに要るのは Docker だけ）、検査のコマンド、機能の足し方（ページ、API、DB、文言、共有のパッケージ）、規約（ルートのチェーン、利用者の文を `t` に渡さない、drizzle-kit の migrate と push を使わない、空間型の列は生成された SQL を確かめる、最後の手段のエラーのページだけ辞書の例外）を書く
  - リポジトリを新しく取り出した状態（`node_modules` も `.env` もない。named volume も消す）から、手順書のとおりに `docker compose up` で 3 つのサービスが起動し、トップが開くことを確かめる。全検査（typecheck、lint、test、test:integration、check、E2E）を通す
  - steering の tech.md（i18n は自前のパッケージ、API は Hono、版、Compose での E2E）と structure.md（トークンと辞書の正本は `packages/`、ディレクトリのパターン）を直す
  - 完了状態：空の状態からの起動と全検査が成功し、手順書と steering が実際の構成と一致する
  - _Depends: 5.2, 5.3, 5.4_
  - _Requirements: 1.1, 1.2, 2.3, 2.6_

## Implementation Notes
- 1.1：Vitest 5 にはワークスペースのファイルがないので、設計の `vitest.workspace.ts` の代わりに、ルートの `vitest.config.ts` の `test.projects`（unit：`*.test.ts(x)`、integration：`*.int.test.ts`）にした。ルートの `test` と `test:integration` は、パッケージのスクリプトを呼ばずに、ルートで Vitest のプロジェクトを実行する。glob で拾うので、テストを足すのにルートの `package.json` を直す必要はない。`typecheck` と `check` は `pnpm -r --if-present run …` で各パッケージのスクリプトを呼び、`lint` はルートで `eslint .` を 1 回だけ実行する
- 1.1：`test:integration` には `--passWithNoTests` を付けている（結合テストがまだないあいだも成功させるため。プロジェクトの設定に書くと型検査が通らない）
- 1.1：依存の向きは `eslint.config.mjs` で守る。`packages/**` の汎用の規則があるので、後続の spec が足したパッケージにも、`apps/*` への依存の禁止が効く。パッケージごとの規則を足すときは、規則の上書きで汎用の禁止が消えないよう、`APPS_BY_PATH` も入れること。規則は `eslint.config.test.ts` で確かめる
- 1.1：pnpm はホストでは `corepack pnpm`（`COREPACK_ENABLE_DOWNLOAD_PROMPT=0`）で使う。版は `packageManager` で 12.28.0 に固定している
- 1.2：ホストの 5432 番を別のプロジェクトのコンテナが使っていることがあるので、DB のホスト側のポートを Compose 用の変数 `DB_HOST_PORT`（既定は 5432）で変えられるようにした。サービスのコードは読まない変数で、設計の環境変数の表にはない。後続のタスクで api と web のポートを開くときも、同じ形（`${API_HOST_PORT:-8787}`、`${WEB_HOST_PORT:-3000}`）にする
- 1.2：開発用のイメージは `node` ユーザ（uid 1000）で動き、WSL の利用者の uid が 1000 であることを前提にしている（bind mount に書くファイルの持ち主を合わせるため）。手順書（5.5）にこの前提を書く
- 1.2：corepack の pnpm は、イメージを作るときに `node` ユーザで一度実行して本体を入れておく（起動のたびに取得しようとし、権限がなくて失敗したため）
- 1.2：`deps` は `--store-dir /pnpm-store`（named volume）を使う。ホストで `corepack pnpm install` を実行すると、ストアの場所の違いで `node_modules` の作り直しを求められることがある
- 1.3：エラーのコードと HTTP の状態の対応は、`@menehune/shared` の `ERROR_HTTP_STATUS` が正本（`ErrorCode` はここから導く）。API のエラーの応答（3.1）はこれを使い、状態を別に書かない。`parseEnv` の型の引数は、zod 4 に合わせて `S extends z.ZodObject` にした（設計の `z.ZodObject<z.ZodRawShape>` と、呼ぶ側の契約は同じ）
- 2.1：辞書の正本は `packages/i18n/messages/*.json`。`scripts/import-mock-messages.ts` は一度きりで、JSON があると `--force` なしでは上書きしない（後続の spec が足したキーを消さないため）。足したキーの文言は設計で決まっていないので、画面に出すタスク（4.x）で言い回しを確かめる
- 2.2：`formatDate` は、日付だけの値（`YYYY-MM-DD`）を「その日付」として扱う（UTC の 0 時を UTC で書式にする）。日本時間の表示はモック集と同じ。`timeZone` は文字列で `Asia/Tokyo` と比べるので、別名（`Japan`）を渡すとオフセットが付く
- 2.3：`packages/i18n/scripts/*.ts` は tsx を使わず、Node 24 の型の除去でそのまま実行する。そのため相対 import に `.ts` を付け（tsconfig の `allowImportingTsExtensions`）、scripts から読む `src/` のファイルは import を持たないもの（`locales.ts`）だけにする。`src/` どうしは拡張子なしの import のまま（Next と Vitest 向け）
- 2.4：トークンの正本は `packages/design-tokens/tokens.css`（先頭のヘッダーのコメントの後ろは、モック集の `tokens.css` とバイト単位で同じ）。`check-tokens` は `apps/web/src` の下のすべての `*.css`（`*.module.css` を含む）を見るので、4.x で CSS を足すときはトークンだけを使い、`@media` の幅は `--bp-*` と同じ px にする。`check-contrast` は組ごとの結果を stderr に 128 行出す（モック集と同じ）
- 2.5：結合テスト（`*.int.test.ts`）の DB の接続先は、`TEST_DATABASE_URL`、なければリポジトリの `.env`（`POSTGRES_*`、`DB_HOST_PORT`）から作る（`packages/db/src/test-support.ts`）。Migrator のように空の DB が要るテストは `createTempDatabase()` で一時的な DB を作って消す。Compose の `db` を起動してから `pnpm test:integration` を実行する
- 2.5：pnpm 12 は、ビルドスクリプトを許可も拒否もしていない依存があると、Compose の `deps`（`--frozen-lockfile`）を `ERR_PNPM_IGNORED_BUILDS` で失敗させる。esbuild（tsx、drizzle-kit が使う）は `pnpm-workspace.yaml` の `allowBuilds` で拒否した（本体はプラットフォームごとの optional package から入る）。依存を足したら `docker compose run --rm deps` で確かめ、同じ失敗が出たら `pnpm approve-builds` で許可か拒否を決める
- 2.5：`checkDb` は 2 秒で `timeout` を返すが、元の問い合わせは接続のタイムアウト（5 秒）までプールに残る。3.1 で稼働の確認から呼ぶときは、DB が応答しないあいだの呼び出しの頻度に気をつける
- 2.6：変更の適用は `pnpm db:migrate`（ホストでは `DATABASE_URL` を `127.0.0.1:${DB_HOST_PORT}` に向けて渡す。`.env` の値は Compose の中の `db` 向け）。結合テストは、失敗した変更の巻き戻しを確かめているが、「変更の SQL と記録の insert が同じトランザクションにある」ことまでは証明していない（複数の文を 1 回で送ると PostgreSQL が暗黙のトランザクションにするため）。Migrator を直すときは `sql.begin` を外さないこと
- 3.1：API のルートは `apps/api/src/app.ts` の `.route()` のチェーンに 1 行足す（別の文に分けると `AppType` から型が落ちる）。エラーは `ApiError` を投げるか `errorBody` と `ERROR_HTTP_STATUS[code]` で返し、状態の数字を書かない。入力の検証は `zValidator(target, schema, validationHook)` で 400 の `bad_request` にする。設計の `handleError(err, c)` は、ログを渡すため `errorHandler(logger)` にした。API の結合テストは `@menehune/db/test-support` の `testDatabaseUrl()` を使う
- 3.1：ホストで API を動かすときは `DATABASE_URL=postgres://app:app@127.0.0.1:${DB_HOST_PORT}/menehune API_PORT=… pnpm --filter @menehune/api dev`。止めるときは PID で止める（`pkill -f` はコマンドの文字列に当たって、自分のシェルまで止めることがある）
- 3.2：設計の `AppDeps.trustedProxies: readonly string[]` は、`TrustedProxies`（`has(address)` を持つ。`parseTrustedProxies` が env を読む段階で解析し、不正な値は起動時に止まる）にした。直接の接続元は `c.env.incoming.socket.remoteAddress`（@hono/node-server が渡す）から読み、`app.request()` のテストでは第 3 引数に `{ incoming: { socket: { remoteAddress } } }` を渡す。取れないときは `'unknown'` になる。利用回数の制限の種類を足すときは `RateLimitConfig` と `rateLimitMiddleware` に足す
- 3.2：`node_modules/.bin/tsx` は sh のラッパーで、SIGTERM を中の node に届けない（親だけが止まり、サーバが残る）。3.3 の Compose の `api` は、tsx の CLI（`node node_modules/tsx/dist/cli.mjs`）か、シグナルを届けることを確かめたコマンドで起動し、`docker compose stop` で `shutting down` のログが出ることを確かめる
- 3.3：`api` は `node node_modules/tsx/dist/cli.mjs watch src/server.ts` で動く（ファイルの変更で再起動し、`docker compose stop` で `shutting down` を出して exit 0）。healthcheck は、イメージに curl がないので node の fetch で `/api/health` を呼ぶ。間隔は 10 秒（2.5 の注意のため）。ホストのポートは `API_HOST_PORT`（既定 8787）
- 3.3：ホストの `corepack pnpm run …` と Compose の `deps` は、pnpm のストアの場所が違うので、交互に使うと `node_modules` が作り直される。そのとき動いている `api`（後で `web` も）の tsx watch が `ERR_MODULE_NOT_FOUND` で落ち、unhealthy のまま残ることがある。`docker compose restart api` で戻る。手順書（5.5）に書く
- 4.1：部品を描画する単体テストは、Vitest の `unit-dom` プロジェクト（`apps/web/**/*.test.tsx`、jsdom、`apps/web/src/test/setup.ts` で後片付け）で動く。ルートの `pnpm test` は `unit` と `unit-dom` の両方を実行する。言語の Provider で包むには `apps/web/src/test/render.tsx` の `renderWithI18n(ui, { locale, messages })` を使う（4.4、4.8）。`async` の Server Component は Vitest で描画できないので、E2E か curl で確かめる。jsdom は 31.0.1 に固定した（31.1.0 は公開から日が浅く、pnpm が `minimumReleaseAgeExclude` を勝手に足したため。除外は足さない）
- 4.1：Web の環境変数は、next.config.ts の `rewrites()` の中で検証する（`next typegen` も next.config を読み、本番のビルドと同じ phase で rewrites まで評価する）。そのため web の `typecheck` は `next typegen` に仮の `API_INTERNAL_URL` を渡す。共有のパッケージは Turbopack が自動で変換するので `transpilePackages` は要らない。`agentRules: false` などで、`next dev` に AGENTS.md を作らせない。`next-env.d.ts` と、Docker の中の Next が作る `apps/web/cache/` は Git の管理外
- 4.1：`app/page.tsx` の `<main id="main">` は仮の置き場。4.3 で `<main id="main-content" tabIndex={-1}>` を RootLayout に移し、ページ側の `<main>` を外す（`<main>` を入れ子にしない）
- 4.1：ホストの `corepack pnpm run …` などで `node_modules` が作り直されると、`web` の next dev は next.config の読み込みに失敗して終了する（`Exited (1)`。api のように unhealthy で残らない）。`docker compose up -d web` で戻る。ホストで `next dev` を別に動かしたまま `web` を起動すると、`.next/dev/lock` のため「Another next dev server is already running」で止まる。ホストの next dev は子の `next-server` まで PID で止める
- 4.2：API はサーバでは `await getServerApiClient()`、Client の部品では `getBrowserApiClient()` で呼び、`client.api.{route}.$get()` の形で使う（API の `basePath('/api')` のため）。エラーの応答は `readApiErrorMessageKey(res)`（本文を読む）か `apiErrorMessageKey(body)` で文言のキーにして `t` に渡す。Web は `@menehune/api` を devDependencies に持ち、`import type` だけで使う。型テストは `*.test-d.ts`（Vitest では実行せず、web の `typecheck` の tsc が検査する。`@ts-expect-error` が不要になると失敗する）
- 4.2：Next.js は、受けた要求に `X-Forwarded-For` があればそのまま残し、なければ接続元のアドレスを入れる（追記はしない）。サーバ用のクライアントはその値をそのまま API に渡す。開発環境では、ホストのブラウザからの要求は Docker のゲートウェイ（例：172.20.0.1。`TRUSTED_PROXIES` の 172.16.0.0/12 の中）から届くので、ブラウザが自分で付けた `X-Forwarded-For` が利用者の IP として扱われる。本番では、Web の前に `X-Forwarded-For` を付け直す信頼できる転送元を置き、`TRUSTED_PROXIES` をその範囲に絞る（手順書 5.5 に書く）
- 4.2：ホストには Playwright のブラウザが入っていない（`mockups/node_modules` の Playwright もブラウザなし）。ブラウザでの確かめは 5.1 の Compose の e2e で行う
- 4.2：`getBrowserApiClient()` は `globalThis.location` を使うので、Client の部品でも描画の中（SSR で動く）では呼ばず、effect やイベントの処理の中で呼ぶ。`next/headers` を `getServerApiClient` の中で `import()` しているのは開発のサーバ（Turbopack）でだけ確かめたので、`next build` での Client の束の問題がないかを 5.5 の全検査で確かめる
- 4.3：共通レイアウトは `app/layout.tsx` が `SiteHeader`、`<main id="main-content" tabIndex={-1} className="l-container l-stack">`、`SiteFooter` の順に置く。ページは `<main>` を書かず、その中身だけを返す（モック集の top や day-detail のように独自のレイアウトが要るページは、中で `div` を包む）。ヘッダーの部品は `components/shell/`（部品ごとに `.tsx` と `.module.css`）。メインメニューは `usePathname()` を読む Client の `MainNav`、項目と現在の判定は `nav-items.ts`
- 4.3：600px 未満でメニューを隠す規則（`.menu { display: none }`、`[data-open]`、開閉のボタン）は、ボタンなしで隠すとメニューに届かなくなるので、4.5 で `MenuToggle` と一緒に `SiteHeader.module.css` に足す。言語とテーマの切り替え（モック集の `.mk-switch`）とアカウント・お知らせ（`.mk-header__tools`、`__account`、`__notices`）の CSS も、4.4 と 4.6 で移す。モック集の構成では、それらは `.menu` の中の `tools`（メインメニューの後ろ）に、お知らせはバーのロゴの後ろに置く
- 4.3：async の Server の部品（`SiteHeader`、`SiteFooter`）は、`render(await SiteHeader())` の形で単体テストできる（`next/headers` と `next/navigation` を `vi.mock` で差し替える。`components/shell/Shell.test.tsx`）
- 4.4：差し込み口の中身を引き継ぐ spec は、`platform/viewer.ts` の `readViewer`（auth-users）と `platform/notices.ts` の `readUnreadCount`（posts-comments）だけを書き換える。公開の `getViewer` と `getUnreadNoticeCount` は `withFallback`（`platform/seam.ts`）を通すので、中身が例外を投げても既定の値（未ログイン、null）になり、原因はサーバのログに出る。`getViewer` はヘッダーと帯で 2 回呼ばれる。DB を読むようになったら React の `cache` で 1 回にまとめる
- 4.4：帯（`GuestNoticeBand`）とアカウント（`HeaderAccount`）は、URL（`/login` かどうか、`/settings` かどうか）が要るので、ログイン状態は Server で読み、URL は Client の部品が `usePathname()` で読む（layout は URL を受け取らないため）。帯は `<section aria-label>`（暗黙の region の役割）
- 4.5：`MenuToggle`（Client）がヘッダーの `inner` を受け持ち、バーの中身（ロゴ、お知らせ）とメニューの中身（メインメニュー、道具）を、サーバで描いた部品として受け取る。ボタンはバーの最後。開閉の状態は `aria-expanded` とメニューの `data-open`、制御する領域は `aria-controls`（`useId`）。ページを移ると閉じる。モック集と同じく 600px 未満の隠す規則は CSS なので、JavaScript が動かないと狭い幅ではメニューを開けない（モック集と同じ。5.2 の E2E で、375px での開閉と Escape を確かめる）
- 4.6：Cookie の名前、テーマの値、`themeAttribute` は `platform/preference-values.ts`（サーバ専用の import を持たない）にある。Client の部品は `preferences.ts`（`next/headers` を読む）ではなく、こちらを import する。保存は `platform/preference-actions.ts` の Server Action（`setLocale`、`setTheme`。不正な値は false で、何も保存しない）。auth-users の設定の画面もこの 2 つを呼ぶ
- 4.6：Next.js は、Server Action の中で `cookies().set` を呼ぶと、その応答の中でいまのページをサーバで描き直す（応答に `x-action-revalidated: 1` と RSC のツリーが入る）。言語の切り替えでは、保存できたときに `router.refresh()` を重ねて呼ばない。保存できないときに選んだ言語の表示を残さないため、(1) 呼ぶ前にブラウザが Cookie を書けるか（`navigator.cookieEnabled` と試しの Cookie）を確かめ、書けなければ Server Action を呼ばない。(2) 呼んだあとに `document.cookie` に `locale=<選んだ言語>` がなければ（以前の Cookie が残っていても、選んだ値でなければ保存できなかったとみなす。呼び出しの失敗も同じ）、`router.refresh()` で Cookie どおりの言語に描き戻して案内を出す。(2) の場合は、選んだ言語が一瞬出てから戻る。テーマの切り替えも、押すたびにページが描き直される（サーバも同じ `data-theme` を付けるので表示は変わらない）。Server Action は、HTTP で `Next-Action: <id>` を付けて POST すると呼べる（id はクライアントの束にある）。ブラウザなしで Set-Cookie を確かめるのに使える。`Secure` は `X-Forwarded-Proto: https` のときに付ける
- 4.6：ヘッダーを描くテストで `next/navigation` を `vi.mock` するときは、`usePathname` に加えて `useRouter`（言語の切り替えが使う）も返す
- 4.7：準備中のページは `<PendingPage titleKey="screen.{画面ID}.title" />` と `export const generateMetadata = () => pendingMetadata(key)`（`components/shell/pending-metadata.ts`。layout の題名のひな形「{題名} | {サイト名}」に入る）の 2 行。後続の spec はこのページを自分の画面に置き換える。`app/global-error.tsx` だけは辞書を使わない（手順書 5.5 に書く例外）
- 4.7：`app/test-only/throw` は、開発のサーバでだけ例外を投げる E2E 用のページ（本番は 404）。開発のサーバでは、Server の部品の例外の HTML は `__next_error__` の殻で、`app/error.tsx` は JavaScript が動いてから共通レイアウトの中に描かれる。共通レイアウトの中にエラーの文が出ることは、5.2 の E2E で確かめる（curl では確かめられない）。開発のサーバの RSC のデータには例外の文が入るが、本番では消える（Next の仕様）
- 4.8：出典表示とプライバシーポリシーの中身は `components/legal/{AttributionView,PrivacyView}.tsx`（章立てのデータを props で受ける Client の部品）。外部のデータや個人の情報を使い始める spec は、`content/attribution.ts` の `entries` か `content/privacy.ts` の `bodyKey` を埋め、文言を辞書に足すだけでよい。モック集の例文（intro、各章の body、最終更新日）は出さない
- 5.1：E2E は `pnpm test:e2e`（＝ `docker compose --profile e2e run --rm e2e`）。e2e のサービスは Playwright のイメージに pnpm がないので `node node_modules/@playwright/test/cli.js test` を直接起動する（design.md の `pnpm exec playwright test` と同じもの）。引数はそのまま playwright test に渡る。`@playwright/test` とイメージの版（いまは 1.65.2）は必ず同じに上げる
- 5.1：`docker compose run` は depends_on をたどって `deps`（コンテナの中の `pnpm install`、ストアは `/pnpm-store`）も動かす。ホストの `pnpm install`/`pnpm add` で入れた node_modules（ストアはホストの場所）は、このとき入れ直され、動いている api と web が落ちる（`docker compose restart api web` で戻る）。ホストの `pnpm run typecheck`/`check`（中で `pnpm -r` を呼ぶ）も、ホストのストアで node_modules を入れ直すので、そのあとの e2e の実行で同じことが起きる。依存を足すときは `docker compose run --rm --no-deps deps pnpm add … --store-dir /pnpm-store` を使う。ホストとコンテナのストアの食い違いは、手順書（5.5）で扱う
- 5.1：Next の開発サーバは、ほかのホストからの開発用の資源（HMR）を拒むので、`next.config.ts` に `allowedDevOrigins: ['web']` を置いた。E2E の最小のテストは、コンソールのエラーと 400 以上の応答がないことも確かめる（HMR が拒まれると失敗する）
- 5.2：E2E の文言は `e2e/helpers/messages.ts` の `msg(key, locale)` で辞書の JSON から引く（テストに文言を書き写さない。無いキーは失敗）。`/test-only/throw` の E2E で、4.7 から回した「共通レイアウトの中にエラーの文が出る」を確かめた。わざと `error.message` を出す変更で、このテストが失敗することも確かめた
- 5.3：E2E で Cookie を保存させないときは、Server Action の POST だけを `context.route` で差し替え、`route.fetch()` のあとに `context.clearCookies({ name })` で消してから Set-Cookie を落とす（`route.fetch()` はコンテキストと Cookie を共有し、その場で保存するため）。文書を `route.fulfill` で差し替えると、Chrome の Local Network Access が開発サーバの HMR の接続を止め、hydration が起きない（エラーも出ない）ので、GET は `route.continue()` で通す
- 5.5：空の状態からの起動は、リポジトリを別の場所に clone し（`node_modules`、`.env`、named volume なし）、`docker compose -p menehune-fresh up -d`（ポートは `.env` で 5434、8788、3001 に変えた）で確かめた。約 80 秒で web が healthy になり、全検査（コンテナの中の typecheck、lint、test 278、test:integration 22、check、E2E 44）が成功した。DB に入れた行は `down`（`-v` なし）→ `up` のあとも残った。開発中の環境（プロジェクト `menehune`）の volume は消していない
- 5.5：検査はコンテナの中で `docker compose run --rm -w /workspace api pnpm …` で実行する（ストアが同じなので入れ直しが起きない）。そのため `testDatabaseUrl` は、`TEST_DATABASE_URL` → `DATABASE_URL`（コンテナの中）→ `.env` から作る 127.0.0.1 の順にした。design.md のファイル構成にある `e2e/helpers/layout.ts` は、実際には `e2e/helpers/layout-checks.ts`（モック集と同じ名前）
- 5.5：4.2 で持ち越した `next build` は、別の場所に clone したリポジトリで `docker compose run --rm --no-deps -w /workspace/apps/web web node node_modules/next/dist/bin/next build` を実行して確かめた（成功。13 のルートはすべて動的。`next/headers` の `import()` による Client の束の問題はない）。開発中の `web` の `.next` を壊さないように、メインのリポジトリでは実行しない。`/test-only/throw` は本番の build にも出るが、`NODE_ENV=production` では `notFound()` を返す
- 検証（validate-impl）：要件 10.5、11.2 のうち「API のエラーを表示中の言語で画面に出す」ことは、この spec に API を呼ぶ画面がないため、キーへの変換（`apiErrorMessageKey`、`readApiErrorMessageKey`）までを単体テストで確かめた。画面に出すことの E2E は、画面から API を呼ぶ最初の機能の spec で書く（手順書の「ページ」の 7）。機能の部品の置き場所は design の `apps/web/src/features/{spec}/` にそろえた（steering と手順書を直した）
- コードレビュー（/ship）：Web の API のクライアントを、ブラウザ用（`platform/api-client.ts`。Client の部品から読んでも `next/headers` と環境変数の検査を読み込まない）とサーバ用（`platform/api-client-server.ts`）に分けた（design の「ApiClient」は 1 ファイル）。あわせて次を直した。表にない 4xx の HTTPException は 400 bad_request にする（5xx は internal）。`TRUSTED_PROXIES=none` でどの転送元も信頼しない（空の値は変数がないものとして扱うため）。環境変数の独自の検査の誤りには、値を含まない決まった案内を出す。ログの欄で level、time、msg を上書きさせない。ThemeSwitch はサーバから届いた新しいテーマに押された状態を合わせる
