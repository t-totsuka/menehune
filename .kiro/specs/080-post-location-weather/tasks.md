# Implementation Plan

> **進め方の前提**
> - 依存の向きに沿って積む：shared の規則 → DB の表と区域のデータ → API の純粋な部品 → 070 の差し込み口と位置のサービス → API の窓口と起動 → Web の基盤 → Web の画面 → E2E
> - `apps/api/src/posts/`（070）は `apps/api/src/locations/` を読まない。組み合わせるのは `routes/` と `app.ts`、`server.ts` だけにする。`features/post-location-weather` は `features/posts-comments` を読まない（070 の画面が 080 の index を読む）
> - 依存の追加と検査は、コンテナの中の pnpm で行う（`docker compose run --rm -w /workspace api pnpm …`）。ホストの pnpm は使わない。新しい npm の依存は leaflet、@types/leaflet、geo-tz だけにし、1.4 で足す
> - テストはネットワークに出ない。区域は fixture、天気は固定の値の提供元か `fetch` の差し替え、地図の画像は E2E で 1 px の画像を返す
> - `mockups/` は読むだけで、書き換えない
>
> **並列化の注意**
> - 辞書（`messages/*.json`）と `import-mock-messages.test.ts` を変えるのは 1.3 だけ。あとのタスクで足りないキーに気づいたら、1.3 の一覧にあるかを確かめる。なければ設計に戻る
> - `packages/db/src/index.ts` の書き出しを変えるのは 1.2 だけ。`packages/db/package.json` と `compose.yaml` を変えるのは 2.1 → 2.2 の順
> - `package.json` と `pnpm-lock.yaml`（依存の追加）、`eslint.config.mjs`、`env.ts`、`.env.example` を変えるのは 1.4 だけ
> - `apps/api/src/app.ts` と `test-support.ts` を変えるのは 5.1 だけ、`server.ts` を変えるのは 5.3 だけ。窓口の `routes/posts-comments.ts` は 5.2 だけが変える
> - `post-location-service.ts` は 4.2 → 4.3 の順に書く
> - 070 の画面のファイル（`PostForm.tsx`、`PostDetailView.tsx`、`PostCard.tsx`、`MyPostList.tsx`、`app/posts/**`）を変えるのは 7.4 だけ
> - 既存の E2E（`e2e/overflow.spec.ts`、`e2e/helpers/posts.ts`）を直すのは 8.2 だけ

- [x] 1. 基盤：共有の規則、DB の表、文言、依存と設定
- [x] 1.1 位置と天気の共有の規則を作る
  - 位置の入力、地名の材料、公開位置（実際の精度ごとの 4 つの形）、天気の表示（取得中、取得できない、取得済み）の型を、共有のパッケージに置く。精度の段階は 060 の既存の一覧をそのまま使う
  - 定数を置く：ずらしの半径 1000 m、陸からの許容 22,224 m、天気のやり直しの期間 24 時間、天気の格子 0.05°、天候の 8 区分
  - 緯度経度の範囲の判定と、国外で「市区町村」「都道府県」を選んだときに「国」にする読み替えを作る
  - 都道府県のコード 01〜47 から英語の名前（「Hokkaido」型）を引く表と、取り込む区域のデータの版（N03-2026、Natural Earth 5.1.2）の定数を置く
  - 完了状態：単体テストで、緯度経度の境界（±90、±180 ちょうどと超えた値、NaN）、国内と国外の精度の読み替え、英語の都道府県名が 47 件そろうことを確かめ、`pnpm typecheck` と `pnpm test` が通る
  - _Requirements: 1.13, 2.5, 3.7, 3.8, 7.4, 11.2, 13.2_

- [x] 1.2 (P) 区域、投稿の位置、天気、天気の使い回しの表と、構造の変更を作る
  - PostGIS の点と多角形（SRID 4326）を表す列の型を作る
  - 設計の Physical Data Model のとおりに、区域の 4 つの表、投稿の位置、投稿の天気、天気の使い回しの表を定義する。投稿の位置にずらしの列は持たない
  - 検査の制約：精度の値が 5 つのどれか、「国」のときだけ公開位置の点がない、天気は取得済みのときだけ天候がある
  - 区域の判定用の形に GiST の索引、取得を待つ天気に部分の索引を置く
  - `pnpm db:generate` で `0003_post_location_weather.sql` を作り、空間の型、SRID、GiST の索引、検査の制約が入っていることを確かめて、足りなければ足す
  - 完了状態：Compose の `migrate` が新しい変更を適用し、2 回目は飛ばす。結合テストで、「国」で公開位置の点がある行と、取得済みで天候がない行が入らないこと、投稿の位置の行を消すと天気の行も消えることを確かめる
  - _Boundary: LocationSchema_
  - _Requirements: 3.5, 3.6, 3.11, 7.1, 7.10, 10.2_

- [x] 1.3 (P) 本 spec の文言を日英の辞書に足す
  - 位置の入力（チェックボックス、現在地、地図の中心を地点にする、公開の説明、精度の 5 段階とそれぞれの説明、折りたたみの見出し、国外の注記、地点を置いたことの読み上げ）の文言を足す
  - 入力の誤り（地点がない、範囲の外、陸から遠い、現在地を得られない）の文言を足す
  - 「場所と空のようす」（節の見出し、本人への注記、地図の説明文、地図を出せないときの文、星図への導線）と、天気（8 区分の天候、取得中、取得できない、天気の時刻、提供元）の文言を足す
  - 出典表示の「地図」「天気」の節と、プライバシーポリシーの「位置情報の扱い」「第三者への提供」と、保存の期間の位置と天気の部分の本文を足す。モックの文面を変えるキーは、変えるキーの一覧に足す
  - 完了状態：日英の両方に同じキーがそろい、`import-mock-messages.test.ts` と `pnpm test` が通る
  - _Boundary: i18n messages_
  - _Requirements: 13.1, 12.1, 12.2, 12.3, 12.4, 12.5_

- [x] 1.4 (P) 新しい依存と、API と Web の環境変数を足す
  - Web に leaflet と @types/leaflet を、API に geo-tz を、版を固定して足す
  - API の環境変数に、天気の提供元（固定の値か Open-Meteo）、予報と過去の接続先、API キー（任意）、約 1 km のずらしの鍵（32 文字以上）を足す。固定の値の提供元と本番の組み合わせは起動を拒む
  - Web の環境変数に、地図の画像の URL、出典の文字とリンク、最大の縮尺（国内と国外）を足す。既定は地理院タイルの標準地図
  - `.env.example` に開発用の値を足し、ESLint で Web から geo-tz を、API から leaflet を読めないようにする
  - 完了状態：環境変数の単体テストで、鍵が短いと失敗すること、固定の提供元と本番の組み合わせが拒まれること、Web の地図の既定値が入ることを確かめ、`pnpm lint` と `pnpm test` が通る
  - _Boundary: ApiEnv, WebEnv_
  - _Requirements: 11.3, 11.4_

- [x] 2. 区域のデータの取り込み
- [x] 2.1 テストと開発用の小さな区域の fixture と、それを入れる手順を作る
  - 実データを簡略化した区域を GeoJSON で置く：東京都（千代田区、中央区、所属未定地を含む都の区域）、神奈川県（横浜市、相模原市）、長野県（南牧村）、北海道（色丹村）と、日本、大韓民国、アメリカ合衆国（ハワイを含む）、フランスの国
  - fixture を区域の表に入れるスクリプトを作る。空のときだけ入れる指定を持ち、判定用の形、表示用の簡略化した形、代表点も作る
  - 結合テストの一時の DB ごとに fixture を入れる支えを用意し、Compose の `migrate` は fixture を入れる設定のときだけ空なら入れる
  - 完了状態：`migrate` のあとに区域の表に fixture の行があり、もう一度流しても行が増えない。結合テストの DB で千代田区の代表点が千代田区の区域の中にある
  - _Depends: 1.2_
  - _Requirements: 3.12_

- [x] 2.2 実データの取得、取り込み、最終の表の作り直しの手順を作る
  - 取り込むデータの版、URL、SHA-256 を 1 か所に置き、取得のスクリプトが SHA-256 を確かめてキャッシュのフォルダに置く（合わなければ止まる）。キャッシュのフォルダは commit しない
  - GDAL のコンテナで ogr2ogr を使い、staging の schema に作り直して入れるスクリプトと、Compose のプロファイル `geo` のサービスを作る
  - staging から最終の表を作る SQL を作る：所属未定地を除いた市区町村、政令市の区を市にまとめる、都道府県ごとの結合、国のコードと日英の名前、簡略化した表示用の形、代表点。最終の表を空にしてから入れ、版と取り込んだ日時を記録する。全体を 1 つのトランザクションで流し、staging の版が定数と違えば止まる
  - 開発の手順書に、区域のデータの取り込みと更新、天気と地図の提供元の切り替えの手順を書く
  - 完了状態：結合テストで、N03 と Natural Earth の形をまねた小さな staging から最終の表が作られ（政令市の区が市の 1 行になり、所属未定地が市区町村に入らない）、版が記録されること、版が違えば何も変わらないことを確かめる
  - _Requirements: 3.12, 11.1, 11.2_

- [x] 3. API：純粋な部品と区域の判定
- [x] 3.1 (P) 公開位置を作る計算を作る
  - 会員の id とサーバの鍵から会員ごとのずらしの鍵を作り、鍵で原点をずらした約 1 km の格子と、セルごとに鍵で決まる 250 m 以内の揺らしで、「約 1 km」の円の中心を決める。中心は地点から計算しない（地点からの押し出しはしない）。経度は −180〜180 に戻す
  - 地点、選んだ精度、区域の判定、鍵、時刻帯から、実際の精度ごとの公開位置と地名の材料を作る（国内の市区町村と都道府県は代表点、国外は国）
  - 公開位置の点（「国」はなし）と、天気の提供元に送る 0.05° の格子の点を返す
  - 完了状態：単体テストで次を確かめる
    - 多数の地点と鍵（赤道、北緯 60 度、北緯 85 度以上、経度 ±180 の近く）で、中心と地点の距離が 1000 m 未満
    - 同じセルの中の、中心のすぐ近くの地点を含むどの地点でも、中心が同じになる（地点からの押し出しがない）
    - 同じ会員の同じセルの 2 点が同じ中心になり、別の会員では別の中心になり、同じ地点で何度呼んでも同じ
    - 精度ごとの公開位置と地名の欄、国外の読み替え、格子の丸め
  - _Boundary: PublicLocationRules_
  - _Depends: 1.1_
  - _Requirements: 3.2, 3.3, 3.4, 3.7, 3.8, 4.2, 4.4_

- [x] 3.2 (P) 点がどの区域にあるかを決める判定と、区域の形の読み出しを作る
  - 判定の順を設計のとおりにする：点を含む市区町村 → 22,224 m 以内の最も近い市区町村 → 点を含む国 → 22,224 m 以内の最も近い国 → 陸から遠い。最も近い区域は近い順の候補を 5 件に絞ってから、地球の上の距離で確かめる
  - 国内のときの国の名前は、国の表の日本の行から取る
  - 市区町村、都道府県、国の表示用の形を GeoJSON で返し、ないときは「なし」を返す
  - 区域の表が空なら、データがないことを示して失敗する
  - 完了状態：fixture の結合テストで、千代田区の点、海岸から 1 km の海上、30 km 沖、ソウル、色丹村、所属未定地の点が設計のとおりに判定され、表が空なら失敗する
  - _Boundary: GeoLookup_
  - _Depends: 2.1_
  - _Requirements: 1.14, 3.5, 3.6, 3.9, 3.10, 3.12_

- [x] 3.3 (P) 公開位置の時刻帯を決める部品を作る
  - 国内は判定せずに日本時間、国外は geo-tz の最初の結果を返す。海の上の `Etc/GMT±N` もそのまま使う
  - geo-tz のデータは最初の呼び出しで読み、API の起動を遅らせない
  - 完了状態：単体テストで、国内の点が日本時間、パリとホノルルがそれぞれの時刻帯、外洋の点が `Etc/GMT` の形になる
  - _Boundary: TimeZoneLookup_
  - _Depends: 1.4_
  - _Requirements: 6.3_

- [x] 3.4 (P) 天気の提供元（Open-Meteo と固定の値）を作る
  - WMO の天気の符号を 8 区分にする表を作り、表にない符号は応答の誤りにする
  - Open-Meteo への要求を組み立てる：1 時刻だけ、GMT、風速は m/s、国内は気象庁のモデル、90 日より前は過去の接続先、API キーがあれば付ける。時間切れは 10 秒
  - 429 は上限、ほかの失敗（5xx、400、通信、値の欠け）は取得できないか応答の誤りとして返し、例外を投げない
  - 開発と E2E のための固定の値（晴れ、12.3°C、55%、2.4 m/s）の提供元を作る
  - 完了状態：`fetch` を差し替えた単体テストで、組み立てた URL の各引数、200、400、429、時間切れの結果と、WMO の各符号の区分を確かめる
  - _Boundary: WeatherProvider_
  - _Depends: 1.1_
  - _Requirements: 4.4, 7.1, 7.4, 11.3, 11.5_

- [x] 4. API：070 の差し込み口、位置のサービス、天気の処理
- [x] 4.1 070 の投稿の保存と定期的な処理に、差し込み口を足す
  - 投稿の作成と編集に、投稿の行を書いたのと同じトランザクションで呼ぶ差し込み口を足す。編集の書き込みをトランザクションにし、本人と削除済みでないことの条件は今のままにする
  - 定期的な処理に、本文の消去と同じトランザクションで呼ぶ手順の一覧を足し、終わりのログに手順ごとの件数を足す
  - 表示の判定の部品に「削除済みでない投稿」の条件を足す
  - 完了状態：結合テストで、差し込み口が投げると投稿の行も保存されない（作成と編集の両方）、手順が本文の消去と同じ回に呼ばれることを確かめ、070 の既存のテストがすべて通る
  - _Boundary: PostStore, MaintenanceJob_
  - _Requirements: 1.10, 10.2, 10.3_

- [x] 4.2 位置のサービスの、入力の確かめと保存を作る
  - 位置の入力を確かめる：範囲の外と陸から遠い地点を拒み、判定の結果を保存の前に用意する。位置を外す指定も受ける
  - フォーム用の確かめで、地名、実際の精度、国外かどうかを返す
  - 保存の差し込み口を作る：位置を外すときは位置と天気を消す。それ以外は公開位置、地名の写し、時刻帯、選んだ精度と実際の精度を書く。新しい行か、地点か選んだ精度が前と違えば天気を作り直し（「国」なら作らない）、どちらも同じなら天気を保つ。天気の時刻は投稿の作成の日時を正時に切り下げた時刻にする
  - ログは投稿の id だけにし、緯度経度と地名を出さない
  - 完了状態：結合テストで次を確かめる
    - 位置つきの保存で公開位置と地名が書かれ、取得を待つ天気の行ができる
    - 精度を「約 1 km」→「市区町村」→「約 1 km」と変えても円が同じ
    - 同じ会員の近い 2 地点が同じ円になる
    - 本文だけの保存では天気が保たれ、地点か精度を変えると天気が作り直される
    - 「国」では天気の行がない。外す指定で位置と天気が消える
    - ログに座標がない
  - _Depends: 3.1, 3.2, 3.3, 4.1_
  - _Requirements: 1.10, 1.12, 1.13, 1.14, 2.5, 2.6, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 4.3, 7.1, 7.2, 7.3_

- [x] 4.3 位置のサービスの、詳細と一覧のための読み出しを作る
  - 詳細のために、公開位置、天気の状態、本人のときだけ地点と選んだ精度を返す。位置がなければ「なし」
  - 一覧のために、渡された投稿の id の地名の材料をまとめて返し、位置がない投稿は入れない
  - 完了状態：結合テストで、本人には地点が入り、本人でなければ地点の欄がなく、応答のどこにも丸める前の緯度経度がないこと、一覧の地名がそろうことを確かめる
  - _Requirements: 4.1, 4.2, 7.3, 9.1, 9.2, 9.3, 10.1_

- [x] 4.4 (P) 天気の取得とやり直しの処理を作る
  - 起動の 1 分後とその後 5 分ごと、保存のあとの呼び出しで動き、重ねて動かさない。タイマーは止められるようにする
  - 1 回の処理：24 時間を過ぎた取得を待つ天気を取得できないにする。次の試行の時刻を過ぎたものを、削除済みでない投稿だけ、古い順に 20 件まで選ぶ。格子と時刻で使い回しの表を引き、なければ提供元に求めて使い回しの表に入れてから写す。失敗したら回数を増やし、2、5、10、30、60 分、その後 60 分ごとに次の試行を延ばす。上限の応答を受けたらその回の残りを止める
  - 写すときは、選んだときと同じ状態と要求の時刻の行だけを更新する
  - ログは件数（取得、使い回し、失敗、打ち切り）と誤りだけにし、座標を出さない
  - 完了状態：固定の提供元と差し替えの提供元を使う結合テストで、取得、使い回し（提供元を 1 回だけ呼ぶ）、失敗で間隔が延びる、24 時間で取得できないになる、削除済みは選ばない、途中で地点が変わった行を上書きしない、上限でその回が止まることを確かめる
  - _Boundary: WeatherJob_
  - _Depends: 3.4, 4.1_
  - _Requirements: 7.1, 7.2, 7.6, 7.7, 7.8, 7.10, 10.3, 11.5_

- [x] 4.5 (P) 位置と天気の消去の手順を作る
  - 削除の日時が本文の消去の基準より前の投稿の、位置と天気を消す。あわせて、取ってから 7 日を過ぎた天気の使い回しの行を消す
  - 完了状態：結合テストで、削除から 180 日を過ぎた投稿の位置と天気が本文と同じ回で消え、180 日に満たない投稿と削除済みでない投稿の行は残ることを確かめる
  - _Boundary: LocationPurgeStep_
  - _Depends: 4.1_
  - _Requirements: 10.2_

- [x] 5. API：窓口と起動
- [x] 5.1 地点の確かめと区域の形の窓口を作り、API のアプリにつなぐ
  - 位置の入力のスキーマ（緯度経度は有限の数、精度は 5 つのどれか）を作る。投稿の窓口も同じスキーマを使う
  - 地点の確かめは POST、会員だけ、同じ origin だけにする。誤りは `fields.location` の 400、区域のデータがなければ 503
  - 市区町村と都道府県の形、国の形を、未ログインでも読める GET で返し、1 日のキャッシュを付ける。なければ 404
  - API のアプリの依存に位置のサービスと天気の処理を足し、テストの支えもそろえる
  - 完了状態：結合テストで、確かめが地名と国外かどうかを返すこと、未ログインは 401、別の origin は 403、陸から遠い地点は 400、区域の表が空なら 503、形の窓口がキャッシュの指定つきで返り、ないコードは 404 になることを確かめる
  - _Depends: 4.2, 4.3_
  - _Requirements: 1.14, 2.5, 5.4, 13.4_

- [x] 5.2 投稿の窓口に、位置の入力と応答を足す
  - 作成と編集の本文に位置を足す。作成で省略と「なし」は位置なし、編集で省略は変えない（差し込み口を渡さない）、「なし」は外す
  - 位置の確かめに失敗したら、070 の検査の前に `fields.location` の 400 を返し、投稿は作らない
  - 区域のデータがなければ、位置つきの作成と編集は 503 にする（位置なしの投稿はそのまま作れる）
  - 保存の成功のあとに、待たずに天気の処理を呼ぶ
  - 詳細は表示してよい状態のときだけ位置を足す。最近の投稿、日の投稿、自分の投稿の一覧の各項目に地名を足し、自分の投稿の一覧では削除済みの項目の地名を「なし」にする
  - 完了状態：結合テストで次を確かめる
    - 位置つきの作成と編集、省略で変わらない、「なし」で外れる
    - 陸から遠い地点で 400 になり、投稿も作られない
    - 区域の表が空なら位置つきの作成が 503 になり、位置なしの作成は成功する
    - ほかの会員、未ログイン、一覧、自分の投稿の一覧の応答に丸める前の緯度経度がない
    - 会員だけ、一時非表示、削除済みの投稿の詳細に位置がない
  - _Requirements: 1.10, 1.12, 1.13, 1.14, 4.1, 4.2, 5.8, 7.6, 9.1, 9.2, 9.3, 10.1_

- [x] 5.3 API の起動に、天気の処理と消去の手順をつなぐ
  - 環境変数で天気の提供元を選び、天気の処理を起動し、終わるときに止める
  - 定期的な処理に位置と天気の消去の手順を渡す
  - 起動時に区域のデータの版の記録を確かめ、なければ警告のログを出す
  - 完了状態：起動と終了のテストで、天気のタイマーが起動して終了で止まり、区域のデータがないと警告が出ることを確かめ、`pnpm typecheck` と API のテストがすべて通る
  - _Requirements: 7.1, 10.2, 11.3, 11.5_

- [x] 6. Web：基盤の部品
- [x] 6.1 (P) ほかの機能の部品を index から使えるようにする
  - 天文現象の機能から、日月の出没の時刻、出没の読み出し、照合の範囲の注記を書き出す
  - 星図の機能に index を作り、条件から星図の URL を作る部品を書き出す
  - 設定の機能の精度の選択に、誤りの結び付け（説明の id と誤りの状態）を足し、index から書き出す
  - 完了状態：既存の部品のテストが通り、精度の選択の部品のテストで、誤りがあると `aria-invalid` と `aria-describedby` が付くことを確かめる
  - _Boundary: astronomy-events index, star-chart index, auth-users PrecisionPicker_
  - _Requirements: 2.1, 6.4, 6.5, 8.2, 13.3_

- [x] 6.2 (P) 地図の設定、地名の書式、星図の日時、地点の確かめの呼び出しを作る
  - Web の環境変数から地図の設定を作る
  - 地名を日英で組み立てる（日本語は「長野県 南牧村」、英語は「南牧村, Nagano」、国だけなら国名）。精度と公開位置から、地図の内容を読み上げで伝える説明文を作る
  - 星図を開く日時を、その場所の日の入りの 1 時間後、なければ対象日のその場所の 21 時にし、日本時間の文字列にする
  - ブラウザから地点の確かめを呼ぶ部品を作る
  - 完了状態：単体テストで、日英と精度ごとの地名と説明文、日の入りの 1 時間後と日の入りがない日の 21 時、国外の時刻帯での日時を確かめる
  - _Boundary: MapConfig, place-format, star-chart-time, client-api_
  - _Depends: 1.1, 1.4_
  - _Requirements: 5.5, 8.2, 8.3, 11.4, 13.2_

- [x] 6.3 Leaflet の地図の部品を作る
  - ブラウザだけで読み、読む前とスクリプトが動かないときは説明文を出す。タイルが読めなくても説明文を残す
  - 公開の表示：「正確な地点」は印（街路が見える縮尺）、「約 1 km」は円（印なし）、区域と国は形を読んで塗る。国外では最大の縮尺を国外の上限にする
  - 本人の表示は、公開の形に加えて地点の印を出す
  - 入力の使い方：クリックで地点を置き、中心の十字の印と地図の外の「地図の中心を地点にする」ボタンで中心を地点にする。キーボードで地図を動かせる
  - 右下に地図の出典と出典の一覧へのリンクを出す。目印の画像と CSS は Leaflet のものを使い、上書きはトークンだけにする
  - 完了状態：部品のテストで、精度ごとの形と縮尺、公開では印がなく本人では印がある、クリックと中心のボタンで地点が渡される、スクリプトが動かないと説明文が出る、出典が出ることを確かめる
  - _Depends: 6.2_
  - _Requirements: 1.6, 1.7, 4.5, 4.6, 5.4, 5.5, 5.6, 5.7_

- [x] 7. Web：画面
- [x] 7.1 フォームの位置の欄と、公開精度の折りたたみを作る
  - 「投稿に位置情報を付ける」のチェックボックスを作る。オンのときだけ地図、「現在地を使う」、公開精度、公開の説明を出す
  - 「現在地を使う」は押したときだけブラウザの位置情報を求める。失敗したら欄の下に出し、地点を変えない
  - 地点か精度が変わったら少し待って地点の確かめを呼び、地名を読み上げの領域に「地点を {地名} に置きました」と出す。国外なら国として公開する注記を出し、陸から遠ければ欄の誤りにする
  - 公開精度は閉じた折りたたみにし、見出しに選んだ段階を出し、誤りがあれば開いて結び付ける
  - フォームが送る値にする部品を作る（オフなら位置なし、オンで地点がなければ誤り）
  - 完了状態：部品のテストで、作成の初期値がオフで精度が会員の既定、編集の初期値が保存した地点と精度、地点なしの誤り、現在地の失敗で地点が変わらない、確かめの地名の読み上げ、国外の注記、折りたたみの見出しと誤りで開くことを確かめる
  - _Depends: 6.1, 6.3_
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.11, 2.1, 2.2, 2.3, 2.4, 2.5, 13.3, 13.4_

- [x] 7.2 (P) 天気の表示と、カードの地名の 1 行を作る
  - 天気は、取得中に「天気を取得しています」、取得できないときに「天気を取得できませんでした。」、取得済みで天候、気温、湿度、風速、天気の時刻（日本時間）を出し、提供元のリンクを添える。単位はどの言語でも °C、%、m/s
  - カードの地名は、地名があるときだけ 1 行で出す
  - 完了状態：部品のテストで、天気の 3 つの状態、数値の桁と単位（英語でも同じ）、提供元のリンク、地名がないと行が出ないことを確かめる
  - _Boundary: WeatherView, PlaceLine_
  - _Depends: 6.2_
  - _Requirements: 7.4, 7.5, 7.7, 7.8, 7.9, 9.1, 9.2, 9.3_

- [x] 7.3 「場所と空のようす」の節を作る
  - 見出し、地図、「{地名}（{公開精度}）」の説明、本人には「ほかの人には {地名}（{公開精度}）として表示されています」を出す
  - 「国」以外では、公開位置の点で対象日の日月の出没を読み、4 つの時刻と照合の範囲の注記を出す。国外では時刻帯のずれを添える。読めなければ天文現象の読み込みの誤りを節の中に出し、ほかは出す
  - 「国」以外では天気と「この場所の星図を見る」の導線（日の入りの 1 時間後、または 21 時、地名は 40 文字まで）を出し、「国」では出没、天気、星図の導線を出さない
  - 完了状態：部品のテストで、精度ごとの出し分け、本人の注記、出没を読めないときもほかが出ること、星図の URL の日時と地点と名前を確かめる
  - _Depends: 6.1, 6.3, 7.2_
  - _Requirements: 4.5, 5.1, 5.2, 5.3, 5.6, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 7.3, 8.1, 8.2, 8.3, 8.4_

- [x] 7.4 070 の画面に、位置の欄、「場所と空のようす」、カードの地名をつなぐ
  - 投稿のフォームに位置の欄を足し、誤りの要約に並べ、サーバの `fields.location` を欄の誤りに写す。送るときに位置の値を足す
  - 作成の画面は会員の既定の精度、編集の画面は保存した地点と精度を渡し、どちらも地図の設定を渡す
  - 投稿の詳細の表示に、2 つの列の下の全幅の差し込みの領域を足し、位置があれば「場所と空のようす」を渡す。表示してよい状態でなければ渡さない
  - トップ、日の詳細、自分の投稿の一覧のカードに地名の 1 行を足す
  - 完了状態：部品のテストで、位置の誤りが要約に並ぶこと、詳細に位置があるときだけ節が出ること、カードに地名が出ることを確かめ、070 の既存の部品のテストがすべて通る
  - _Depends: 5.2, 7.1, 7.3_
  - _Requirements: 1.1, 1.11, 2.2, 5.1, 5.2, 5.8, 9.1, 9.2, 9.3, 13.3_

- [x] 7.5 (P) 出典表示とプライバシーポリシーの節を本物の文面にする
  - 出典表示の「地図」の節に、地理院タイル、国土数値情報、Natural Earth、timezone-boundary-builder の名前、提供元、ライセンス、リンクと、取り込んでいる区域のデータの版を出す。「天気」の節に Open-Meteo（CC BY 4.0）を出す
  - プライバシーポリシーの「位置情報の扱い」「第三者への提供」と、保存の期間の位置と天気の部分を、準備中から本物の文面にする
  - 完了状態：ページの部品のテストで、各節の項目と版、プライバシーポリシーの本文が日英で出ることを確かめる
  - _Boundary: attribution, privacy content_
  - _Depends: 1.1, 1.3_
  - _Requirements: 11.2, 12.1, 12.2, 12.3, 12.4, 12.5_

- [x] 8. 検証：E2E と、全体の検査
- [x] 8.1 位置と天気の E2E を作る
  - 地図の画像の要求を 1 px の画像で返す支えを作る。天気は固定の値の提供元、区域は fixture を使う
  - 会員が地図の中心のボタンで地点を置き「市区町村」で投稿し、詳細で地名、出没、天気、星図の導線を見る。未ログインでも同じ公開の表示で、地点の印がない
  - 本人の詳細に「ほかの人には…として表示されています」と地点の印がある
  - 精度を「国」に変えると出没、天気、星図が消え、位置を外すと節が消える
  - トップと日の詳細のカードに地名が出て、星図の導線で地点と日時の入った星図の画面が開く
  - 完了状態：Compose の中の Playwright で新しい E2E がすべて通る
  - _Requirements: 1.3, 1.7, 1.10, 2.6, 4.5, 4.6, 5.1, 5.2, 5.3, 6.1, 6.2, 7.1, 7.3, 8.1, 8.2, 8.4, 9.1_

- [x] 8.2 既存の E2E を合わせ、全体の検査を通す
  - E2E の投稿の支えに、位置つきの投稿を作る手段を足す
  - はみ出しの検査に、位置つきの投稿の詳細（本人と未ログイン）と、位置をオンにした作成の画面を足し、360〜1920px、日英、ライトとダークで確かめる
  - 完了状態：`pnpm typecheck`、`pnpm lint`、`pnpm test`、結合テスト、E2E のすべてが通る
  - _Requirements: 13.5_

## Implementation Notes
- 1.1：位置の型と定数は `@menehune/shared` の locations.ts（index から書き出し）。`isValidLatLon` は範囲と有限の数だけを見る。「小数 6 桁まで」は 5.1 の位置の入力の zod のスキーマで確かめる。地名の書式の関数は shared に置かず、Web の place-format（6.2）が持つ。全体の `pnpm test` では既存の perf 8.5 のテスト（astro-core の events、API の astronomy-events）が負荷で 1 秒を超えて落ちることがある（単独では通る。080 とは無関係）
- 1.2：点の列（customType）は書くときに `ST_SetSRID(ST_MakePoint(lon, lat), 4326)`、読むときに EWKB を TS で読む（`parsePointEwkb`。ST_X/ST_Y と同じ値になることをテストで確かめた）。多角形の列の TS の値は EWKB の 16 進の文字列で、取り込みの SQL だけが書き、形は ST_AsGeoJSON で読む。後のタスクのために `@menehune/db` から `lte`、`ne`、`exists` も書き出した。天候の値は DB の検査を置かず、TS の型だけで縛る。drizzle-kit の生成のファイル名は乱数になるので、`0003_post_location_weather.sql` に直し、`_journal.json` の tag も合わせた
- 1.3：080 のキーは import-mock-messages.test.ts の LATER_SPEC_KEYS（080 の区画）にある。主なもの：位置の入力 `location.current`、`location.center`、`location.map.label`、`location.point.{unset,checking,placed}`、`location.abroad-note`、`location.owner-note`、`location.place.municipality`、`location.star-chart-link`、誤り `location.error.{point-required,out-of-range,far-from-land,precision-invalid,geolocation-failed}`、503 の `error.unavailable`、地図 `map.describe.{exact,fuzzed-1km,municipality,prefecture,country,owner}`（引数は `{region}` と `{precision}`）、`map.caption`、`map.unavailable`、`map.attribution-list`、天気 `weather.{pending,unavailable,credit,label,observed-at,temperature,humidity,wind}`、`weather.condition.*`、出典 `attribution.map.*`（`dataset-version` は n03Version、n03BaseDate、naturalEarthVersion）と `attribution.weather.*`、プライバシー `privacy.location.body`、`privacy.sharing.body`。既存のまま使うもの：見出し `screen.post-detail.location`、折りたたみ `location.summary`＋`location.label`、チェックボックス `screen.post-edit.location-on`／`location-hint`、出没 `astro.riseset.*`、`almanac.riseset-none`。精度の段階名は要件 2.1 に合わせて「正確な地点」／「Exact spot」に直した（060 の SettingsForm.test.tsx の期待も直した）。privacy.sharing.body は提供元の名前を固定で書いているので、提供元を替えるときは文面も直す
- 1.4：依存は leaflet 1.9.4、@types/leaflet 1.9.23（web）、geo-tz 8.1.11（api）。API の env：`WEATHER_PROVIDER`（スキーマの既定は open-meteo、`.env.example` は fixed）、`WEATHER_API_URL`／`WEATHER_HISTORY_API_URL`（Open-Meteo の既定）、`WEATHER_API_KEY`（なければ null）、`LOCATION_FUZZ_SECRET`（必須、32 文字以上）。fixed と production は起動を拒む。Web の env の `MAP_*` はサーバの側だけで読む（NEXT_PUBLIC_ にしない。地図の設定は props で渡す）。手元の `.env` に `LOCATION_FUZZ_SECRET` がないと api が起動しない（`.env.example` の区画を写す）
- 2.1：fixture は packages/db/geo/fixtures/、読み込みは `loadGeoFixture(url, { ifEmpty })`（packages/db/scripts/geo-fixture.ts）。結合テストは `@menehune/db/test-support` の `loadGeoFixture(database.url)` を `runMigrations` のあとに呼ぶ。テストの地点は `GEO_FIXTURE_POINTS`（chiyoda、tokyoStation、chuo、yokohama、sagamihara、minamimaki、shikotan、tokyoUnassigned（所属未定地、最も近いのは中央区）、offshore1km（色丹の約 1 km 沖）、offshore30km（どこからも 22 km より遠い）、koreaOffshore（KR の約 7 km 沖）、seoul、honolulu、paris）。fixture の本州の形は東京湾の海も覆うので、海上のテストは色丹の周りを使う。geo_datasets の版は `fixture:N03-2026`、`fixture:5.1.2`（版を定数と完全一致で比べる実装では `fixture:` を許すこと）。Compose の migrate は `GEO_FIXTURE=enabled` のときだけ `--if-empty` で入れる。`--if-empty` なしで流すと実データも上書きする（2.2 の手順書に書く）
- 2.2：手順は `pnpm --filter @menehune/db db:geo:{fetch,build}` と `docker compose --profile geo run --rm geo-import`（GDAL は ghcr.io/osgeo/gdal:ubuntu-small-3.13.4）。実データでは市区町村 1,747、都道府県 47、国 245。build は約 2 分、fixture の 11 点の判定はまとめて 131 ms。開発の DB は fixture に戻してある。`.geo-cache/` に実データ（約 800 MB）が残る（git の管理外）。N03 を geo-fetch で一から取り直す経路は、実データではまだ試していない
- 3.1：公開位置の計算は apps/api/src/locations/public-location.ts（`memberFuzzKey`、`fuzzedCenter`、`toPublicLocation`、`publicPointOf`、`weatherGridOf`、テスト用に `offsetPoint`、`distanceMeters`）。区域の判定の型 `Resolution` は locations/resolution.ts にあり、geo-lookup.ts が書き出す。レビューで、設計の「100 m への押し出し」が地点を 1 m 未満で復元させることがわかり、利用者の判断で押し出しを外した（要件 3.3、設計、research を改訂）。中心は（会員の鍵、セル）だけで決まり、地点との距離は 1000 m 未満。経度 180 は −180 とみなす
- 3.2：`createGeoLookup(db)`（apps/api/src/locations/geo-lookup.ts）。区域のデータがないときは `GeoDataMissingError` を投げる（JP の行や都道府県の行がないときも同じ。窓口で 503 にする）。形は `GeoJsonMultiPolygon`（geo-lookup.ts で定義、Web で使うなら shared に移すかを決める）。同じ距離ならコードの小さいほう。KNN の限界（高い緯度、経度 ±180）と、日本の形の中で市区町村から遠い点が国外の JP になることは、design の GeoLookup に書いた
- 3.3：`createTimeZoneLookup()`（apps/api/src/locations/time-zone.ts）。geo-tz（CJS 専用、1970 年版）は最初の国外の呼び出しで createRequire で読む（import の時点では読まない）。geo-tz が空を返したときは投げる（妥当な緯度経度では起きない。呼ぶ側は受け止めなくてよい）。読んだ形は geo-tz の Map に残る（上限はデータの大きさ）
- 3.4：`createOpenMeteoProvider({ forecastUrl, historyUrl, apiKey, fetch?, timeoutMs? })` と `createFixedWeatherProvider()`（apps/api/src/locations/weather-provider.ts）、WMO の表は weather-codes.ts の `conditionOfWmoCode`。座標は小数 2 桁で送るので、呼ぶ側は `weatherGridOf` の格子の点を渡す。429 は rate-limited、5xx・通信・時間切れ・URL を組み立てられないときは unavailable、ほかの 4xx・形の違い・値の欠け・表にない符号は invalid-response。どの経路でも投げない。ログは出さない
- 4.1：`PostWriteHook`（post-store.ts）は create では回数の確認と INSERT のあと、update では UPDATE のあとに同じトランザクションで呼ばれ、`createdAt` は投稿の行の値（編集でも元の作成の時刻）。投げると投稿の行も保存されず、ログも出ない。`MaintenanceStep`（maintenance.ts）は本文の消去のあと、同じトランザクションで `{ content: 本文の消去の基準 }` を受ける。手順の名前を notices、posts、comments にしない（ログの件数を上書きする）。`undeletedPostsCondition()` は visibility.ts
- 4.5：`locationPurgeStep`（apps/api/src/locations/purge.ts、名前 'locations'）。返す件数は消した post_locations の行の数（天気の行は外部キーの連鎖で消える。使い回しの行の消去は数えない）。基準は本文の消去と同じ `deleted_at < cutoffs.content`（退会による削除も含む）。5.3 で `startMaintenance(..., { steps: [locationPurgeStep] })` に渡す
- 4.4：`startWeatherJob({ db, provider, logger, now? })`（apps/api/src/locations/weather-job.ts）は `{ kick, runOnce, stop }` を返す。1 分後に 1 回目、その後 5 分ごと、重ねない。rate-limited の行は失敗として数えてからその回を止める。古い順は requested_at、post_id の昇順。公開位置の点がない行は選ばず 24 時間で unavailable。誤りのログは Drizzle の params と pg の detail を落とす（cause は code と message だけ）。server.ts でのつなぎと 4.2 からの kick は 5.3
- 4.2：`createPostLocationService(deps)`（apps/api/src/locations/post-location-service.ts）。prepare / preview / hookFor のみ（forPost / placesFor は 4.3）。preview は 0 埋めの鍵で toPublicLocation を通し中心を捨てる（地名と実際の精度は鍵によらない）。保存は差し込み口の tx だけ、deps.db は 4.3 用。時刻帯は公開位置の点で引く。天気は新しい行か、地点か選んだ精度が変わったときだけ作り直す（observed_at は作成の日時の UTC 正時）。`location saved` のログはコミット前に出る。kick（天気の処理を起こす）は 5.3 でつなぐ
- 6.1：astronomy-events の入口が `RiseSetTimes`、`loadRiseSet`、`AccuracyNote`（と型 `RiseSetSource`、`RiseSetData` など）を書き出す。入口は next/headers に依存するので Client の部品から読まない。star-chart の入口は `starChartHref({ at, latitude, longitude, name })` だけで、名前は 40 コードポイントに切り、空なら name を付けない（PlaceAndSky で切らなくてもよい）。auth-users の入口が `PrecisionPicker`（`invalid`、`describedBy` で fieldset に aria-invalid と aria-describedby）を書き出す。features 間を index だけから読む決まりは eslint で強制していない
- 6.2：features/post-location-weather の `loadMapConfig()`（サーバ専用、Client は `import type { MapConfig }` だけ）、`formatPlace(place, locale)`、`describeMap(location, locale, { owner? })`（本人は map.describe.owner を後ろに足す）、`starChartTime(riseSet | null, targetDate, timeZone)`（`loadRiseSet` の `result.ok ? result.data : null` をそのまま渡せる。出力は `starChartHref` の at の形）、`previewLocation(input, signal?)`（いまは素の fetch。5.1 のあとで型付きのクライアントに替える）
- 4.3：`forPost(postId, isAuthor)` と `placesFor(ids)`（post-location-service.ts、型 `PostLocationView`、`OwnLocation` も同じファイル）。`own` は本人でなければキーを置かない（design を改訂。5.2 の zod は `.optional()`、Web は `own !== undefined` で本人の表示）。`domestic` は行から推し量る（design の「国内かどうかの推定」）。どちらも削除済みの投稿を除く。placesFor は空なら問い合わせない。表の検査に反する行では投げる（500）
- 7.5：出典の地図の節（地理院タイル、国土数値情報 N03、Natural Earth、timezone-boundary-builder）と版の行（`versionNote`、GEO_DATASET_VERSIONS、基準日は ISO の書式）、天気の節（Open-Meteo）。プライバシーポリシーで準備中に残るのは「お問い合わせ」だけで、e2e/layout.spec.ts の期待もそれに合わせた（E2E は 8.2 で流す）。天気の使い回しの表（7 日）は個人と結び付かないのでポリシーに書かない
- 7.2：`WeatherView`（pending と unavailable は role=status、取得済みは天候・気温・湿度・風速と日付つきの天気の時刻（日本時間）と Open-Meteo のリンク。リンクは取得済みのときだけ）と `PlaceLine`（Client の部品。place が null なら何も描かない。PostCard と MyPostList が Client なので Client のまま使う）。天気の時刻は辞書の weather.observed-at（ja「{time} 時点」、en「As of {time}」。要件 7.4 を「観測」から改めた）
- 5.1：`locationRoute`（apps/api/src/routes/post-location-weather.ts）。`locationInputSchema`（post-location-weather-schemas.ts、小数 6 桁まで、範囲はサービスが見る）は 5.2 でも使う。preview の形の誤りは `fields.location`（精度だけなら `location.error.precision-invalid`、ほかは out-of-range。Web の client-api も precision-invalid を受ける）。形は `/geo/areas/:kind/:code`（municipality|prefecture）と `/geo/countries/:code`、200 だけ `public, max-age=86400`。AppDeps に `locations` と `weatherJob`。test-support は `noopWeatherJob()` が既定で `weatherJob` を差し替えられる。GeoLookup は窓口の中で作る
- 5.3：`startLocationRuntime`、`createWeatherProviderFromEnv`、`checkGeoDatasets`（apps/api/src/locations/runtime.ts）。server.ts は runtime の `locations` と `weatherJob` を createApp に渡し、runtime 全体を createShutdown の `maintenance` に渡す（天気と定期的な処理の両方のタイマーを止める）。起動時の確かめは geo_datasets の記録だけ（空の区域の表は 503 の経路）。kick は窓口（5.2）から `deps.weatherJob.kick()` で呼ぶ
- 6.3：`LeafletMap`（mode は public / owner / picker）と `map-view.ts`（React に依存しない Leaflet の組み立て）、`mapSubjectOf(location)`（map-subject.ts、'use client' なしでサーバからも呼べる）、`fetchAreaShape`（素の fetch）。Leaflet は useEffect の動的な import で読む（design を改訂）。拡大と縮小の名前は辞書の map.zoom-in / map.zoom-out。表示の地図はキーボードとホイールでの拡大を止め、入力の地図だけ動かせる。7.1 への申し送り：preview が国外と返したら、picker に `domestic` を渡して `maxZoomAbroad` にする（MapController に setDomestic を足し、map.setMaxZoom とタイルの層の maxZoom を替える。作り直さない）。next build と実際のブラウザでの leaflet.css・png の import・:global の CSS は 8.x の E2E で確かめる
- 5.2：投稿の本文の `location` は `locationInputSchema.nullable().optional()`。prepare は 070 の検査より前（意味の誤りは fields.location だけ、形の誤りはほかの欄と一緒に返す。PUT では所有者の確かめより前なので他人の投稿でも 400/503 になりうる）。kick は位置を書いたときだけ。詳細は visible のときだけ `location: PostLocationView | null` のキーを置き、ほかの状態ではキーなし。一覧の各項目は `place: PlaceName | null`（自分の投稿の削除済みは null）。web の 070 のテストの fixture に place / location を足した（本番コードは 7.4）
- 7.3：`PlaceAndSky`（async の Server の部品、props `{ location, targetDate, mapConfig }`、location は Web 側の同じ形の型 `PlaceAndSkyLocation`）。出没と星図は本人の表示でも公開位置の点だけから読む（own は owner の地図の印だけ）。見出しは h2（id は固定の `place-and-sky-heading`、1 ページに 1 つ）。7.4 では詳細の全幅の領域に渡すだけ。実際のブラウザでの描画は 8.x の E2E で確かめる
- 7.1：`LocationField`（props value / onChange / error / idPrefix / mapConfig。チェックボックスの id は idPrefix、欄の誤りの id は `{idPrefix}-error`）、`PrecisionField`、`initialLocationValue` と `toLocationInput`（location-form-value.ts）。現在地は位置の入力のスキーマに合わせて小数 6 桁に丸める（design の「丸めない」は公開精度に合わせて粗くしない意味）。確かめは 400 ms 待ってから、前を中断。陸から遠い誤りは保存前は欄の中だけ（role=alert）、保存時の 400 は 7.4 で要約に並べる。preview が国外なら picker に domestic=false（setDomestic）。index.ts は 7.4 で作る
- 7.4：features/post-location-weather/index.ts は Client でも読めるもの（LocationField、PlaceLine、initialLocationValue、toLocationInput と型）だけ。PlaceAndSky と loadMapConfig はサーバ専用なので app/ のページがファイルから直接読む。070 の PostForm・PostCard・MyPostList は 080 の index を読み（逆向きは禁止）、PostDetailView は `afterColumns`（visible のときだけ、2 列の下の全幅）。PostForm は常に location を送る（オフなら null）。編集のページは getMember の失敗で共有の既定の精度にする。client の bundle の大きさは 8.x の next build で確かめる
- 8.1：e2e/post-location-weather.spec.ts（2 本）と e2e/helpers/offline-map.ts（`blockExternalRequests`：別の origin の画像は 1 px の PNG、ほかは止める）。天気と区域は .env の `WEATHER_PROVIDER=fixed` と `GEO_FIXTURE=enabled` に頼る（ほかの E2E 用の設定と同じ扱い）。キーボードの操作は Leaflet のアニメーションの終わりを待つ（waitForMapToSettle）。fixture では入力の地図の初めの中心が国外の JP になる（fixture だけのこと）。実際のブラウザ（next dev）で leaflet.css、目印の png、:global の CSS は動いた。next build は 8.2 で確かめる
- 8.2：E2E の `createPostViaApi` に `location`（`E2E_GEO_POINTS.minamimaki`）、overflow.spec.ts に位置つきの詳細（本人と未ログイン）と位置をオンにした作成の画面。区域の形の path に `data-map-shape="area"`。天気の処理は動いている間の要求を後の 1 回にまとめる（design を改訂）。next build は apps/web/.next に tmpfs を重ねて確かめた（Leaflet 本体は別の chunk で gzip 43.6 KB）。全体の pnpm test では既知の perf 8.5 の 2 件が負荷で落ち、単独では通る
- 検証（validate-impl 1 回目、NO-GO）の直し：DB の問い合わせの誤りのログに座標が出うる（4.3）ので、`errorForLog`（apps/api/src/http/log-sanitize.ts）を logger の serializer に通し、天気の処理も共有する。あわせて steering の tech.md・structure.md、roadmap、design.md（構成図、File Structure Plan、Allowed Dependencies、Implementation Decisions）、docs/development.md（LOCATION_FUZZ_SECRET を替えると円が動く）を直した
- 検証（validate-impl 2 回目、NO-GO）の直し：編集の画面は本文だけの編集でも位置を送るので、`save()` が毎回地名と公開位置を作り直し、区域のデータの更新後に既存の投稿の地名が変わっていた（3.11。鍵の入れ替え後に「約 1 km」の円も動いた。3.4）。前の行と地点・選んだ精度が同じなら `updated_at` だけを進めて保つようにし、結合テスト 2 本を足した。全体の実行では perf 8.5 が負荷で落ちることがある（単独では通る）。ホストの `pnpm` は node_modules を張り直して Compose の api の tsx watch を止めるので、検証中は vitest / tsc / eslint を直接呼ぶ
