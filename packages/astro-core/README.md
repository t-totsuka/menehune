# @menehune/astro-core

天文現象（朔弦望、月の近地点・遠地点・最北・最南、惑星現象、接近）と日月の出没を、国立天文台 暦計算室と同じ定義で求める。計算には astronomy-engine 2.1.19 だけを使い、ほかのワークスペースのパッケージには依存しない。`src/` は Node 固有のモジュールとグローバルを使わない（ブラウザでも動く）。

## 入口

| 入口 | 使う所 | 中身 |
|---|---|---|
| `@menehune/astro-core` | API（`apps/api`）、後続の spec | 計算の関数、失敗の型、契約の型と定数 |
| `@menehune/astro-core/contract` | Web（`apps/web`）とすべて | 型と定数だけ（astronomy-engine を読まない）。Web はこの入口だけを使える（ESLint で禁止） |

## 公開する関数

関数は例外を投げず、`AstroResult<T>`（`{ ok: true, value }` か `{ ok: false, error: { code, detail } }`）を返す。`code` は `invalid-input`（入力が不正）か `not-computable`（ライブラリが計算できない日付）で、`detail` はログ用の英語。時刻はすべて UTC の ISO 8601（秒以下を含む）で、分への丸めと日本時間への変換は呼ぶ側が行う。窓（`UtcWindow`）は `start` を含み `end` を含まない。

| 関数 | 中身 |
|---|---|
| `findEvents(window, kinds)` | `kinds`（`ASTRO_EVENT_KINDS` の部分集合）の現象を、`window` の前後を 1 日ずつ広げて探し、時刻の昇順（同じ時刻は `ASTRO_EVENT_KINDS` の順）で返す。窓の端で切るのは呼ぶ側（分に丸めたあと）。全種類の 1 年で約 0.5 秒 |
| `findRiseSet(date, observer, timeZone)` | `timeZone` の `date`（`YYYY-MM-DD`）の 0 時から翌日の 0 時までの、日の出・日の入り・月の出・月の入り。起こらないものは `null`。日の始まりに地平線の上にあるか（`aboveHorizonAtStart`）も返す |
| `findSunLongitudeTimes(longitudeDeg, window)` | 太陽の視黄経が `longitudeDeg`（0 以上 360 未満）に達するすべての時刻（二十四節気など） |
| `findNewMoons(window)` | 窓の中の朔の時刻（`findEvents` の `new-moon` と同じ値） |
| `zonedDateRangeToUtc(from, to, timeZone)` | タイムゾーンの日付の範囲（両端を含む）を UTC の窓にする |
| `zonedDate(at, timeZone)` | UTC の時刻を、そのタイムゾーンの `YYYY-MM-DD` にする |
| `roundToMinute(at)` | 最も近い分に丸める（30 秒以上は切り上げ）。国立天文台の表も分に丸めた値 |
| `isCalendarDate(value)` | `YYYY-MM-DD`（年は 0001〜9999）で、実在する日付か |

型と定数（`contract.ts`）：`AstroEvent`、`AstroEventKind`、`AstroEventType`、`BodyId`、`PlanetId`、`Observer`、`UtcWindow`、`RiseSetDay`、`BodyRiseSet`、`ASTRO_EVENT_KINDS`、`PLANETS`、`INNER_PLANETS`、`OUTER_PLANETS`、`TOKYO_OBSERVER`、`VERIFIED_YEAR_RANGE`。失敗の型（`result.ts`）：`AstroResult`、`AstroError`、`AstroErrorCode`。

## 定義（国立天文台との対応）

astronomy-engine の標準の関数と国立天文台の定義が違う所は、ライブラリの位置の関数と汎用の探索（`src/search.ts`）で自前に探す。根拠は `.kiro/specs/030-astronomy-events/research.md`。

| 種類（`kind`） | 現象（`type`） | 国立天文台の定義 | 求め方 |
|---|---|---|---|
| `moon-phase` | 朔・上弦・望・下弦 | 月と太陽の視黄経の差が 0°・90°・180°・270° | `SearchMoonQuarter`／`NextMoonQuarter` |
| `moon-apsis` | 近地点（最近）・遠地点（最遠） | 月の地心距離の極小・極大 | `SearchLunarApsis`／`NextLunarApsis` |
| `moon-declination` | 最北・最南 | 地心の月の赤緯（その日の分点）の極大・極小 | `GeoMoon` をその日の分点に回し、赤緯の極値を探す |
| `planet-conjunction` | 合（外惑星）、外合・内合（水星・金星） | 見かけの地心黄経の差 λ(惑星) − λ(太陽) が 0° | 黄経の差の 0 を探す。水星・金星は地心距離が太陽より近ければ内合、遠ければ外合。`bodies` は `['sun', 惑星]` |
| `planet-opposition` | 衝（外惑星） | 同じ差が 180° | 黄経の差の 180° を探す |
| `planet-elongation` | 東方・西方最大離角（水星・金星） | 太陽からの離角の極大 | `SearchMaxElongation`（夕方に見えるなら東方、朝なら西方） |
| `planet-station` | 留（逆行へ・順行へ。外惑星） | 見かけの地心赤経（その日の分点）の変化が止まる | 赤経の変化率の 0 を探す（正から負へは逆行へ、負から正へは順行へ） |
| `close-approach` | 接近 | （本 spec の定義）見かけの地心の方向の角距離の極小 | 月と 7 惑星は 5° 以内、7 惑星どうしは 2° 以内。国立天文台の「月との合」（赤経の合）とは別の定義で、照合しない |
| 出没 | 日の出・日の入り・月の出・月の入り | 太陽は上縁、月は中心が地平線に接する。水平の大気差 35′8″ | `SearchAltitude` に、太陽は −(35′8″ + 視半径)、月は −35′8″ を与える。標高が 0 より大きければ伏角 2.12′√h を加える |
| 太陽黄経 | 二十四節気など | 太陽の視黄経（その日の分点） | `SearchSunLongitude` を 30 日ずつ区切って繰り返す |

国立天文台の東京の地点は `TOKYO_OBSERVER`（北緯 35.6581°、東経 139.7414°、標高 0 m）。

## 性能（要件 8.5）

全種類の 1 年の `findEvents` は約 0.5 秒かかる（design.md の見積もり 200ms 程度より大きい。接近の走査が約 0.38 秒）。要件 8.5 は API の応答で 3 秒以内、テストは基準の時間未満を確かめる（`src/events.test.ts`、API の `astronomy-events.test.ts`。名前に `perf 8.5` を含む 2 件）（`PERF_BUDGET_MS`、既定 1 秒）。カバレッジを測る `pnpm test:coverage` は計測で遅くなるので性能のテストを飛ばし（`PERF_SKIP=1`）、CI は計測なしの `pnpm test:perf` で要件そのものの 3 秒（`PERF_BUDGET_MS=3000`）を確かめる。

2026-12-12 に、開発中の Compose の API（`tsx watch`）へ `GET /api/astronomy/events?from=YYYY-01-01&to=YYYY-12-31`（全種類、約 180 件）を curl で送った応答の時間（`time_total`）は 0.46〜0.49 秒（2027 年に 5 回、2026 年と 2028 年に 1 回ずつ）。保存はせず、要求ごとに計算する。

## 照合と fixture

国立天文台の値は `fixtures/naoj/{year}.json` に置き、照合のテストはこの fixture だけを読む（ネットワークに出ない）。出典、利用条件、取り込みの手順は [fixtures/naoj/README.md](fixtures/naoj/README.md)。照合で精度を確かめた年は `VERIFIED_YEAR_RANGE`（初めは 2019〜2027 年）で、fixture を足したら広げる。

照合のテストは `src/naoj.test.ts`（`pnpm test` の unit のプロジェクトに入る。全部で 1 秒ほど）。fixture の年ごとに、計算の値を分に丸めて国立天文台の値と比べる。現象は種類と天体ごとに 1 対 1 で対応させ、取りこぼしと余分がないことも確かめる。

| 比べるもの | 誤差 | 要件 |
|---|---|---|
| 朔弦望（暦要項） | 2 分以内 | 10.1 |
| 東京の日の出・日の入り・月の出・月の入り（2025〜2027 年）。「起こらない日」も一致すること | 1 分以内 | 10.2 |
| 春分・夏至・秋分・冬至（暦要項） | 2 分以内 | 10.3 |
| 月の近地点・遠地点・最北・最南、合・衝・外合・内合・最大離角（天象） | 1 時間以内（時までの値は `HH:00` との差） | 10.4 |
| 留（天象。外惑星だけ。計算が外惑星だけなので水星・金星の留は比べない） | 1 日以内 | 10.5 |

`VERIFIED_YEAR_RANGE` のすべての年に、朔弦望、二至二分、天象のそろった fixture があることも同じテストで確かめる（9.2）。

### 計算ライブラリの版を変えるとき（10.6）

astronomy-engine の版を変えるとき（または `src/` の計算を変えるとき）は、次を確かめてから commit する。

1. 版を固定して足し直す：`docker compose run --rm --no-deps deps pnpm add astronomy-engine@<版> --filter @menehune/astro-core --store-dir /pnpm-store`
2. 照合のテストを含む `pnpm test` が通ること：`docker compose run --rm -w /workspace api pnpm test`（astro-core だけなら `pnpm test packages/astro-core`）。照合が落ちたら、誤差の許容を広げず、定義（research.md）との違いを調べる
3. 版を書いた所（この README の冒頭、出典表示の文言、`.kiro/steering/tech.md` など）を新しい版に直す

### 照合の範囲を広げるとき

国立天文台が翌年の暦要項と天象を公開したら（例年 2 月ごろ）、[fixtures/naoj/README.md](fixtures/naoj/README.md) の手順でその年を取り込み、`src/contract.ts` の `VERIFIED_YEAR_RANGE.to` を広げて `pnpm test` を通す。`VERIFIED_YEAR_RANGE.to` が「今年（日本時間）の翌年」より前になると、`pnpm check`（`scripts/check-verified-range.ts`）が取り込みを促す警告を stderr に出す。警告だけで、終了コードは 0（CI は落ちない）。日付を差し替えて試すときは `node scripts/check-verified-range.ts 2027-06-01`。

出典：(C) 国立天文台 暦計算室
