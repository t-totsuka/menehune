# Research & Design Decisions

## Summary
- **Feature**: `030-astronomy-events`
- **Discovery Scope**: New Feature（新しい共有パッケージ、API、画面。platform-foundation の規約の上に足す）
- **Key Findings**:
  - astronomy-engine 2.1.19（2023-12-14 公開。それより新しい版はない）は、1 年分の全現象を 1 秒未満で計算できる（調査の時点の見込みは 200ms 未満。実装後の実測は約 0.5 秒で、多くは接近の走査）。DB や事前計算のキャッシュは要らない
  - 国立天文台の定義は、astronomy-engine の標準の関数と 3 か所で違う（出没の大気差と月の基準点、合・衝の経度、留の座標）。この 3 つは自前の探索で国立天文台の定義に合わせる
  - 照合の正本は 2 つ。朔弦望・二十四節気は暦要項（HTML は 2019 年以降）、惑星現象・月の近地点と遠地点・最北と最南は暦象年表の「天象」。東京の出没は暦計算室の日の出入り・月の出入り。どちらも自由に使え、出典の表示を求められる

## Research Log

### astronomy-engine の版、形、性能
- **Context**: tech.md で計算の基盤に決めたライブラリの、固定する版と、サーバとブラウザの両方で使えるか
- **Sources Consulted**: npm の公開記録、https://github.com/cosinekitty/astronomy （README、`astronomy.d.ts`、issue #294）。Node 24 での試算（スクラッチの bench.mjs）
- **Findings**:
  - 最新は 2.1.19（2023-12-14）。リポジトリは 2025-01 まで更新があり、アーカイブされていない。実行時の依存はなく、`sideEffects: false`。型（`astronomy.d.ts`）、ESM、CJS を同梱する。ESM は 412 KB（gzip 108 KB）
  - issue #294：`exports` の `import` は ESM を指すが、package.json に `"type": "module"` がない。Node 24 では問題なく読めた。Next 16（Turbopack）の build は未確認
  - 例外を `Error` ではなく文字列で投げる
  - 精度は ±1 分角（README）。年の範囲の制限はなく、−3000 年や +12000 年でも例外にならない。ΔT は Espenak–Meeus の多項式で、UT1 = UTC とみなす
  - 1 年分の計算：月の朔弦望 17ms、近地点と遠地点 3ms、二十四節気 1ms 未満、惑星の合と衝 1ms 未満、最大離角 3ms、留（自前の走査）31ms。`SearchRiseSet` は 1 回 0.04〜0.08ms
- **Implications**: 版は 2.1.19 に固定する。例外は自前の型に包む。年の範囲は入力の形（4 桁の年）で決める。Web の build で読めることを実装の初めに確かめる。計算はその場で行い、保存しない

### 国立天文台の定義と astronomy-engine の違い
- **Context**: 要件 10 の照合の誤差（2 分、1 時間、1 日）に収めるには、計算の定義を国立天文台に合わせる必要がある
- **Sources Consulted**: 暦計算室の用語集 https://eco.mtk.nao.ac.jp/koyomi/faq/glossary.html 、暦要項の付録 https://eco.mtk.nao.ac.jp/koyomi/yoko/appendix.html 、暦象年表「天象」 https://eco.mtk.nao.ac.jp/cgi-bin/koyomi/cande/phenomena_f.cgi 。2027 年の値との比較（スクラッチの cmp3.mjs）
- **Findings**:
  - 出没：太陽は上縁、月と惑星は中心。水平の大気差は 35′8″。東京の地点は北緯 35.6581°、東経 139.7414°、標高 0m。`SearchRiseSet` は月も上縁、大気差 34′ なので定義が違う。`SearchAltitude`（中心の幾何学的な高度）に「−(35′8″ + 視半径)」（太陽）と「−35′8″」（月）を与えると合う（2027-01-01 の日の出：国立天文台 06:50、計算 06:50:30）
  - 合と衝：国立天文台は「見かけの地心黄経の差」。`SearchRelativeLongitude`（日心）と `PairLongitude` は 6〜12 分ずれる。`Ecliptic(GeoVector(body, t, true)).elon − SunPosition(t).elon` の 0° と 180° を探すと 0〜4 分で合う
  - 留：国立天文台は「見かけの地心赤経（その日の分点）」の変化が止まる時刻。黄経で探すと最大 27 時間ずれる。赤経の変化率の 0 を探すと 0〜12 分で合う
  - 朔弦望 0〜60 秒、二十四節気 1 分以内、近地点と遠地点 2 分以内、最北と最南 1 分以内（`GeoMoon` を分点の赤道座標に回した赤緯の極値）
  - 最大離角は、天象では時の単位（「15 h」）までしか載らない
- **Implications**: 出没、合と衝、留は自前の探索にする。最北と最南、接近も、ライブラリに探索の関数がないので自前にする。`Search` は上向きに 0 を横切る点だけを探すので、下向きは関数の符号を反転して使う

### 照合の資料と利用条件
- **Context**: 要件 10 の照合のテストの資料（fixture）をどこから、どの条件で取るか
- **Sources Consulted**: 暦要項 https://eco.mtk.nao.ac.jp/koyomi/yoko/ 、日の出入り https://eco.mtk.nao.ac.jp/koyomi/dni/ 、利用条件 https://eco.mtk.nao.ac.jp/koyomi/site/ 、理科年表の二次利用 https://prc.nao.ac.jp/cgi-bin/koyomi/rika_notify.cgi
- **Findings**:
  - 暦要項：二十四節気と雑節、朔弦望（分まで）、東京の日出入（10 日ごと）。Web には 2025〜2027 年があり、以前の年は archives にある（HTML は 2019 年以降。2018 年以前は PDF だけ）。ページは Shift_JIS
  - 暦象年表「天象」：合、衝、内合、外合、留、月の最北と最南、最近と最遠などを、2009〜2027 年について分まで（最大離角は時まで）。長期版（−2999〜2999 年）もある
  - 日の出入り（東京、毎日、分まで）：2025〜2027 年。ページは EUC-JP
  - 利用条件：「各ページの内容は、自由にご利用ください」。出典（「(C) 国立天文台」かリンク）の表示を求める。理科年表の値は届け出が要るので使わない
- **Implications**: fixture は国立天文台の暦計算室のページだけから取り、各 fixture に出典の URL を書く。照合で確かめた年の範囲（要件 9.2）は、天象と朔弦望の fixture がそろう年にする。出典表示のページに国立天文台を載せる

### platform-foundation の規約
- **Context**: 既存の API、Web、i18n、E2E の決まりに合わせる
- **Sources Consulted**: `apps/api/src/app.ts`、`http/errors.ts`、`http/rate-limit.ts`、`apps/web/src/platform/*`、`content/attribution.ts`、`packages/i18n/src/format-date.ts`、`eslint.config.mjs`、`e2e/*`、`docs/development.md`、モック集の `almanac.js` と `components.css`
- **Findings**:
  - API のルートは `routes/{spec}.ts` に書き、`app.ts` の `.route()` のチェーンに 1 行足す。入力は `zValidator(target, schema, validationHook)`。GET は自動で読み取りの利用回数の制限に数えられる
  - Web は `features/{spec}/` に部品を置く（まだディレクトリがない）。API はサーバでは `getServerApiClient()`、Client の部品では `getBrowserApiClient()` で呼び、エラーは `readApiErrorMessageKey` で文言のキーにする
  - `formatDate` は分までの 24 時間表記で、既定は日本時間。日本時間以外のタイムゾーンには「(GMT-5)」のように添える（020 の要件 6.4）
  - 準備中のページの一覧は `Pages.test.tsx`、`e2e/layout.spec.ts`、`e2e/preferences.spec.ts` に書かれている。はみ出しの検査は `e2e/overflow.spec.ts` の `PAGES` にページを足す
  - 新しいパッケージは ESLint の依存の向きの規則を足す（`APPS_BY_PATH` を必ず含める）
  - 文言のキーの検査は、未使用のキーを報告しない
- **Implications**: これらの規約をそのまま使い、共通部分を作り直さない

## Architecture Pattern Evaluation

| Option | Description | Strengths | Risks / Limitations | Notes |
|--------|-------------|-----------|---------------------|-------|
| A. API で計算し、画面は API を呼ぶ | astro-core はサーバ（API）で動かす。Web は型付きのクライアントで API を呼ぶ | Web の Client の束に計算ライブラリ（gzip 108 KB）が入らない。エラーと利用回数の制限が 020 の仕組みに乗る。要件 8 と 11 にそのまま合う | 絞り込みのたびに通信が要る | 採用 |
| B. ブラウザで計算する | Client の部品が astro-core を直接呼ぶ | 通信が要らない | 束が大きくなる。API の窓口（要件 8）を別に作ることになり、計算の経路が 2 つになる | 星図（050）はこの形になるが、本 spec では採らない |
| C. 年ごとに計算して DB に保存する | 年単位の結果を DB に置く | 計算が 1 回で済む | 計算は十分に速く、保存と無効化（版の更新時）の手間だけが増える | brief の案。採らない |

## Design Decisions

### Decision: 計算をその場で行い、保存しない
- **Context**: brief は「年単位の結果を DB か事前計算でキャッシュ」としていた
- **Alternatives Considered**:
  1. DB に年ごとに保存する
  2. API のメモリに保存する
  3. 保存しない
- **Selected Approach**: 3。要求のたびに astro-core で計算する
- **Rationale**: 1 年分でも約 0.5 秒（実装後の実測。要件 8.5 の 3 秒に十分な余裕）。保存すると、ライブラリや定義を変えたときの無効化が要る
- **Trade-offs**: 同じ期間を何度も計算する。負荷は 020 の利用回数の制限で抑える
- **Follow-up**: 1 年の期間の応答時間を結合テストで測る

### Decision: 国立天文台の定義に合わせた自前の探索
- **Context**: 要件 4.2 と 10 の誤差に収めるため
- **Alternatives Considered**:
  1. ライブラリの標準の関数をそのまま使い、誤差の基準をゆるめる
  2. 定義が違う所だけ、ライブラリの位置の関数と汎用の探索（`Search`）で自前に探す
- **Selected Approach**: 2。出没（`SearchAltitude` に国立天文台の高度を渡す）、合と衝（見かけの地心黄経の差）、留（地心赤経の変化率）、最北と最南（地心赤緯の極値）、接近（角距離の極小）
- **Rationale**: 2027 年の比較で、定義を合わせると要件 10 の誤差に収まることを確かめた
- **Trade-offs**: 自前の探索のコードと、その単体テストが増える
- **Follow-up**: 照合のテストで、定義の違いによるずれが出ないことを確かめる

### Decision: 契約だけのサブパス `@menehune/astro-core/contract`
- **Context**: Web は種類の一覧や型を使うが、計算ライブラリを Client の束に入れたくない
- **Alternatives Considered**:
  1. Web が `@menehune/astro-core` を import する（束が大きくなる恐れ）
  2. 型と定数だけを持つサブパスを作り、Web はそれだけを import する
- **Selected Approach**: 2。`contract.ts` は astronomy-engine を import しない。ESLint で Web から本体（`@menehune/astro-core`）の import を禁じる
- **Rationale**: 契約（種類、天体、型、東京の地点、照合で確かめた年の範囲）を 1 か所に置け、Web の束に計算が入らない
- **Trade-offs**: 星図（050）がブラウザで計算するときは、この禁止を star-chart の部品だけゆるめる必要がある（050 の design で決める）

### Decision: 時刻は API で分に丸める
- **Context**: 表示は分まで（要件 9.4）。日付の判定（「今日」「n日後」、その日の天文現象）と表示の分が食い違わないようにする
- **Selected Approach**: astro-core は秒以下まで返す。API が最も近い分に丸め（30 秒以上は切り上げ）、丸めた時刻から日本時間の日付を決めて返す。画面は丸めた値だけを使う
- **Rationale**: 国立天文台の表も分に丸めた値で、照合と表示が同じ基準になる。23:59:40 の現象は翌日の 00:00 として扱われ、日付と時刻の表示が一致する
- **Trade-offs**: 期間の境界の 30 秒以内の現象は、丸めた時刻の日付で期間に含めるかを決める

### Decision: 期間は日本時間の暦の日付で指定する
- **Context**: 一覧の期間（要件 6、8）は、利用者が日付で選ぶ
- **Selected Approach**: API は `from` と `to`（`YYYY-MM-DD`、両端を含む）を日本時間の日付として受け取る。1 年より長いとは「`to` が `from` の 1 年後の前日より後」とする（例：2026-01-01〜2026-12-31 は可、〜2027-01-01 は不可）
- **Rationale**: 暦と同じく日本時間で考え、境界がはっきりする

### Decision: 接近は地心の角距離の極小で求める
- **Context**: 要件 3 の基準（月と惑星 5°、惑星どうし 2°）
- **Selected Approach**: 見かけの地心の方向（光行差を含む）の角距離が極小になる時刻を探し、そのときの角距離が基準以内のものを接近にする。角距離の値も返す（画面には出さない）
- **Rationale**: 国立天文台の「月との合」は赤経の合で、本 spec の「接近」とは別の定義。照合の対象にしない（要件 10 にも含めていない）
- **Trade-offs**: 月は地心と地表で見かけの位置が最大約 1° 違う。地心で決める旨を出典表示の注記に書く

### Decision: 照合で確かめた年の範囲
- **Context**: 要件 9.2 の「照合で精度を確かめた年の範囲」
- **Selected Approach**（設計レビュー 2026-12-12 で変更）: 暦要項の 2018 年以前は PDF しかないため、fixture は暦要項（朔弦望、二十四節気）の HTML がある 2019〜2027 年と、暦象年表「天象」の同じ年、東京の日の出入り・月の出入りの 2025〜2027 年を、取り込みのスクリプトで取って保存する。天象にも朔弦望と二十四節気が分まで載るので、天象だけにまとめる案もあったが、要件 10.1・10.3 の出典（暦要項）を保つ案を選んだ。範囲の終わりが近いと `pnpm check` が警告する（CI は落とさない）。確かめた年の範囲は、天象と朔弦望と二十四節気がそろう年の最小から最大（初めは 2019〜2027 年）とし、contract の定数に書く。テストは、範囲のすべての年に fixture があることも確かめる
- **Rationale**: 範囲と fixture の食い違いを機械で防ぐ
- **Follow-up**: 国立天文台が翌年の資料を出したら、スクリプトで取り込み、定数を広げる

## Design Review（2026-12-12、/kiro-validate-design）
- 判定：条件付き GO。指摘 2 件を直して GO
- 指摘 1：暦要項の 2018 年以前は PDF しかなく、2009〜2027 年の fixture をそろえられない → 照合の範囲を 2019〜2027 年に狭め、暦要項は HTML の年だけを使う（利用者の選択）
- 指摘 2：照合の範囲が 2028 年に切れ、既定の画面に毎日注記が出る → `pnpm check` で警告する（CI は落とさない。利用者の選択）
- 確認：月の出は、地表から見た中心の高度 −35′8″（`SearchAltitude`）で求まり、国立天文台の東京の 2027-01-10 の月の出 8:19 と合う（計算 08:19:20。`SearchRiseSet` は 08:18:06）

## Risks & Mitigations
- Next 16（Turbopack）の build で astronomy-engine の ESM が読めない（issue #294）— Web は契約のサブパスだけを読むので影響しない。API（Node 24）では読めることを確かめた。050 がブラウザで使う前に build で確かめる
- 留は時刻の決まり方がゆるく、照合が揺れる — 誤差は要件どおり 1 日以内にする。実測は 12 分以内
- 国立天文台のページの文字コード（Shift_JIS、EUC-JP）と形の変更 — 取り込みのスクリプトは手で実行するだけにし、テストは保存した fixture だけを読む
- 遠い過去や未来で精度が落ちる — 照合で確かめた範囲の外では、画面に注記を出す（要件 9.2）

## References
- [astronomy-engine](https://github.com/cosinekitty/astronomy) — 計算の基盤。MIT
- [暦計算室 用語集](https://eco.mtk.nao.ac.jp/koyomi/faq/glossary.html) — 出没の定義
- [暦要項](https://eco.mtk.nao.ac.jp/koyomi/yoko/) — 朔弦望、二十四節気、東京の日出入
- [暦象年表 天象](https://eco.mtk.nao.ac.jp/cgi-bin/koyomi/cande/phenomena_f.cgi) — 惑星現象、月の近地点・遠地点、最北・最南
- [日の出入り](https://eco.mtk.nao.ac.jp/koyomi/dni/) — 東京の毎日の出没
- [暦計算室の利用条件](https://eco.mtk.nao.ac.jp/koyomi/site/) — fixture として使う根拠と出典の表示

### 決定の追記：東京の出没の許容を 1 分にする（2026-12-12、ユーザの決定）
- **Context**：2.7 の照合で、わざと定義をずらした計算（大気差 34′、月の上縁）のずれが最大ちょうど 2 分になり、2 分の許容では 0 時をまたぐ日でしか見分けられなかった
- **Decision**：要件 10.2 の許容を 2 分から 1 分にする（朔弦望と二至二分は 2 分のまま）
- **Rationale**：正しい定義のずれは、国立天文台の値（最も近い分に丸めた値）と比べて分に丸めると最大 1 分（2025〜2027 年の 4306 件）。ずらした計算は 2 分のずれが 713 件出るので、1 分なら定義の取り違えを確実に見分けられる
