# Research: 050-star-chart

## ギャップ分析（2026-12-13、/kiro-validate-gap）

対象：`requirements.md`（要件 1〜14、生成済み・未承認）。既存のコード（`packages/astro-core`、`apps/web`、`apps/api`、ESLint の依存の向き、出典表示のデータ）とモック集（`mockups/assets/js/components/sky.js`、`screens/star-chart.html`）を調べた。

### 1. 現状（使えるもの）

| 資産 | 場所 | 星図での使い道 |
|---|---|---|
| 準備中の星図のページ | `apps/web/src/app/star-chart/page.tsx` | 置き換える。ナビ（`nav-items.ts`）とページの題名（`screen.star-chart.title`）はそのまま使える |
| 天体の ID と惑星の一覧 | `astro-core/contract`：`BodyId`、`PLANETS`、`Observer`、`TOKYO_OBSERVER`、`VERIFIED_YEAR_RANGE` | 要件 7.1 の 9 天体、要件 1.1 の東京、要件 11.3 の注記。Web から読める |
| 天体の名前の辞書 | `astro.body.*`（日英） | 要件 7.1 の名前 |
| 星図の文言の辞書 | `sky.*`（方位、8 方位、キャプション、代替テキストの文型、昼間の注記）、`screen.star-chart.*` | 要件 5.2、5.5、8.3、10.x。モック集から移済み。`place-hint`（市区町村名）と `fixed-sample` は要件に合わせて直すか消す |
| 出典表示の章 | `apps/web/src/content/attribution.ts` の `star-chart`（entries が空）、`screen.attribution.star-chart.body` | 要件 12.5。章の枠はあり、entries を埋める |
| 精度の注記の部品 | `features/astronomy-events/AccuracyNote.tsx`（`astro.accuracy.unverified`） | 要件 11.3。文言が「時刻の精度」なので、星図用の文言が要るか確認 |
| 日の出・日の入りの定義 | `astro-core/src/rise-set.ts`（`SearchAltitude` と、天体ごとの目標の高度 `targetAltitudeDeg`） | 要件 8 の「昼間」の判定を同じ高度にそろえる |
| API の読み込みとエラーの文言 | `features/astronomy-events/load.ts`、`platform/api-error`（429→`error.rate-limited` など） | 要件 14 のエラーの表示の型 |
| モック集の星図の部品 | `mockups/assets/js/components/sky.js` | 射影（`r = R·tan((90°−alt)/2)` の立体射影）、等級→半径、天体の形、ラベルの衝突回避（優先順位と候補位置）、代替テキストの組み立て。移植の元にできる（モック集は参照だけで、製品の正本ではない） |
| 言語の切り替え | `LocaleSwitch.tsx`（Server Action と `router.refresh()`） | URL は変わらないので、日時と地点を URL に持てば要件 1.6 を満たす |
| 検査 | `e2e/helpers/layout-checks.ts`、`e2e/overflow.spec.ts` | 要件 13.2 のはみ出しの検査 |

### 2. 要件ごとのギャップ

| 要件 | ギャップ | 種類 |
|---|---|---|
| 5、6、9、10（描画） | 星図の部品が製品にない。d3-geo、d3-geo-projection などの依存もない | Missing |
| 6、12（データ） | 星表（BSC）と星座線のデータ、前処理のスクリプトがない。置き場所（`packages/` に新しいパッケージを作るか、`apps/web/public` に出力するか）が未定 | Missing |
| 7、8、11（位置の計算） | astro-core に「ある時刻・地点での天体の高度と方位」を返す関数がない（あるのは現象、出没、太陽黄経、朔）。恒星の歳差（J2000→指定の日付）と地平座標への変換もない | Missing |
| 7、8、11（計算の置き場所） | ESLint と tech.md の方針で、Web は astro-core の本体を読めない（`apps/web` → `@menehune/astro-core` は違反）。一方 tech.md は「星図などブラウザで計算が要る仕様は本体をそのまま使える」とも書いている。どちらに寄せるかを design で決める | Constraint |
| 2、3、4（入力と URL） | 日時（日本時間）と緯度経度の検証、47 地点のプリセットのデータ、ブラウザの現在地、URL の読み書きがない。日本時間の日時の扱いは `features/astronomy-events/dates.ts` と `astro-core` の `zonedDate` が参考になる | Missing |
| 3.2（プリセット） | 都道府県庁所在地の 47 地点の緯度経度の出典（国土地理院の「都道府県庁の経緯度」など）が未定 | Unknown |
| 6.4（恒星の名前） | 恒星の固有名の日英の辞書がない。英名は IAU WGSN の名前、日本語名の出典が未定 | Unknown |
| 6.6（星座名） | 星座名の日英の辞書がない。d3-celestial の `constellations.json`（BSD-3）は 88 星座の `ja`（例：オリオン座）と `en` を持つ（確認済み）。ラベルの位置（`coordinates`）もある | Unknown→資料あり |
| 8（昼間） | 昼間の判定が要る。rise-set の太陽の目標の高度を使えば、日の出・日の入りと矛盾しない | Missing |
| 11.2（照合） | 高度と方位を比べる独立した資料（国立天文台の暦象年表の値、別の星図ソフトの値など）と、その fixture がない | Unknown |
| 12.5、12.6（出典） | BSC と星座線の出典の文言とライセンスの記載がない。d3-celestial の LICENSE の著作権の行は未確認 | Missing |
| 13.1（1 秒） | モバイルでの描画の性能の実測がない。SVG（モック集の方式）で 6.5 等の約 9,100 個を描くと重い可能性がある | Unknown |
| 14 | 星図のエラーの表示はない。`LoadError` の型と文言のキーは使い回せる | Missing（小） |
| 観測地点の地図 | 範囲の外（post-location-weather が足す）。画面の配置は、地図の欄を後から足せる形にしておく | Constraint |

### 3. 実装の方針の案

鍵は「位置の計算をどこでするか」と「星のデータをどこに置くか」の 2 点。

#### 案 A：既存を広げる（API が位置を計算する）
- astro-core に「時刻と地点 → 天体の高度・方位、昼間かどうか、J2000 の赤道座標から地平座標への回転の行列」を返す関数を足す（astronomy-engine の `Horizon`、`Rotation_EQJ_HOR` が使える）
- `apps/api/src/routes/astronomy-events.ts` の隣に星図の窓口（例：`/api/astronomy/sky`）を足す。応答は天体 9 つの位置と 3×3 の行列で小さい
- ブラウザは静的な星のデータ（J2000 の単位ベクトルと等級）に行列を掛けて地平座標にし、射影して描く。Web は astro-core の本体を読まない方針を保てる
- ✅ 依存の向き、tech.md の「計算は API」を変えない。astronomy-engine を Web の束に入れない。歳差と章動は行列に入る
- ❌ 描き直しのたびに API を呼ぶ（利用回数の制限、オフラインで動かない、往復の遅れが 1 秒の予算に入る）

#### 案 B：新しく作る（ブラウザで計算する）
- 星図の機能だけ、Web から astro-core の本体を読めるように ESLint の例外を足す（例：`features/star-chart/` の動的読み込みの部品だけ）。tech.md の「本体をそのまま使える」に沿う
- API の窓口を足さない。描き直しは通信なし
- ✅ 1 秒の予算に余裕がある。オフラインでも動く。利用回数の制限と無関係
- ❌ astronomy-engine が Web の束に入る（星図のページの動的読み込みの束だけ。大きさは要調査）。tech.md と structure.md の依存の向き、ESLint のテスト、「Client の束に astronomy-engine がない」の確認を直す必要がある

#### 案 C：組み合わせる
- 案 A の API で天体の位置と行列を取り、日時と地点を変えるたびに 1 回だけ呼ぶ。限界等級の切り替えと言語の切り替えは通信なしで描き直す
- 星のデータは前処理で静的なファイルにし、ブラウザが 1 度だけ読み込む（キャッシュが効く）
- ✅ 方針を変えずに、通信の回数を最小にできる
- ❌ 案 A と同じく、日時と地点の変更には通信が要る

### 4. 星のデータの置き場所の案
- **新しいパッケージ `packages/star-catalog`**：前処理のスクリプト（`scripts/`）、元のデータの取得、出力の JSON、データの型（`contract`）。astro-core と almanac-core と同じ「パッケージに scripts と fixtures」の型。Web と API の両方から読める
- **`apps/web/public/` に出力するだけ**：配信は簡単だが、データの型とテストの置き場所が散る
- 出力の大きさの目安：6.5 等までの約 9,100 個 × （ベクトル 3 つ、等級、ID）で、圧縮前に数百 KB。限界等級ごとに分けるか、等級の順に並べて先頭から読むかを design で決める

### 5. 規模とリスク
- **規模：L（1〜2 週間）**。描画の部品（射影、ラベルの衝突回避、代替テキスト）、星のデータと前処理、位置の計算と窓口、入力と URL、出典、照合のテストと E2E と、作るものが多い。モック集の `sky.js` を移植の元にできる分は減る
- **リスク：Medium**。座標の計算は astronomy-engine にあり、描画もモック集で確かめた方式がある。不確かなのは、計算の置き場所の方針（依存の向きの変更の有無）、モバイルで 9,100 個を 1 秒以内に描けるか（SVG か Canvas か）、恒星の日本語名と照合の資料の出典

### 6. design で決めること（推奨）
- 計算の置き場所：案 C（API で天体の位置と回転の行列、ブラウザで恒星の変換と描画）を推奨候補にする。依存の向きを変えずに済む。案 B を選ぶ場合は steering（tech.md、structure.md）と ESLint の変更を design に含める
- 星のデータ：`packages/star-catalog` を新しく作る案を推奨候補にする
- 描画：Canvas か SVG か。モック集は SVG で、代替テキストとテストは SVG のほうが楽。6.5 等で性能が足りなければ、恒星の点だけ Canvas にする組み合わせもある
- 「昼間」の判定は、rise-set の太陽の目標の高度と同じ値を使う
- 画面の配置は、観測地点の地図（post-location-weather）を後から足せる欄を残す

### Research Needed（design に持ち越す）
1. d3-celestial の `constellations.lines.json` の形式（MultiLineString、赤経 −180〜180 度）と、LICENSE の著作権の行（要件 12.5）
2. 恒星の固有名の日本語の出典（d3-celestial の `starnames.json` に `ja` があるか未確認）と、英名（IAU WGSN）の利用条件
3. Yale Bright Star Catalogue の入手先（CDS の V/50 など）と、固有運動を反映するか（要件 11.1 は歳差だけ）
4. astronomy-engine をブラウザの束に入れた場合の大きさ（案 B を比べるため）
5. 位置の照合に使う独立した資料（国立天文台の暦象年表の惑星の位置、別のソフトの値）と fixture の取り方（要件 11.2）
6. 都道府県庁所在地の 47 地点の緯度経度の出典（国土地理院）
7. d3-geo と d3-geo-projection の版（ESM だけ。Next.js 16 と Vitest の jsdom で動くか）と、Canvas と SVG の描画の性能

---

## 設計の調査（2026-12-13、/kiro-spec-design、full discovery）

### 調べたこと（出典）
| 項目 | 結果 | 設計への影響 |
|---|---|---|
| BSC5 の入手先 | CDS（`cdsarc.cds.unistra.fr/ftp/V/50/`）は 404。Harvard CfA TDC のミラー `http://tdc-www.harvard.edu/catalogs/ybsc5.gz`（197 バイトの固定長 × 9,110 行）と `bsc5.readme` が使える | 取得のスクリプトは TDC から取り、元のファイルをリポジトリに置く（テストはネットワークに出ない） |
| BSC5 の列（1 始まり） | HR 1-4、RAh 76-77、RAm 78-79、RAs 80-83、DE- 84、DEd 85-86、DEm 87-88、DEs 89-90（J2000）、Vmag 103-107。61-75 は B1900 なので使わない。位置のない 14 行（新星、銀河など）は RAh が空白 | 前処理は J2000 の列だけを読み、空白の行を捨てる。9,096 個 |
| BSC5 の利用条件 | 明示のライセンスや「パブリックドメイン」の記載は見つからない。VizieR は原典の引用（Hoffleit & Warren 1991）と謝辞を求める | 要件 12.5 を「パブリックドメイン」から「配布元が求める出典の記載」に直した（2026-12-13）。辞書の `screen.attribution.star-chart.body` も直す |
| d3-celestial の星座線 | `constellations.lines.json`：FeatureCollection、89 件（`id` は IAU の 3 文字の略号）、MultiLineString、[赤経 −180〜180 度, 赤緯]、小数 4 桁。HR や HIP の参照はない | 星座線は頂点の座標から直接単位ベクトルにする。BSC と結び付けない |
| d3-celestial の星座 | `constellations.json`：89 件、Point（名前を置く位置）、`name`（ラテン語の IAU 名）、`ja`（出典は Wikipedia） | 名前を置く位置と英語名（IAU 名）だけを使う。`ja` は CC BY-SA の Wikipedia 由来なので使わない |
| d3-celestial の恒星の名前 | `starnames.json`：HIP をキーにした 4,869 件。`ja` は 279 件で、出典は Stellarium の skyculture（ライセンスは文化ごとに違い、CC BY-SA のものがある） | 使わない。名前を付ける 22 個の恒星の日英の名前は、辞書に手で書く |
| d3-celestial の LICENSE | BSD-3-Clause、「Copyright (c) 2015, Olaf Frohn」 | 出典に著作権の行をそのまま出す |
| 恒星の英語名 | IAU WGSN の一覧（`IAU-CSN.txt`。HR、HIP、HD の列がある）。出典の明記で自由に使える旨 | 英語名は IAU の名前にそろえ、出典に IAU WGSN を挙げる |
| 星座と恒星の和名 | 星座名は『学術用語集 天文学編』が基準。国立天文台 暦計算室の星座の一覧（略号・和名・学名）が使える（自由に利用でき、「(C) 国立天文台」の表示を求める）。恒星の和名に公式の一覧はない | 星座の和名は暦計算室の一覧から辞書に書く。恒星の和名は慣用のカタカナ表記を辞書に書く |
| d3-geo | 3.1.2（ESM、ISC）。`geoStereographic` は d3-geo にある。型は `@types/d3-geo` が別に要る | 使わない（下の「作るか、使うか」） |
| astronomy-engine 2.1.19 | `Rotation_EQJ_HOR(time, observer)`、`RotateVector`、`HorizonFromVector`、`Horizon(..., refraction?)`、`Equator`。ブラウザ用の束は 116 KB（gzip 47 KB） | 案 C を選ぶ（下）。ブラウザの束に入れずに済む |
| 都道府県庁の経緯度 | 国土地理院は一覧を公開していない（旧ページはトップへ移る）。地理院地図で読み取るよう案内している。国土地理院コンテンツ利用規約（公共データ利用規約 第1.0版）で、出典と加工した旨の記載が要る | 47 地点は地理院地図で読み取った値を表にし、出典に「地理院地図を加工して作成」と書く |
| 照合の資料 | JPL Horizons API（`ssd.jpl.nasa.gov/api/horizons.api`）は太陽系天体の Az/El を JSON で返す（`APPARENT='AIRLESS'` で大気差なし、`QUANTITIES='1,4'` で J2000 の位置も）。恒星は扱えない。国立天文台の「太陽系天体の高度と方位」は HTML だけ | 太陽、月、惑星の高度・方位を Horizons の値と比べる。恒星の変換（行列）は、Horizons の惑星の J2000 の位置に行列を掛けた結果を、Horizons の Az/El と比べて確かめる |

### 作るか、使うか（Build vs Adopt）
- **射影**：天頂を中心にした立体射影は `r = R·tan((90°−高度)/2)` の 1 行で、モック集で確かめ済み。d3-geo の `geoStereographic` は球面の切り取りや経路の生成まで持つが、地平線より下を描かない（要件 5.3）ので切り取りは端点の高度の判定で足りる。d3-geo と型の依存を足さず、自作する（tech.md の「d3-geo / d3-geo-projection または Canvas」の後者）
- **座標の変換**：astronomy-engine の `Rotation_EQJ_HOR` を使う（歳差と章動が入る、要件 11.1）。自作しない
- **ラベルの重なりの回避**：既製のライブラリ（d3-force など）は配置が毎回揺れ、要件 11.4（同じ入力に同じ図）に合わない。モック集の決定的な貪欲法（優先順に候補位置を試す）を移す
- **星表**：d3-celestial の `stars.6.json` は使わない（出典の加工の過程が不明。BSC から自分で作る、要件 12.1）

### 計算の置き場所（案 C を採る）
- API が「天体 9 つの高度と方位、J2000 の赤道座標から地平座標への回転の行列、昼間かどうか、照合した範囲か」を返す。応答は 1 KB に満たない
- ブラウザは静的な星表（J2000 の単位ベクトル）に行列を掛ける。9,096 個 × 9 回の掛け算で、1 ms に満たない
- 依存の向き（Web は astro-core の本体を読まない）を変えない。tech.md の「本体をそのまま使える」は選ばなかった案として記録する
- 限界等級と言語の切り替えは通信しない。日時と地点の変更だけが 1 回の要求になる（利用回数の制限は読み取りの 300 回／60 秒で、十分に余る）

### 一般化と簡素化
- 一般化：`computeSky` は「時刻と地点 → 天体の地平座標と回転の行列」で、post-location-weather（投稿の地点の空）や将来の「今見える惑星」の部品も同じ窓口を使える。実装は要件の分だけにする
- 簡素化：星のデータの配信のための新しい API は作らない。前処理した JSON をパッケージに置き、Web が動的に読み込む（束の分割でキャッシュが効く）。等級ごとのファイルの分割もしない（明るい順に並べ、限界等級で先頭から切る）
- 簡素化：Canvas と SVG を重ねる。点と線の多い恒星と星座線は Canvas、文字と天体の印と方位は SVG（読み上げ、テスト、文字の描画が楽）。全部を SVG にすると 6.5 等で 9,000 個の要素になり、全部を Canvas にすると E2E で名前を確かめられない

### 参照したスキル
- `dataviz`：使っていない（星図はグラフでなく、色はデザイントークンで決まっているため）

---

## 設計のレビュー（2026-12-13、/kiro-validate-design）
- 判定：GO（3 つの問題を直したうえで）
- 問題 1：現在地の緯度経度を API に送る設計が、要件 3.4「サーバに送らない」と矛盾していた。利用者の判断で要件を直した（丸めた値だけを位置の計算に使い、保存もログ記録もしない）。API の要求のログは `path` だけで検索の引数を残さないことを `apps/api/src/http/logger.ts` で確認した。ブラウザで計算する案（astronomy-engine を Web の束に入れる）は採らなかった
- 問題 2：URL に指定がないまま言語を切り替えると、サーバが「今」を作り直して日時がずれた（1.6）。開いたときに初期の条件を URL に書き込むようにした
- 問題 3：確定ですぐ URL と条件を書き換えていたため、計算できない日時（2.5）で URL に悪い値が残り、前の図も消えた。日時と地点は取り直しの成功後に書き換え、失敗では前の図と URL を残すようにした。限界等級だけはすぐ書き換える

---

## タスクの作成（2026-12-13、/kiro-spec-tasks -y）
- 依存関係のレビューは別のエージェントで行った（independent）。1 回目は NEEDS_FIXES（10 件）、直して 2 回目は PASS
- 主な直し：モック集からの取り込みのテストが文言の変更と削除で落ちるので 1.4 で直す。名前を付ける恒星を契約の一覧（23 個）にし、辞書のキーを 1.4 で足せるようにした（設計も直した）。星図の性能のテストは共通の `PERF_BUDGET_MS`（CI では 3 秒）を使わず、テストの中の定数の予算にした（設計も直した）。`SkyView` を内側（描画）と外側（星表の読み込み）に分けた。束の中身の確認の方法を具体的にした

## 束の中身の確認（2026-12-16、タスク 6.4）
- 手順：コンテナの中で `API_INTERNAL_URL=http://api.invalid next build`（apps/web。成功）。出力の `apps/web/.next/static/chunks/*.js`（24 ファイル）を検索した。星図のページの最初の束は `server/app/star-chart/page_client-reference-manifest.js` の `entryJSFiles`（`app/layout` と `app/star-chart/page`）で決めた
- astronomy-engine：`Rotation_EQJ_HOR` と `SearchAltitude` は、どの束にもない。`astronomy-engine` の文字は辞書の文（出典表示の注記）を含む 1 ファイル（`0nay3tkoyy_r7.js`）にだけあり、ライブラリの本体ではない
- 星表：シリウスの行（`[2491,`）は `119m-r_z0bx9b.js`（352,576 バイト、gzip 131,666 バイト）にだけある。星座（`"labelAnchors"`）は `046asfyo7g5h2.js`（52,937 バイト、gzip 14,409 バイト）。どちらも星図のページの最初の束（`0xh4-t7lfcpjg.js`、`3_7u67ktk9evl.js` 21,218 バイト、`0nay3tkoyy_r7.js`）に入っていない
- 全天図の部品（`next/dynamic` の `ssr: false`）は別の束 `1-0y5hbq-s5qb.js`（8,561 バイト。react-loadable-manifest に載る）で、星表はそこからさらに `loadStarCatalog` の動的な読み込みで取る。2.2 で持ち越した「Next の束が JSON の import attributes を扱えるか」は、この build の成功と E2E で確かめた
- 束のファイル名は build ごとに変わる（記録した名前は 2026-12-16 の build のもの）
