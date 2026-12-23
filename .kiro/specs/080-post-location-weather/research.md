# Research & Gap Analysis: 080-post-location-weather

調べた日：2026-12-19。対象：`requirements.md`（13 の要件、87 の受け入れ基準）。
既存のコードの調査と、外部の依存の調査（公式の文書）をもとにまとめた。外部の事実のうち、一次の資料で確かめていないものには「未確認」と書いた。

## 1. いまあるもの（Current State）

### DB と PostGIS
- DB のイメージは `postgis/postgis:18-3.7`（`compose.yaml`）。PostGIS は `packages/db/migrations/0000_platform.sql:6` で有効になっている
- 空間の列は、まだどこにもない。drizzle-orm 0.45.4 の組み込みの `geometry()` は点だけを扱い、多角形には `customType` か SQL が要る
- 構造の変更は、`drizzle-kit generate` で作った SQL を、自前の migrator（`packages/db/src/migrator.ts`）が 1 件ずつトランザクションで適用する。適用済みの SQL はチェックサムで固定される。手順書（`docs/development.md`）には「空間型の列は生成された SQL を確かめる（型、SRID、GiST）」とある
- DB のイメージには `shp2pgsql`、`ogr2ogr` がない（`psql` はある）

### データの取り込みの前例
- star-catalog、astro-core、almanac-core は、手で動かす取得のスクリプト（`scripts/fetch-*.ts`）と、前処理で作ったデータを commit する方式。最大でも 564 KB で、LFS はない
- DB にデータを入れる種まき（seed）や取り込みのサービスはない。Compose のサービスは `deps`、`db`、`migrate`、`api`、`web`、`e2e`

### API
- 外部への `fetch` はまだない（時間切れ、やり直し、User-Agent の前例がない）
- 環境変数は `apps/api/src/env.ts` の zod の `apiEnvSchema` で検証する。`.env.example` と `env.test.ts` に足す
- 定期的な処理は `apps/api/src/posts/maintenance.ts`（1 回目は 1 分後、その後 1 時間ごと。1 つのトランザクションで消す）。`shutdown.ts` は `Pick<MaintenanceJob, 'stop'>` を 1 つ受け取る
- 投稿の書き込み：`post-store.ts` の `create`（トランザクションで回数の検査と挿入）、`update`（トランザクションなし、1 つの UPDATE）。`PostInput` は `{targetDate, body, guestVisible}`、zod の `postInputSchema` は 3 つの項目の strict object
- 投稿者の判定 `isAuthor` は `post-store.ts:314`。詳細の応答はそのまま返す
- 削除した本文の消去は `maintenance.ts:38-42`（`body` だけを null にする）
- 位置の精度の値 `LOCATION_PRECISIONS` と既定値は `packages/shared/src/member.ts:5-9`
- 日月の出没の API（`/api/astronomy/rise-set`）は `tz` を受け付ける（IANA の名前を Intl で検査）

### Web
- `PostForm.tsx` は `targetDate`、`body` の 2 つの項目の検査と、誤りの一覧（role=alert）と項目ごとの表示を持つ。コメントに「位置情報の欄は 080 が足す」とある
- 投稿の作成の画面は `member.settings` を読める（`defaultLocationPrecision` も使える）。編集の画面は詳細の応答（`loadPostDetail`）を使う
- `PostDetailView.tsx` は投稿とコメントの 2 つの列。「場所と空のようす」はその下に置ける
- `PrecisionPicker`（`features/auth-users/`）は開いたままの 5 択。`index.ts` から書き出しておらず、誤りの表示と折りたたみがない
- Leaflet と react-leaflet は依存にない。ブラウザだけの部品は `next/dynamic(..., { ssr: false })` の前例がある（`features/star-chart/StarChart.tsx:30`）
- 現在地は star-chart の `ConditionsForm.tsx:118-140` に前例がある（`getCurrentPosition`、10 秒、小数 2 桁に丸める）。書き出しておらず、丸めるので、080 は形だけを借りる
- 日月の出没の表示：`RiseSetSection` は東京に固定。`RiseSetTimes` は `riseSet.timeZone` で書式を整えられる。`loadRiseSet({date, observer, timeZone})` がある
- `@menehune/i18n` の `formatDate` は、日本時間以外では `(GMT+5:30)` の形のずれを添える。時刻帯の名前は添えない
- 星図の URL を作る関数は書き出されていない（`features/star-chart/conditions.ts:170` の `toSearchParams`）。`at` は日本時間、`name` は 1〜40 文字、緯度経度は小数 4 桁
- 出典表示（`content/attribution.ts:140-141`）の `map` と `weather` は空で、「準備中」を出している。プライバシーポリシー（`content/privacy.ts:21-22`）の `location` と `sharing` も準備中。`privacy.test.ts:37` は保存の期間の日数が 30、180、90 だけであることを検査している
- next.config に CSP はない

### 辞書
- `location.*`、`map.*`、`weather.*`、`screen.post-edit.location-*`、`screen.post-detail.location` はモックから移してある。ただし `map.describe.*` は「模式地図」の文面で、`location.precision.exact` は「正確な位置」（要件は「正確な地点」）
- 足りないもの：「天気を取得しています」、「この場所の星図を見る」、「現在地を使う」、陸から遠い地点の誤り、国外では国として公開する注記、本人への「ほかの人には…として表示されています」、都道府県と国の英語の名前
- 辞書は凍結の仕組み（`import-mock-messages.test.ts`）で守られている。新しいキーは `LATER_SPEC_KEYS` の 080 の区画に、モックのキーの文面を変えるときは `LATER_SPEC_CHANGED_KEYS` に足す

### E2E
- 投稿の下ごしらえは `e2e/helpers/posts.ts` の `createPostViaApi`。はみ出しの検査は `e2e/overflow.spec.ts` の `PAGES`
- コンソールの警告と誤りでテストを落とす。外部への要求を遮断する共通の仕組みはなく、spec ごとに `page.route` で止めている

## 2. 外部の依存（調べた事実）

| 項目 | 事実 | 出典 |
|---|---|---|
| 国土数値情報 N03 | 最新は N03-2026（基準日 2026-01-01）。全国の ZIP は約 766 MB（GML、Shapefile、GeoJSON）。JGD2011 の緯度経度。属性は N03_001 都道府県、N03_004 市区町村、N03_005 政令市の区、N03_007 団体コード。CC BY 4.0 で、出典と加工した旨の表示が要る。区域は海岸線までで、海は含まない | nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html、/ksj/other/agreement.html |
| Natural Earth admin-0 | v5.1.1（取り込みでは 5.1.2 を使う。GEO_DATASET_VERSIONS）。1:10m は 4.7 MB。`NAME_JA`、`NAME_EN` がある。境界は実効支配が既定（北方領土はロシア側）。国ごとの視点の版がある。パブリックドメイン（規約の原文は未確認） | naturalearthdata.com |
| Open-Meteo | 天気の項目は `temperature_2m`、`relative_humidity_2m`、`wind_speed_10m`（`wind_speed_unit=ms`）、`weather_code`（WMO）。Forecast API の `past_days`（0〜92）と `start_hour`/`end_hour` で、直近の時刻を取れる。無料枠は非商用で、600/分、5,000/時、10,000/日、300,000/月。CC BY 4.0 で出典の表示が要る。有料版は `customer-api.open-meteo.com` と `apikey` だけが違う。日本は JMA MSM（約 5 km の格子） | open-meteo.com/en/docs、/en/terms、/en/pricing |
| 地理院タイル | リアルタイムで読むなら申請は要らず、出典（「地理院タイル」とリンク）の表示だけでよい。標準地図は日本の周辺で z5〜18、全世界は z2〜8 だけ。z5〜8 を使うときは追加の出典（GEBCO など）が要る | maps.gsi.go.jp/development/ichiran.html |
| Leaflet | 安定版は 1.9.4。2.0 はベータだけ（ESM のみ）。読み込みで `window` を参照するので、ブラウザだけで読む。CSS と目印の画像のパスに注意。キーボードの移動と拡大は既定で有効（未確認） | registry.npmjs.org/leaflet |
| react-leaflet | 5.0.0 は React 19 と Leaflet 1.9 に対応。**ライセンスは Hippocratic-2.1（OSI の承認外で、条件が付く）** | registry.npmjs.org/react-leaflet |
| 座標から時刻帯 | geo-tz 8.1.11（MIT、約 75 MB、正確）。@photostructure/tz-lookup 11.8.0（CC0、88 KB、人の住む地点で約 1 割が違う）。timezone-boundary-builder 2026f（データは ODbL、海を含む版がある。PostGIS に取り込める） | npm、github.com/evansiroky/timezone-boundary-builder |
| PostGIS | 点を含む区域は `ST_Covers` と GiST 索引。最も近い区域は KNN（`<->`）と `ST_DWithin`。代表点は `ST_PointOnSurface`（必ず区域の中）。表示用は `ST_SimplifyPreserveTopology` と `ST_AsGeoJSON` の桁数を絞る | PostGIS の文書（一般的な知識。未確認） |
| 約 1 km のずらし | 円の中の一様な点（r = R·√u、θ = 2πv）を 1 度だけ作って保存する。作り直すと平均で元の位置を推定される | Andrés ら（CCS 2013）など |

## 3. 要件と資産の対応（Requirement-to-Asset Map）

印：**Missing**（ない）、**Extend**（あるものを広げる）、**Constraint**（制約がある）、**Unknown**（調べる必要がある）

| 要件 | 使えるもの | 差 |
|---|---|---|
| 1 地点の指定 | `PostForm`、star-chart の現在地の形 | Missing：地図の部品（Leaflet）、地点の入力、キーボードでの中心の指定。Extend：`PostInput`、`postInputSchema`、`FieldErrors` に位置を足す |
| 2 公開精度 | `PrecisionPicker`、`LOCATION_PRECISIONS`、`defaultLocationPrecision` | Extend：`PrecisionPicker` に折りたたみと誤りの表示を足して書き出すか、080 で包む。Constraint：feature の境界（`index.ts` からの書き出し） |
| 3 公開位置と地名 | PostGIS（有効） | Missing：行政区域と国境の表、点を含む区域、最も近い区域（22 km）、代表点、ずらし。Constraint：N03 は 766 MB で commit できない。北方領土は Natural Earth ではロシア側（国内は N03 を先に見る必要） |
| 4 地点を本人だけに | `isAuthor`（`post-store.ts:314`） | Extend：応答の型を、本人用とほかの人用で分ける。Missing：ログに座標を出さない検査 |
| 5 「場所と空のようす」 | `PostDetailView` の下の領域、モックの部品の形 | Missing：地図の表示（精度ごとの縮尺、円、区域の塗り）、区域の形（簡略化した GeoJSON）を返す API。**Constraint：地理院タイルは国外で z8 まで。国外の「正確な地点」を街路の縮尺で出せない（要件 5.4）** |
| 6 日月の出没 | astro-core、`/api/astronomy/rise-set`、`RiseSetTimes`、`loadRiseSet` | Missing：座標から時刻帯の判定（国外）。**Constraint：`formatDate` は時刻帯の名前ではなく `GMT+n` を添える（要件 6.3 の「時刻帯の名前」と食い違う）** |
| 7 天気 | 定期的な処理の形、環境変数の検証 | Missing：外部の HTTP の呼び出し（時間切れ、失敗の扱い）、天気の表、格子でのキャッシュ、24 時間のやり直しの処理（1 時間ごとでは粗い）、天候の 8 区分への WMO の対応表。Constraint：無料枠の上限、テストはネットワークに出ない |
| 8 星図への導線 | star-chart の URL の形（050 の要件 4） | Missing：URL を作る関数の書き出し（features/star-chart に `index.ts` がない）。日の入りの 1 時間後を日本時間に直す |
| 9 カードの地名 | `PostCard`、`MyPostList` | Extend：一覧の型（`PostSummary`、`MyPostSummary`）に地名を足す |
| 10 削除と退会 | `maintenance.ts` の消去、`postsWithdrawalStep` | Extend：消去の対象に位置と天気を足す。やり直しを削除済みで止める |
| 11 データと提供元 | 取得のスクリプトの前例、`apiEnvSchema` | Missing：DB への取り込みのスクリプトと手順書、データの版の記録。地図の画像の URL の設定（Web の環境変数か API から） |
| 12 出典とプライバシー | `attribution.ts`、`privacy.ts` の準備中の節 | Extend：項目を埋める。Constraint：`privacy.test.ts` の日数の検査。時刻帯のデータを使うなら、その出典（ODbL）も要る |
| 13 文言と表示 | 辞書の凍結の仕組み、はみ出しの検査 | Missing：080 のキー、都道府県 47 と国の英語の名前。Extend：`map.describe.*` を模式地図でない文面に直す |

## 4. 実装の進め方の案

### 案 A：既存を広げる
- `posts` の表に位置と天気の列を足し、`post-store.ts`、`PostForm`、`PostDetailView` を直接広げる
- ✅ ファイルが少なく、投稿の読み書きと一緒に動く
- ❌ 070 の部品と store が大きくなる。structure.md の「データの持ち主で分ける（post_locations と weather）」に反する

### 案 B：新しい部品を作る
- 表は `post_locations`、`post_weather`、`admin_areas`（市区町村と都道府県）、`countries`（と、必要なら時刻帯の区域）を 080 のスキーマとして作る
- API は `apps/api/src/locations/`（地点の判定、丸め、本人だけへの返し方）と `apps/api/src/weather/`（取得、キャッシュ、やり直し）を新しく作り、`routes/` に 080 のルートを足す
- Web は `features/post-location-weather/` に地点の入力、地図、場所と空のようすを作る
- ✅ 持ち主の境界が明快。外部の呼び出しとデータの取り込みを分けて試せる
- ❌ 070 の投稿の作成と編集の流れに、どう差し込むかを決める必要がある（同じトランザクションにするか、別の窓口にするか）

### 案 C：組み合わせ（推奨の候補）
- データと処理は案 B のように 080 が持ち、070 の継ぎ目だけを小さく広げる
  - 投稿の保存：070 の `create`／`update` のトランザクションの中で、080 の「位置を保存する手順」を呼ぶ差し込み口（退会の `WithdrawalStep` と同じ考え方）
  - 投稿の読み出し：070 の応答に、080 が作る公開用の位置の情報（本人には地点も）を足す差し込み口
  - Web：`PostForm` に位置の欄の差し込み口、`PostDetailView` の下と `PostCard` に 080 の部品
  - 消去：`maintenance.ts` の消去と同じトランザクションで、080 の表も消す
- ✅ 070 の可視性の判定と回数の制限をそのまま使える。080 の境界も保てる
- ❌ 差し込み口の型の設計が要る。070 のファイルに小さな変更が入る

## 5. 大きさとリスク

- **大きさ：XL（2 週以上）**。新しい外部の依存が 3 つ（行政区域と国境のデータ、天気の API、地図）と、空間の計算、時刻帯、ブラウザだけの地図、背景のやり直しの処理が重なる。070 より広い
- **リスク：High**。空間のデータの取り込み（大きさ、取り込みの手順、テストのデータ）、国外の地図と時刻帯、外部の呼び出しのテスト（E2E の遮断、スタブ）、Leaflet のアクセシビリティと SSR が、プロジェクトで初めて
- 分け方の候補：(1) データの取り込みと地点の判定、(2) 位置の保存と本人だけの返し方、(3) 天気、(4) 画面。spec を分けるほどではないが、tasks では波を分けるとよい

## 6. 要件に戻して決めたほうがよい点

調べた結果、いまの要件のままでは実現できないか、無理がある箇所がある。

1. **要件 5.4（国外の「正確な地点」の縮尺）**：地理院タイルは国外で z8 まで（およそ地方の縮尺）しかない。次のどれかに決める
   - (a) 国外は地理院タイルで出せる縮尺までにする（要件を直す）
   - (b) 国外だけ別の地図の提供元を使う（費用と規約の調査が要る。tile.openstreetmap.org は steering で不採用）
   - (c) 国外では地図を出さず、地名と出没と天気だけにする
2. **要件 6.3（時刻帯の名前）**：既存の書式は `GMT+5:30` の形のずれを添える。「時刻帯の名前」を「時刻帯（UTC からのずれ）」に読み替えると、既存の書式をそのまま使える
3. **要件 13.2（都道府県と国の英語の名前）**：国名は Natural Earth の `NAME_EN` で足りる。都道府県の 47 の英語の名前は辞書か表に足す必要がある（量は小さい）
4. **北方領土などの扱い**：Natural Earth の既定の版では北方領土はロシアに入る。国内の判定（N03）を先に行えば、N03 に含まれる地点は国内として扱える。N03 に北方領土が入っているかは要確認

## 7. 設計で調べること（Research Needed）

- N03 の取り込み：766 MB の ZIP から GeoJSON を流しながら読み、必要な列だけを DB に入れる方法（Node と `ST_GeomFromGeoJSON`、または GDAL のコンテナ）。所属未定地、北方領土、政令市の区の扱い。取り込みにかかる時間と DB の大きさ
- 開発とテストのデータ：結合テストと E2E で全国のデータを入れずに済む、小さな fixture（数県と数か国）の作り方
- 時刻帯の判定：timezone-boundary-builder を PostGIS に入れるか（正確、ODbL の出典）、@photostructure/tz-lookup を使うか（軽い、近似）
- Leaflet の使い方：react-leaflet（Hippocratic-2.1 のライセンス）を使うか、Leaflet を直接包む薄い部品にするか。キーボードでの中心の指定と、読み上げの説明
- 天気：Forecast API の `start_hour`/`end_hour` で投稿の時刻の値を取る方法、日本で MSM が選ばれるか、格子のキャッシュの丸め（0.05° 程度）、やり直しの間隔（数分ごと）と上限、WMO の符号から 8 区分への対応
- 背景の処理：天気のやり直しを `maintenance.ts` に足すか、別のタイマーにするか。終わるときの止め方（`shutdown.ts` の拡張）
- 区域の形の配信：市区町村と都道府県の塗りに使う形を、どれだけ簡略化して、どこで返すか（API の応答に含めるか、別の窓口か）。大きさの上限
- 070 との継ぎ目：投稿の保存と同じトランザクションで位置を保存する差し込み口、応答の型の広げ方（本人とほかの人）、`PostForm` と `PostDetailView` への差し込み
- E2E：地理院タイルと天気の提供元を、テストでどう止めるか（API の接続先を環境変数でスタブに向ける、`page.route` で画像を返す）
- 出典：地理院タイルの z5〜8 の追加の出典、Open-Meteo の表示の文面、時刻帯のデータの出典

---

# 設計の調査と決定（/kiro-spec-design、2026-12-19）

## Summary
- **Feature**: `080-post-location-weather`
- **Discovery Scope**: Complex Integration（外部のデータ 3 種、外部の API、空間の計算、ブラウザだけの地図、背景の処理）
- **Key Findings**:
  - 地点の判定は N03（国内）→ Natural Earth の日本の視点の版（国外）の順に行えば、北方領土、竹島、尖閣を国内として扱える
  - 天気は Open-Meteo の Forecast API で、`timezone=GMT` と `start_hour=end_hour` により 1 時刻だけを取れる。92 日より古い時刻は Historical Forecast API
  - 070 の投稿の保存、応答、定期的な処理に小さな差し込み口を足せば、位置と天気のデータと処理は 080 が持てる

## Research Log

### 国土数値情報 N03-2026（実データで確かめた）
- 全国の ZIP `N03-20260101_GML.zip`（約 803 MB）に、全国で 1 つの `N03-20260101.geojson`（展開後 約 580 MB、125,130 の地物）がある
- 北方領土の 6 村（01695〜01700）を北海道として含む。後志の泊村（01403）と北方領土の泊村（01696）は同じ名前で別のコード → 市区町村は名前でなくコードでまとめる
- 所属未定地は `N03_004='所属未定地'`、`N03_007` は「都道府県コード + 000」（例 13000）。市区町村の表には入れず、都道府県の区域にだけ含める
- 政令市は区ごとの地物で、`N03_005` が区の名前、`N03_007` が区のコード。市のコードは区のコードから機械的に出せない（例：相模原市 14150 と区 14151〜）ので、政令市 20 市のコードと名前の表を取り込みのスクリプトに持つ
- CC BY 4.0。出典の例：「『国土数値情報（行政区域データ）』（国土交通省）（URL）をもとに作成」と、加工した旨
- 出典：https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html、https://nlftp.mlit.go.jp/ksj/other/agreement.html

### Natural Earth admin-0
- パブリックドメイン（"Crediting the authors is unnecessary"。任意の例 "Made with Natural Earth."）
- 日本の視点の版 `ne_10m_admin_0_countries_jpn`（1:10m だけ、GeoJSON 約 13 MB）がある。択捉、国後、色丹、歯舞、竹島、尖閣は日本（ISO_A2=JP）。ウルップ島と南樺太はロシア
- 国のコードは `ISO_A2_EH` を使う（`ISO_A2` は France、Norway、Kosovo で -99）。`EH` も -99 のもの（基地、係争地など）は `ADM0_A3` を使う。名前は `NAME_JA`、`NAME_EN`
- 出典：https://www.naturalearthdata.com/about/terms-of-use/、https://github.com/nvkelso/natural-earth-vector
- 実装で確かめた（タスク 2.2）：日本の視点の版では FR（本国とクリッパートン島）、AU（5 件）、BR（2 件）が同じ `ISO_A2_EH` を持つ。コードを主キーにするので、コードごとにまとめ、名前は `ADM0_A3 = ISO_A3_EH` の地物から取る
- N03 は JGD2011（EPSG:6668）だが、WGS 84 との差は 1 m 未満なので、変換せずに SRID 4326 とみなす（ogr2ogr の `-a_srs`）

### Open-Meteo（実際の要求で確かめた）
- `GET https://api.open-meteo.com/v1/forecast?latitude&longitude&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&wind_speed_unit=ms&timezone=GMT&start_hour=YYYY-MM-DDTHH:mm&end_hour=同じ` で、1 時刻だけが返る。`start_hour` は `timezone` の時刻として解釈されるので、`timezone=GMT` を必ず付ける
- `past_days` は 92 日まで。それより古い時刻は Historical Forecast API（`https://historical-forecast-api.open-meteo.com/v1/forecast`、2022 年から）を同じ形で呼ぶ
- 誤りは 400 と `{"error":true,"reason":"..."}`。上限を超えると 429。応答に `X-RateLimit-*` の見出しがある
- 日本では、既定（best_match）と `models=jma_seamless` が同じ値だった。国内は `jma_seamless` を明示する。JMA の `weather_code` には雷と霧が出ない（区分は表示に出ないだけで、問題はない）
- 非商用は API キーなし。出典は「データを表示する所の近く」に `<a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a>`
- 無料枠：600/分、5,000/時、10,000/日、300,000/月（IP 単位）。投稿は 1 人 1 時間 10 件（070）なので、通常の利用では届かない
- 出典：https://open-meteo.com/en/docs、/en/terms、/en/licence、/en/docs/jma-api

### 地理院タイル
- 申請なしで使える。出典は「地理院タイル」などに一覧のページ（https://maps.gsi.go.jp/development/ichiran.html）へのリンクを付ける
- 標準地図（std）は z2〜8 で全世界、z5〜18 で日本とその周辺。国外は z8 まで → 国外の最大の縮尺は 8（要件 5.4 の但し書き）
- std の z5〜8 の日本の周辺（500 万分 1）は、VMAP0 と GEBCO と海上保安庁の許可の番号の追加の出典が要る。「国」の精度の日本の地図（z5 前後）がこれに当たるので、出典表示のページに載せる
- 出典：https://maps.gsi.go.jp/development/ichiran.html

### Leaflet
- 1.9.4（安定版）。2.0 はベータ。`keyboard: true`（既定）で、地図に Tab で入り、矢印で動かし、+/- で拡大できる
- キーボードで地点を置く公式の型はない → 地図の中心に十字の印を出し、地図の外に「地図の中心を地点にする」ボタンを置く
- 目印の画像のパスが束ねると壊れる問題（issue #4968）は、`L.Icon.Default.mergeOptions` に画像の URL を渡して直す
- `L.circle` の半径はメートル。区域は `L.geoJSON`
- react-leaflet 5.0.0 は Hippocratic-2.1（OSI の承認外）→ 使わず、Leaflet を薄く包む部品を自前で作る

### 座標から時刻帯
- geo-tz 8.1.11（MIT のコード、データは timezone-boundary-builder の ODbL）：Node 専用で正確、1 回 約 5 ms
- @photostructure/tz-lookup：軽いが、人の住む地点で約 1 割が違う → 時刻を誤って出すので採らない
- PostGIS に timezone-boundary-builder を取り込む案は、取り込みを 1 つ増やす割に得るものが少ないので採らない
- 国内は判定せず Asia/Tokyo にする（国内の点に geo-tz を使う必要がない）

## Architecture Pattern Evaluation

| 案 | 内容 | 長所 | 短所 | 判断 |
|---|---|---|---|---|
| A 070 を広げる | posts の表に列を足し、post-store と画面を直接広げる | ファイルが少ない | 070 が大きくなり、データの持ち主の境界（structure.md）に反する | 採らない |
| B 別の窓口 | 投稿を保存したあと、別の要求で位置を保存する | 境界が明快 | 投稿と位置が別々に失敗しうる。フォームが 2 回送る | 採らない |
| C 差し込み口 | 080 の表と処理を作り、070 の保存（同じトランザクション）、応答、消去に差し込む | 一体で保存でき、境界も保てる | 070 に小さな変更が入る | **採る** |

## Design Decisions

### Decision: 070 への差し込み口は 3 つにする
- **Context**: 位置は投稿と一緒に保存し、投稿の表示の判定に従い、本文と同じときに消す必要がある（1.10、5.8、10.2）
- **Selected Approach**:
  1. `PostStore.create`／`update` に、同じトランザクションで呼ぶ `PostWriteHook` を渡せるようにする
  2. 窓口（`routes/posts-comments.ts`）が、詳細と一覧の応答に 080 の位置の情報を足す（表示の判定は 070 のまま）
  3. `startMaintenance` に `MaintenanceStep` を渡せるようにし、本文の消去と同じトランザクションで 080 の表も消す
- **Rationale**: 退会の `WithdrawalStep` と同じ形で、070 は 080 を知らない（`posts/` は `locations/` を読まない）
- **Trade-offs**: 窓口が 2 つの store を組み合わせる。位置の誤りは、投稿の本文の誤りより先に返す（位置の誤りがあれば 070 の検査まで進まない）

### Decision: 地点の判定と区域は DB に、時刻帯は geo-tz
- **Selected Approach**: N03 と Natural Earth を PostGIS の表に取り込み、点を含む区域、22 km 以内の最も近い区域、代表点（`ST_PointOnSurface`）、表示用の簡略化した形を DB で求める。国外の時刻帯は API で geo-tz を使う
- **Rationale**: 逆ジオコーディングはオフライン（steering）。区域の形を地図にも使うので DB に置く。時刻帯だけは表を増やすより geo-tz が軽い

### Decision: 取り込みは GDAL のコンテナと Node のスクリプトの 2 段
- **Context**: N03 は約 580 MB の GeoJSON で、commit できず、DB のイメージに ogr2ogr がない
- **Selected Approach**: (1) `pnpm db:geo:fetch` が版を固定した URL から取得し、SHA-256 を確かめて `.geo-cache/`（git の外）に置く。(2) Compose のプロファイル `geo` の `geo-import`（GDAL のイメージ）が ogr2ogr で `geo_staging` の schema に入れる。(3) `pnpm db:geo:build` が 1 つのトランザクションで最終の表を作り直し、版を記録する
- **Alternatives**: Node で GeoJSON を流しながら読む（依存が増え、遅い）、SQL のダンプを配る（版の追跡が難しい）

### Decision: テストと開発は小さな fixture の区域を使う
- **Selected Approach**: 実データから数区域を簡略化して作った GeoJSON を `packages/db/geo/fixtures/` に commit し、結合テストと、開発の DB（区域の表が空のとき）に入れる。座標は実データでも同じ名前になる点を選ぶ

### Decision: 天気は表の状態と、5 分ごとのやり直し
- **Selected Approach**: 保存のときに `post_weather` に「取得中」の行を作り、保存のあとすぐ 1 回取得を試みる。失敗したら 5 分ごとのタイマーが間隔を広げながらやり直し、24 時間で「取得できない」にする。同じ格子（0.05°）と時刻は `weather_observations` で使い回す
- **Rationale**: キューがないプロジェクトで、1 台の API の前提に合う。保存の応答を外部の呼び出しで待たせない

### Decision: 天気の提供元は差し替えられる 2 つの実装
- **Selected Approach**: `WeatherProvider` を Open-Meteo と固定の値（開発と E2E）の 2 つで作り、環境変数 `WEATHER_PROVIDER` で選ぶ。固定の値は `NODE_ENV=production` では起動を拒む（テスト専用のログインと同じ）。接続先と API キーも環境変数にする
- **Rationale**: テストはネットワークに出ない（steering）。商用に切り替えるときは URL とキーだけを変える

### Decision: 公開位置の作り方
- 「約 1 km」：会員ごとの鍵（`HMAC(LOCATION_FUZZ_SECRET, memberId)`）で原点をずらした約 1 km の格子に地点をはめ、セルの中心から鍵とセルで決まる 250 m 以内だけ揺らした点を円の中心にし、半径 1000 m の円を出す。中心と地点の距離は 1000 m 未満
  - 当初の設計にあった「中心が地点から 100 m 未満なら押し出す」手順は外した（3.1 の実装のレビュー、2026-12-24）。押し出した中心、元の中心、地点が一直線に並ぶので、同じセルのほかの投稿で元の中心が見えていれば、地点を 1 m 未満の誤差で復元できる（セルの約 3% の地点）。中心を地点によらずに決めれば、セルより細かいことは何も漏れない。要件 3.3 の「中心は地点と一致させない」も、「中心は地点から計算せず、マスと会員ごとの秘密の値だけで決める」に改めた
  - 当初の案（地点ごとに乱数で方位と距離を引いて保存）は、設計の確認（/kiro-validate-design、2026-12-23）で見直した。地点が少しでも変われば引き直すので、同じ場所からの繰り返しの投稿や、GPS のぶれた値での保存し直しのたびに別の円が出て、中心の平均から地点を推定される（約 10 件で誤差 200 m ほど）
  - 格子と鍵にすると、同じ会員の近い地点は同じ円になり、平均が効かない。代わりに、セルの境をまたぐ投稿では隣り合う 2 つの円が見えるが、範囲は約 1 km より細かくならないので受け入れる
  - ずらしを表に保存しなくてよくなる。鍵は替えない前提（替えると精度だけの変更で円が動く）
- 「市区町村」「都道府県」：区域の代表点（`ST_PointOnSurface`。必ず区域の中）
- 国外で「市区町村」「都道府県」を選んだら、実際の精度は「国」
- 天気の提供元に送る点は、公開位置をさらに 0.05° の格子に丸めたもの

### Decision: 地名は保存のときの写しを持つ
- 都道府県のコードと名前、市区町村の名前、国のコードと日英の名前を `post_locations` に写す（3.11）。区域の形はコードで引き、データの更新で消えていれば地図の代わりに文字を出す（5.6）
- 都道府県の英語の名前は 47 の表を `@menehune/shared` に置く（国土地理院の英語表記の規程に沿った「Hokkaido」型）

## Synthesis
- **Generalization**: 地図の表示（詳細）と地点の入力（フォーム）は、同じ「Leaflet を包む部品」の 2 つの使い方にする。070 への差し込み口は、ほかの spec（090、100）も使える汎用の形（`PostWriteHook`、`MaintenanceStep`、詳細の下の差し込みの領域）にする
- **Build vs Adopt**: 地図は Leaflet を採り、React の包みは自前（ライセンス）。時刻帯は geo-tz を採る。区域の計算は PostGIS を採る。取り込みは GDAL を採る。天気の再試行のキューは作らず、表とタイマーで足りる
- **Simplification**: 緯度経度の直接の入力欄、地名の検索、地図の上の投稿の一覧は作らない。区域の分割（`ST_Subdivide`）は、速さが足りないときだけ足す

## Risks & Mitigations
- 「約 1 km」の円の平均から地点を推定される → 会員ごとの鍵と格子で、同じ場所は同じ円にする（Decision: 公開位置の作り方）。`LOCATION_FUZZ_SECRET` が漏れれば格子の原点がわかるので、鍵はサーバだけに置き、ログに出さない
- 区域の表の検索が遅い → GiST 索引。最も近い区域は KNN（`<->`）で候補を絞ってから geography で距離を確かめる。足りなければ分割した表を足す
- データの更新で区域のコードが変わる（合併）→ 地名は写しなので変わらない。地図は形が見つからなければ文字に落とす
- Open-Meteo の規約や上限の変更 → 提供元を環境変数で替えられる。失敗しても投稿は保存される
- 地理院タイルの追加の出典 → 出典表示のページに VMAP0、GEBCO、海上保安庁の許可の番号を載せる。実装のときに一覧のページの最新の文面を確かめる
- Leaflet の読み上げ → 地図は `role="img"` 相当の説明文を添え、操作はボタンで代わりにできるようにする
