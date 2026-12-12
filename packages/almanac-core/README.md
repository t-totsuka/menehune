# @menehune/almanac-core

日付ごとの暦の情報（六曜、旧暦、正午月齢と月の相、二十四節気、七十二候、雑節、祝日）を、天保暦の方式と国立天文台の定義で、1900〜2100 年について求める。太陽黄経・朔・月の相は天文計算のパッケージ（`@menehune/astro-core`）を使い、ほかのワークスペースのパッケージと `apps/*` には依存しない。`src/` は Node 固有のモジュールとグローバルを使わない（ESLint の規則）。

## 入口

| 入口 | 使う所 | 中身 |
|---|---|---|
| `@menehune/almanac-core` | API（`apps/api`） | 契約のすべてと、`computeAlmanacYear`、`findAlmanacDays`、`isInAlmanacRange` |
| `@menehune/almanac-core/contract` | Web（`apps/web`）とすべて | 型と定数だけ（何も import しない）。Web はこの入口だけを使える（本体の import は ESLint で誤り） |

## 公開する関数

関数は例外を投げず、astro-core と同じ `AstroResult<T>`（`{ ok: true, value }` か `{ ok: false, error: { code, detail } }`）を返す。`code` は `invalid-input`（入力の誤り）か `not-computable`（計算できない）で、`detail` はログ用の英語。

| 関数 | 中身 |
|---|---|
| `isInAlmanacRange(date)` | `date` が実在する `YYYY-MM-DD` で、対象期間（`ALMANAC_RANGE`）の中にあるか |
| `computeAlmanacYear(year)` | `year`（1900〜2100 の整数。ほかは `invalid-input`）の 1 月 1 日〜12 月 31 日の全日の `AlmanacDay` を、日付の昇順で返す |
| `findAlmanacDays(from, to)` | `from`〜`to`（両端を含む）の全日の `AlmanacDay` を、日付の昇順で返す。かかる年ごとに `computeAlmanacYear` を計算して切り出す。誤った日付、範囲の外、`from > to` は `invalid-input`。期間の長さ（1 年以内）は呼ぶ側（API）が確かめる |

型と定数（`src/contract.ts`）：`AlmanacDay`、`LunarDate`、`RokuyoId`、`SekkiId`、`KouId`、`ZassetsuId`、`HolidayId`、`MoonPhaseId` と、`ROKUYO_IDS`、`SEKKI_IDS`、`KOU_IDS`、`ZASSETSU_IDS`、`HOLIDAY_IDS`、`MOON_PHASE_IDS`、`ALMANAC_RANGE`、`HOLIDAY_LAW_START`、`ALMANAC_VERIFIED_YEAR_RANGE`、`LUNAR_2033_PERIOD`。ID は辞書のキーの末尾と同じ（`rokuyo.{id}`、`sekki.{id}`、`kou.{id}`、`zassetsu.{id}`、`holiday.{id}`、`moon-phase.{id}`）。祝日の「予定」の印は日付と今日で決まるので `AlmanacDay` に含めず、API が付ける。

同じ入力には、いつ求めても同じ結果を返す（要件 9.5）。結果は保存せず（DB もキャッシュも使わない）、要求ごとに計算する。

## 定義

日付はすべて日本時間（UT+9h。夏時間は扱わない）。朔や節気などの瞬間は、分に丸めた時刻を含む日本時間の日に割り当てる（`src/calendar-date.ts` の `eventDateOf` だけで変換する。030 の天文現象の窓口と同じ `roundToMinute` の規則なので、暦の相の日と 030 の現象の日がそろう）。根拠は `.kiro/specs/040-almanac-calendar/research.md`。

| 項目 | 定義 | ファイル |
|---|---|---|
| 二十四節気 | 太陽の視黄経が 315°（立春）から 15° ごとの値に達する瞬間を含む日 | `solar-terms.ts` |
| 七十二候 | 315° から 5° ごとの 72 の角度。各日の候は、その日以前で最も近い候の始まりの日で決め、始まりの日を 1 日目に数える | `solar-terms.ts` |
| 旧暦 | 朔を含む日を月の 1 日とする。中気（30° の倍数）を含む月にその番号、含まない月を前の月の番号の閏月にする。二分二至を含む月を 2・5・8・11 月に固定し、その間の月の数で番号を付ける | `lunar.ts` |
| 旧暦 2033 年問題 | `LUNAR_2033_PERIOD`（2033-08-25〜2034-03-19）にかかる月は、閏 11 月を置く案（暦Wiki の案 1）の表 `LUNAR_2033_MONTHS` で決め、その期間の日の `lunar.ambiguous` を true にする | `lunar.ts` |
| 六曜 | 旧暦の月と日から。1 月・7 月 1 日が先勝、……、6 月・12 月 1 日が赤口で、1 日ごとに進む。閏月は同じ番号の月と同じ | `rokuyo.ts` |
| 正午月齢 | 直前の朔から日本時間の正午（UTC 03:00）までの日数を、小数第 1 位に四捨五入（暦象年表の定義） | `moon.ts` |
| 月の相 | 朔・上弦・望・下弦の瞬間を含む日（1 日に最大 1 つ） | `moon.ts` |
| 雑節 | 節分（立春の前日）、彼岸の入り（春分・秋分の日の 3 日前）、社日（春分・秋分の日に最も近い戊の日。同じだけ離れれば瞬間が午前なら前、午後なら後）、八十八夜・二百十日・二百二十日（立春を 1 日目に 88・210・220 日目）、入梅 80°、半夏生 100°、土用の入り 297°・27°・117°・207° | `zassetsu.ts` |
| 祝日 | 祝日法（1948-07-20 施行）の改正の歴史を期間つきの規則の表で持ち、五輪の年（2020、2021 年）の移動、一度きりの祝日、振替休日（2006 年までと 2007 年から）、国民の休日（1985-12-27 から）を加える。春分の日と秋分の日は二十四節気の春分・秋分の日。1948-07-20 より前の日は祝日にしない | `holidays.ts` |

### 1 年の組み立て（`src/almanac.ts`）

1 年の計算の窓は、前の年の 11 月 1 日から次の年の 5 月 1 日まで（日本時間の 0 時の区切り）。年の初めの旧暦の月と候、正午月齢には前の年の冬至の月と朔が、年末の旧暦の月の番号には次の年の春分の月の終わり（次の朔）が要るため。この窓で、七十二候と雑節の黄経の瞬間（中気を含む）、朔、月の相を一度ずつ求め、各ファイルの関数に渡す。窓の中で値がそろわない日（候、正午月齢、旧暦が求まらない日）があれば `not-computable` を返す。1900〜2100 年のすべての年で `not-computable` にならないことは、`src/almanac.test.ts` が 201 年を順に計算して確かめる（約 3.5 秒）。

## 対象期間

`ALMANAC_RANGE`（1900-01-01〜2100-12-31）。範囲の外の日付は `invalid-input`。1900 年と 2100 年も、窓（1899-11-01〜、〜2101-05-01）で計算できる。祝日は 1948-07-20 より前にはない。

## 照合

国立天文台と内閣府の値は `fixtures/` に置き、照合のテスト `src/naoj.test.ts` はこの fixture だけを読む（ネットワークに出ない）。出典、取得日、形、利用条件、取り込みの手順は [fixtures/README.md](fixtures/README.md)。

照合した範囲は `ALMANAC_VERIFIED_YEAR_RANGE`（2004〜2027 年。暦要項の HTML がある年）。画面はこの範囲の外の日に「国立天文台の資料で確かめていない」注記を出す。照合のテストは、公開の入口（`computeAlmanacYear`、`findAlmanacDays`）の結果を次のものと比べる。

| 項目（要件） | 比べるもの | 年 |
|---|---|---|
| 二十四節気（11.1） | 暦要項の 24 の節気の日。取りこぼしも余分も失敗 | 2004〜2027 |
| 雑節（11.2） | 暦要項にある 11 の雑節（節分、彼岸の入り、八十八夜、入梅、半夏生、土用の入り、二百十日）の日。社日と二百二十日は暦要項にないので、定義を `src/zassetsu.test.ts` で確かめる | 2004〜2027 |
| 朔と旧暦（11.3） | 暦要項の朔の日に、月の相の朔と旧暦の各月の 1 日がそろう | 2004〜2027 |
| 祝日と休日（11.4） | 暦要項の表の祝日（日付と名前）と注記の休日（日付）。内閣府の表の日付と名前（「休日」は振替休日か国民の休日、「休日（祝日扱い）」は 2019 年の即位の日か即位礼正殿の儀） | 暦要項 2004〜2027、内閣府 1955〜2027 |
| 正午月齢（11.5） | 暦要項の朔の時刻から求めた正午月齢と 0.1 日以内（朔が正午の前後 30 秒にあるときは、分に丸めた時刻なので正午の前後どちらの朔から数えた値も候補にする）。暦象年表から書き写した標本と一致 | 2004〜2027（標本は 2021、2024〜2027） |
| 0 時の前後の瞬間（11.6） | 朔・二十四節気・時刻つきの雑節（土用の入り、入梅、半夏生）の暦要項の時刻が日本時間の 0 時の前後 10 分にある日を fixture から選び、1 件ずつ、その日に付き前後の日に付かないことを確かめる（0 件なら失敗） | 2004〜2027 |
| 旧暦 2033 年問題（11.7） | `fixtures/lunar-2033.json`（暦Wiki の案 1、閏 11 月）の月の並びと中気の日。`LUNAR_2033_PERIOD` の日だけ `ambiguous` | 2033〜2034 |

あわせて、fixture の年が `ALMANAC_VERIFIED_YEAR_RANGE` とそろい、内閣府の表が 1955 年からその範囲の最後の年まであることを確かめる。照合のテストは `pnpm test` の中で 2 秒ほどで終わる。

### 変えたときの手順（要件 11.8）

暦の計算（`src/` の各ファイルと、天文計算のパッケージの `findSunLongitudeTimes`、`findNewMoons`、`findEvents`）、祝日の規則の表（`src/holidays.ts` の `HOLIDAY_RULES` など）、一度きりの祝日（`ONE_TIME_HOLIDAYS`）を変えたときは、次の順に確かめてから commit する。

1. `docker compose run --rm -w /workspace api pnpm test` を通す。照合だけを見るときは `docker compose run --rm -w /workspace api pnpm vitest run --project unit packages/almanac-core/src/naoj.test.ts`
2. 照合が落ちたら、許容を広げたり fixture や期待値を計算に合わせて書き換えたりせず、定義（research.md）や表との違いを調べて計算か表を直す。失敗の表示は、年と項目ごとに、食い違った日付と ID の一覧を出す
3. 法律の改正で祝日が変わるときは、下の「法律が変わったときの手順」で内閣府の表（と暦要項）を取り込み直してから、1 を通す

国立天文台が翌年の暦要項を公開したら（例年 2 月ごろ）、その年を取り込み、`src/contract.ts` の `ALMANAC_VERIFIED_YEAR_RANGE.to` を広げる（[fixtures/README.md](fixtures/README.md) の「年を足すとき」）。fixture の年と範囲がそろわないと照合のテストが失敗する。

## 法律が変わったときの手順

祝日法の改正や、一度きりの祝日を定める法律ができたときは、次の順に直す。

1. `src/holidays.ts` の表を直す。改正は `HOLIDAY_RULES` の現行の行の `to` を改正の前の年で閉じ、新しい行を `from` を付けて足す（過去の年の結果を変えない）。一度きりの祝日は `ONE_TIME_HOLIDAYS` に、ある年だけの移動は `OLYMPIC_MOVES` と同じ形の表に足す。振替休日や国民の休日の規則が変わったら、施行日の定数（`FURIKAE_START`、`RULES_2007_START`、`KOKUMIN_START` と同じ形）で分ける
2. 新しい祝日の ID が要るときは、`src/contract.ts` の `HolidayId` と `HOLIDAY_IDS` に足し、辞書（`packages/i18n/messages/ja.json`、`en.json`）に `holiday.{id}` を日英で足す（ID と辞書のキーがそろうことは `src/holidays.test.ts` が確かめる）
3. `src/holidays.test.ts` に、改正の境目の年の例を足す
4. 内閣府の CSV（と、公開されていれば暦要項）を取り込み直し（`node packages/almanac-core/scripts/fetch-fixtures.ts cao` など）、`pnpm test` で照合を通す
5. 出典表示のページの注記などに影響がないかを確かめる

## 性能（要件 9.4）

要件は、1 年の期間の API の応答が 3 秒以内。API のテスト（`perf 9.4`）は手元で 1 秒、CI で 3 秒（`PERF_BUDGET_MS`）を基準にする。

2026-12-12 に、開発の Compose の api コンテナ（Node 24、`tsx`）で `computeAlmanacYear` と `findAlmanacDays` を直接呼んで測った時間：

| 計算 | 時間 |
|---|---|
| `computeAlmanacYear(2027)` の最初の 1 回（読み込みの直後） | 約 36ms |
| `computeAlmanacYear`（1900、1950、2000、2026、2027、2033、2100 年） | 18〜21ms |
| 1900〜2100 年の 201 年の平均 | 約 17ms |
| `findAlmanacDays('2027-01-01', '2027-12-31')`（1 年分の計算） | 約 17ms |
| `findAlmanacDays('2026-07-01', '2027-06-30')`（2 年分の計算） | 約 35ms |

1 年の期間は最大 2 年分の計算になるので、計算だけなら 50ms 未満で、3 秒の目標に十分の余裕がある。

2026-12-13 に、開発中の Compose の API（api コンテナ、Node 24.23、`tsx watch`、起動から約 30 分の温まった状態）へ `GET /api/almanac/days?from=…&to=…` をホストから curl で送った応答の時間（`time_total`。応答は 365 日分、約 84KB の JSON）：

| 期間 | 回数 | 中央値 | p95 | 最大 |
|---|---|---|---|---|
| `2027-01-01`〜`2027-12-31`（1 年分の計算） | 20 | 18.6ms | 20.8ms | 23.9ms |
| `2026-07-01`〜`2027-06-30`（年をまたぐ。2 年分の計算） | 20 | 36.0ms | 37.5ms | 38.0ms |

ほかの年の 1 年（2026、2033、2100、1900 年）も各 1 回で 18〜19ms。要件の 3 秒に対して 100 分の 1 未満で、design.md の見込み（100ms 程度）にも収まる。
