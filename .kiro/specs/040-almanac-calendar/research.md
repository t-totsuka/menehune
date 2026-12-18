# Research & Design Decisions

## Summary
- **Feature**: `040-almanac-calendar`
- **Discovery Scope**: New Feature（新しい共有パッケージ、API、2 つの画面）。030 の astro-core と、020 の共通部分の上に足す
- **Key Findings**:
  - 暦の情報は、astro-core の太陽黄経の探索と朔の探索だけで求められ、速い。2027 年の 1 年分で、二十四節気（24 の角度）は 13ms、七十二候と雑節（78 の角度）は 6ms、朔は 10ms。1900〜2100 年の朔 2487 回は 642ms。保存もキャッシュも要らない
  - 祝日のデータの npm のパッケージは、対象期間（1948〜2100 年）を 1 つで覆えない。@holiday-jp/holiday_jp は 1970〜2050 年、内閣府の CSV は 1955〜2027 年。どれを使っても規則での生成が要るので、祝日法の改正の歴史と一度きりの祝日の表から自前で生成し、公的な表と照合する（ユーザの判断）
  - 照合に使える国立天文台の資料は、暦要項の HTML（2004〜2027 年）。二十四節気（分まで）、雑節（社日と二百二十日はない）、朔弦望、国民の祝日（振替休日などは注記の文章）が載る。正午月齢の機械で読める表はない。旧暦は国立天文台が出していない

## Research Log

### astro-core の公開の関数と性能
- **Context**: 040 は 030 の太陽黄経と朔の探索を使う（030 の Revalidation Triggers）
- **Sources Consulted**: `packages/astro-core/src/index.ts`、`sun.ts`、`events.ts`、`result.ts`、`time.ts`、`contract.ts`、README。コンテナでの試算（一時のテストで測り、消した）
- **Findings**:
  - 書き出しているのは `findSunLongitudeTimes(longitudeDeg, window): AstroResult<readonly string[]>`（視黄経、その日の分点）、`findNewMoons(window)`、`findEvents(window, kinds)`（窓の前後を 1 日広げる）、`zonedDate`、`zonedDateRangeToUtc`、`isCalendarDate`、契約の型（`UtcWindow` など）と `VERIFIED_YEAR_RANGE`（2019〜2027、天文用）
  - 上弦・望・下弦は `findEvents(window, new Set(['moon-phase']))` で得られる。`searchMoonPhases` と `attempt` は書き出していない
  - 失敗は `AstroResult`（`invalid-input` か `not-computable`）。例外は投げない
  - 速さ：二十四節気 13ms、78 の角度 6ms、朔 1 年 10ms、1 角度を 201 年 13ms、朔を 201 年 642ms
- **Implications**: 暦は 1 年ずつまとめて求め、要求のたびに計算する。astro-core は変えない

### 国立天文台の暦要項
- **Context**: 要件 11 の照合の資料
- **Sources Consulted**: https://eco.mtk.nao.ac.jp/koyomi/yoko/ 、例 https://eco.mtk.nao.ac.jp/koyomi/yoko/2026/rekiyou261.html （国民の祝日）、`rekiyou262.html`（二十四節気および雑節）、`rekiyou263.html`（朔弦望）、利用条件 https://eco.mtk.nao.ac.jp/koyomi/site/ 、PDF の一覧 https://eco.mtk.nao.ac.jp/koyomi/yoko/archives.html
- **Findings**:
  - HTML は 2004〜2027 年（2001〜2003 年は 404）。ページは Shift_JIS。`rekiyou{YY}{n}.html` で、n=1 国民の祝日、2 二十四節気と雑節、3 朔弦望
  - 二十四節気は「名称 / 太陽黄経 / 月日 時分」で、分まで載る
  - 雑節は、節分、彼岸（入り）、土用（入り、黄経 297°・27°・117°・207°、時刻つき）、八十八夜、入梅（80°、時刻つき）、半夏生（100°、時刻つき）、二百十日だけ。社日と二百二十日はない
  - 国民の祝日は、決まった祝日の「名称 月日」の表と、振替休日・国民の休日・特別な休日を「5月6日、9月22日は休日になる。」のような文章の注記で載せる。法律が変わると改訂される（2019 年版、2021 年版）
  - 利用条件は「自由にご利用ください。届出の必要はございません」
  - 1955 年以降は PDF（`pdf/yoko{YYYY}.pdf`）、1946〜1954 年は `pdf/jiko{YYYY}.pdf`
- **Implications**: 照合した範囲は 2004〜2027 年。取り込みのスクリプトで 3 つのページを解析し、年ごとの fixture にしてリポジトリに置く。祝日の名前の照合は表に載る祝日だけにし、注記の休日は日付だけを照らす（要件 11.4 をユーザの判断で直した）

### 雑節の定義（暦Wiki）
- **Context**: 要件 5 の定義、とくに社日の同点の扱い
- **Sources Consulted**: https://eco.mtk.nao.ac.jp/koyomi/wiki/B5A8C0E12FBBA8C0E1A4C8A4CFA1A9.html
- **Findings**:
  - 八十八夜と二百十日は「立春から数えて」88 日目と 210 日目（立春が 1 日目）。二百二十日は「雑節に加える方もいる」扱い
  - 入梅は黄経 80°、半夏生は黄経 100°、土用の入りは黄経 297°・27°・117°・207°
  - 社日は「春分・秋分にもっとも近い戊の日」。前後の戊の日がどちらも 5 日離れているときは「明治14年暦以後は、春分・秋分が午前中ならば前を、午後ならば後をとる」。戦後の暦象年表からは除かれた
- **Implications**: 要件 5.3 を、この規則に直した（ユーザの判断）。社日と二百二十日は照合の対象の外で、単体のテストで定義どおりであることを確かめる

### 正午月齢
- **Context**: 要件 3.1、11.5
- **Sources Consulted**: 暦象年表の注記 https://eco.mtk.nao.ac.jp/koyomi/cande/pdf/cande2021.pdf#page=124 、解説 https://eco.mtk.nao.ac.jp/koyomi/topics/html/topics2017_1.html 、今日のこよみ `/cgi-bin/koyomi/sunmoon.cgi`
- **Findings**:
  - 定義は「直前の朔から当日の中央標準時 12h までに経過した時間を日の単位で表す」。小数第 1 位まで示す
  - 毎日の正午月齢は、暦象年表の PDF（2021、2024〜2027 年が取れる）にある。機械で読める CSV などはない。今日のこよみは今日の値だけを返す
- **Implications**: 照合は、暦要項の朔の時刻（分）から求めた正午月齢との比較（分の丸めの誤差は 0.001 日以下）と、暦象年表の PDF から手で書き写した数日分の比較の 2 つにする（要件 11.5 をユーザの判断で直した）

### 旧暦 2033 年問題
- **Context**: 要件 1.5、10.2、11.7
- **Sources Consulted**: 日本カレンダー暦文化振興協会 https://www.rekibunkyo.or.jp/year2033problem.html （2015-08-28 の見解。本文は画像）、暦Wiki https://eco.mtk.nao.ac.jp/koyomi/wiki/C2C0B1A2C2C0CDDBCEF12F2033C7AFCCE4C2EA.html
- **Findings**:
  - 協会は閏 11 月を置く案（暦Wiki の案 1）を推奨した
  - 案 1 の月の並び（月の 1 日、日本時間）：2033-07-26 は 7 月、08-25 は 8 月、09-23 は 9 月、10-23 は 10 月、11-22 は 11 月、12-22 は閏 11 月、2034-01-20 は 12 月、02-19 は 1 月、03-20 は 2 月。前後の 2033-06-27 は 6 月、2034-04-19 は 3 月（前後は自前の計算）
  - 天保暦の規則だけで決まらないのは 2033-08-25〜2034-03-19。天保暦の導入（1844 年）以後で初めてで、次は 2147 年。1900〜2100 年ではこの期間だけ
  - （2026-12-12 追記、2.3 の実装で判明）1 つの月に中気が 2 つ入る月そのものは、2033 年のほかに 1965-10-24、1984-12-22、2052-12-21 の月にもある。これらは二分二至の月を固定する規則（要件 1.4）で解ける。国立天文台 暦計算室の「二十四節気・雑節 長期版」「朔・弦・望 長期版」（phenomena_sy.cgi、phenomena_py.cgi）の値で、3 つの年の前後の朔と中気の日本時間の日付が計算と一致することを確かめた。月の並びは、暦Wiki「太陰太陽暦/定気法の影響」の 1984〜85 年の表（11-23 からが閏 10 月、1985-02-20 が 1 月）と一致した。1965 年（閏月なし）と 2052 年（09-23 からが閏 8 月）は、日本の資料で月の並びを直接は確かめられず、国立天文台の値から規則で組んだ並びと香港天文台の農暦（閏月の位置）で確かめた
  - 中気と朔が同じ日にある、きわどい日がある：2033-09-23（秋分 01:51、朔 22:40）、2033-11-22（小雪 09:15、朔 10:39）、2034-01-20（大寒 09:26、朔 19:02）
- **Implications**: 2033 年問題の期間は、規則の結果を使わず、案 1 の月の並びの表で決める。表は fixture にもし、照合のテストで確かめる。対象期間のほかの日で、二分二至の規則でも番号が決まらない月がないことを、201 年分のテストで確かめる（中気が 2 つ入る月は 1965、1984、2052 年にもあり、規則で解く）

### 七十二候と六曜
- **Context**: 要件 2、4
- **Sources Consulted**: 暦Wiki の七十二候 https://eco.mtk.nao.ac.jp/koyomi/wiki/B5A8C0E12FBCB7BDBDC6F3B8F5.html 、国立国会図書館「日本の暦」 https://www.ndl.go.jp/koyomi/chapter3/s3.html
- **Findings**:
  - 立春の初候は「東風解凍」（宝暦暦以降の名前。辞書の `kou.k01` と同じ）。天保暦は七十二候を日付に割り振らないので、毎日の七十二候の日付の公式の出典はない。日付の決め方の 1 つが黄経の 5° ごと
  - 六曜は旧暦 1 月と 7 月の 1 日を先勝として順に当てる。（月＋日）mod 6 で 0 大安、1 赤口、2 先勝、3 友引、4 先負、5 仏滅。閏月は同じ番号の月として扱うのが慣行（一次資料では未確認）
- **Implications**: 七十二候の日付は照合の対象の外。二十四節気と重なる候（3 つに 1 つ）の始まりの日が節気の日と一致することを単体のテストで確かめる

### 祝日のデータ
- **Context**: 要件 6。brief は @holiday-jp/holiday_jp を版を固定して使うとしていた
- **Sources Consulted**: https://registry.npmjs.org/@holiday-jp/holiday_jp （2.5.2、2026-09-24、MIT）、https://registry.npmjs.org/japanese-holidays （1.0.10、2021-06-29）、内閣府 https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html と `syukujitsu.csv`、内閣府の利用規約 https://www.cao.go.jp/notice/rule.html （公共データ利用規約 第1.0版）
- **Findings**:
  - holiday_jp は 1970-01-01〜2050-11-23。1948〜1969 年はない。英語の名前がある。CommonJS だけ。2026〜2050 年の春分・秋分の作り方は書かれていない
  - japanese-holidays は規則で計算し、1949 年から。春分・秋分は近似式。英語の名前はない。2021 年から更新がない
  - 内閣府の CSV は 1955〜2027 年、Shift_JIS、「月日,名称」。振替休日・国民の休日は「休日」、2019 年の即位の日などは「休日（祝日扱い）」。公共データ利用規約 第1.0版で、出典の記載を求める
- **Implications**: 自前で生成する（Decision 参照）。内閣府の CSV は UTF-8 の JSON に直して fixture に置き、出典を出典表示のページに書く

### 既存のコードの型
- **Context**: 020 と 030 の規約に合わせる
- **Sources Consulted**: `eslint.config.mjs`、`apps/api/src/app.ts`、`routes/astronomy-*.ts`、`apps/web/src/features/astronomy-events/*`、`apps/web/src/app/astro-events/page.tsx`、`components/shell/Pages.test.tsx`、`e2e/*.spec.ts`、`packages/i18n/scripts/import-mock-messages.test.ts`、`content/attribution.ts`、`mockups/assets/js/components/almanac.js`、`mockups/assets/css/components.css`
- **Findings**:
  - 共有パッケージは `packages/{name}`、ビルドせず exports で src を公開する。astro-core は `.` と `./contract` の 2 つの入口で、Web は `/contract` だけを読む（ESLint）。ESLint のパッケージ別のブロックは `APPS_BY_PATH` を毎回書く必要がある
  - API は `createApp` の `.route()` のチェーン。日付の検査は `isCalendarDate`、期間は `lastDayOfYearFrom`。失敗は `bad_request`。利用回数の制限は GET を read に数える
  - Web は Server の page で読み込み、Client の部品に `initial` を渡す。取り直しは `getBrowserApiClient()` と AbortController。`LoadResult<T>`。型は `InferResponseType`
  - 030 の `DayEventsSection` は 0 件で null を返し、「見出しは置く側が持つ」。置く側は件数を知らないので、0 件のときに見出しだけが残る
  - 030 の `features/astronomy-events/index.ts` は 3 つの部品だけを書き出す。現象の名前の文（`eventTitle`）は内部
  - `e2e/preferences.spec.ts` は `/calendar` の URL が `?month=` を持たないことを確かめている。初めの表示で URL に月を書くと壊れる
  - 新しい文言のキーは `import-mock-messages.test.ts` の `LATER_SPEC_KEYS` に登録しないとテストが落ちる
  - モックの記号：二十四節気 ◆、七十二候 ◇、雑節 ■、天文現象 ★。月の相は ● ◐ ○ ◑。600px 未満は小さなマスの格子と選んだ日の要約
- **Implications**: 下の Decision のとおり。030 の部品は 2 か所だけ足す（`DayEventsSection` の見出しの props、`eventTitle` の書き出し）

## Architecture Pattern Evaluation

| Option | Description | Strengths | Risks / Limitations | Notes |
|---|---|---|---|---|
| 共有パッケージ almanac-core ＋ API ＋ Web | 030 と同じ形。計算は `packages/almanac-core`、API が窓口、Web は契約の型だけ | 030 の型と ESLint の規則をそのまま使える。トップと 070 が API で同じ結果を得られる | パッケージが 1 つ増える | 採用 |
| astro-core に暦を足す | 暦の計算を astro-core の中に置く | パッケージが増えない | 030 の境界（暦は 040）を崩す。祝日など天文でないものが入る | 不採用 |
| API の中に暦を置く | `apps/api` に計算を書く | 最小 | tech.md の「計算は共有パッケージ」に反する。単体のテストと照合が API に混ざる | 不採用 |

## Design Decisions

### Decision: 暦の計算を `packages/almanac-core` に置く
- **Context**: 暦の計算（旧暦、六曜、月齢、節気、候、雑節、祝日）を、API とテストから使う
- **Alternatives Considered**:
  1. astro-core に足す
  2. API の中に置く
  3. 新しい共有パッケージ
- **Selected Approach**: 3。`@menehune/almanac-core`（`.` は計算、`./contract` は型と定数）。依存は `@menehune/astro-core` だけ。`src/` はサーバとブラウザの両方で動く形にし（astro-core と同じ ESLint の規則）、Web は `/contract` だけを読む
- **Rationale**: 030 と同じ形で、境界が ESLint で守られる
- **Trade-offs**: パッケージの設定（package.json、tsconfig、ESLint のブロック）が増える
- **Follow-up**: ESLint の規則とそのテストを足す

### Decision: 1 年ずつまとめて求め、保存しない
- **Context**: 要件 9.4（1 年を 3 秒以内）。brief は「年単位でキャッシュ」としていた
- **Alternatives Considered**:
  1. 年ごとにメモリにキャッシュする
  2. 要求のたびに、かかる年をまとめて計算する
- **Selected Approach**: 2。`computeAlmanacYear(year)` が 1 年の全日を求め、期間はかかる年（1 年の期間なら最大 2 年）をつないで切り出す
- **Rationale**: 1 年の角度の探索と朔は合わせて約 30ms。キャッシュの無効化（版の変更、今日の日付で変わる「予定」）を考えずに済む
- **Trade-offs**: 同じ年を何度も計算する。負荷は 020 の利用回数の制限で抑える
- **Follow-up**: API の 1 年の応答を性能のテストで測る（既定 1 秒、CI は 3 秒）

### Decision: 祝日は規則で生成し、公的な表と照合する
- **Context**: 要件 6。対象期間（1948-07-20〜2100 年）を覆うデータのパッケージがない
- **Alternatives Considered**:
  1. holiday_jp を固定して使い、前後（1948〜1969、2051〜2100）を自前で補う（3 つの情報源）
  2. 祝日法の改正の歴史と一度きりの祝日の表から、すべて自前で生成する
- **Selected Approach**: 2（ユーザの判断）。祝日の規則を期間つきの表で持つ（決まった日付、第 n 月曜、春分・秋分、振替休日、国民の休日、一度きりの祝日と五輪の年の移動）。春分・秋分は自前の計算（要件 4.1）
- **Rationale**: どれを選んでも規則での生成は要る。情報源を 1 つにすると境目の管理が要らない。実行時の外部のパッケージが増えない
- **Trade-offs**: 祝日法の歴史を正しく書く手間。誤りは照合のテスト（内閣府の CSV 1955〜2027 年、暦要項 2004〜2027 年）で見つける。1948〜1954 年は照合の資料がない（PDF だけ）
- **Follow-up**: 法律が変わったときの手順を README に書く（規則の表を直し、照合の fixture を取り直す）

### Decision: 旧暦は朔と中気から求め、2033 年問題の期間は表で決める
- **Context**: 要件 1
- **Selected Approach**: 朔を含む日を月の 1 日にし、月の中の中気で番号を付け、中気がなければ前の月の閏月にする。2033-08-25〜2034-03-19 は、案 1 の月の並びの表（`LUNAR_2033_MONTHS`）で番号を決める。二分二至を含む月を 2・5・8・11 月に固定し、その間の月の数で番号と閏月を決める（要件 1.4）。対象期間のほかの日で、この規則でも番号が決まらなければ `not-computable` にする（テストで、起こらないことを確かめる）
- **Rationale**: 要件 1.4（二分二至の規則を優先）は、中気が 2 つ入る 1965、1984、2052 年の月を解くのに要る（当初は 2033 年問題だけと見ていたが、2.3 の実装で誤りとわかり直した）。規則だけで決まらない 2033 年問題の期間は表で決める
- **Trade-offs**: 対象期間を 2100 年より後に広げるときは、矛盾の検出で気付けるが、表を足す必要がある
- **Follow-up**: 201 年分の矛盾がないことのテスト

### Decision: 日の詳細の URL は `/calendar/YYYY-MM-DD`
- **Context**: 要件 8。モックは `day-detail.html?date=`
- **Alternatives Considered**:
  1. `/day/[date]`
  2. `/calendar/[date]`
  3. `/calendar?date=`
- **Selected Approach**: 2
- **Rationale**: メニューの「カレンダー」が現在の項目になる（`currentNavItem` は最初の区切りで判定）。日付ごとの URL は共有しやすく、不正な日付を `notFound()` で 404 にできる
- **Trade-offs**: なし

### Decision: 030 の部品に 2 か所だけ足す
- **Context**: 日の詳細の「その日の天文現象」は値のない日に見出しごと隠す（要件 8.3）が、030 の `DayEventsSection` は見出しを持たない。月のカレンダーの印は現象の名前の文が要る
- **Alternatives Considered**:
  1. 040 が天文現象を自分で読み込み、表示も作る
  2. 030 の部品に任意の props と書き出しを足す
- **Selected Approach**: 2。`DayEventsSection` に任意の `heading?: ReactNode`（現象があるときだけ、内容の前に出す）を足す。`features/astronomy-events/index.ts` から純粋な関数 `eventTitle` と、読み込みの失敗の警告 `LoadError` を書き出す（タスクの点検で、暦の失敗の警告を 030 と同じ部品にするため足した）
- **Rationale**: 表示の作り直しを避ける。どちらも任意で、030 の既存の使い方は変わらない
- **Trade-offs**: 030 の部品を変えるので、030 のテストを直して確かめる（Revalidation）

### Decision: 月のカレンダーは暦と天文現象を別々に読み込む
- **Context**: 要件 7.5（天文現象の印）、12.3（天文現象だけ失敗）
- **Selected Approach**: 暦は `/api/almanac/days`、天文現象は 030 の `/api/astronomy/events`（同じ月の 1 日〜月末）を並行して読み込む。暦の API は天文現象を含めない
- **Rationale**: 境界を保ち、片方の失敗で、もう片方の表示を残せる
- **Trade-offs**: 月ごとに要求が 2 つ。利用回数の制限（read 300/60 秒）に対しては小さい

## Risks & Mitigations
- 祝日法の歴史の書き誤り — 内閣府の CSV（1955〜2027 年）と暦要項（2004〜2027 年）の照合のテストで、日付と名前を年ごとに比べる
- 朔や中気が 0 時の近くにある日の日付の誤り — 暦要項の分の時刻から、0 時の前後 10 分の日を選んで重点的に確かめる（要件 11.6）。計算の誤差は 1 分以内（030 の照合）
- 2033 年問題の表の写し間違い — 表を fixture にし、朔の日付が計算と一致することもテストで確かめる
- 月の格子の表示が重い（印の多い日） — Server で最初の月を描き、Client の移動は差し替えだけ。E2E で狭い幅のはみ出しを確かめる

## References
- [国立天文台 暦要項](https://eco.mtk.nao.ac.jp/koyomi/yoko/) — 照合の正本（2004〜2027 年の HTML）
- [暦Wiki 雑節](https://eco.mtk.nao.ac.jp/koyomi/wiki/B5A8C0E12FBBA8C0E1A4C8A4CFA1A9.html) — 雑節の定義、社日の同点の規則
- [暦Wiki 旧暦2033年問題](https://eco.mtk.nao.ac.jp/koyomi/wiki/C2C0B1A2C2C0CDDBCEF12F2033C7AFCCE4C2EA.html) — 案 1〜3 の月の並び
- [日本カレンダー暦文化振興協会 2033年問題](https://www.rekibunkyo.or.jp/year2033problem.html) — 閏 11 月の推奨
- [内閣府 国民の祝日](https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html) — 1955〜2027 年の CSV
- [暦象年表](https://eco.mtk.nao.ac.jp/koyomi/cande/) — 正午月齢の定義と表（PDF）
