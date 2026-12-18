# 国立天文台の資料の fixture

天文計算の照合のテスト（要件 10.1〜10.5、`src/naoj.test.ts`）が読む、国立天文台 暦計算室の値です。年ごとに `{year}.json` に置きます。テストはこの fixture だけを読み、ネットワークに出ません。

## 出典

すべて国立天文台 暦計算室のページから取り込みました。各 fixture の `sources` に、取り込んだページの URL と取り込みの時刻（`fetchedAt`、UTC）を書いています。

| fixture の項目 | ページ | 文字コード | 年 |
|---|---|---|---|
| `moonPhases`（朔・上弦・望・下弦） | 暦要項「朔弦望」 `https://eco.mtk.nao.ac.jp/koyomi/yoko/{year}/rekiyou{yy}3.html` | Shift_JIS | 2019〜2027 |
| `solsticesEquinoxes`（春分・夏至・秋分・冬至 = 太陽黄経 0°・90°・180°・270°） | 暦要項「二十四節気および雑節」 `https://eco.mtk.nao.ac.jp/koyomi/yoko/{year}/rekiyou{yy}2.html` | Shift_JIS | 2019〜2027 |
| `phenomena`（天象） | 暦象年表「天象」 `https://eco.mtk.nao.ac.jp/cgi-bin/koyomi/cande/phenomena_f.cgi`（フォームの POST） | EUC-JP | 2019〜2027 |
| `tokyoRiseSet`（東京の毎日の日の出入り・月の出入り） | `https://eco.mtk.nao.ac.jp/koyomi/dni/{year}/s13MM.html`（日）、`m13MM.html`（月） | EUC-JP | 2025〜2027 |

- fixture は 2019 年からです（030 で照合の範囲をそこからと決めたため）。暦要項の HTML は 2004 年からあり（2001〜2003 年は 404、それより前は PDF だけ）、040 の `packages/almanac-core/fixtures/` は 2004 年から取り込んでいます
- 天象の `sources` の URL は `phenomena_f.cgi?year={year}` と書いていますが、実際には次のフォームを POST して取り込みました：`year={year}`、`lst=9`（中央標準時）、天体 `body` = 1〜8（月、水星〜海王星）、現象 `phenom` = 0（合）、2（衝）、4（内合）、5（外合）、6（留）、7・8（東方・西方最大離角）、23・24（最北・最南）、34・35（最近・最遠）
- 東京の地点は、緯度 35.6581°、経度 139.7414°、標高 0 m（`TOKYO_OBSERVER` と同じ）

## 利用条件

暦計算室の利用規定（https://eco.mtk.nao.ac.jp/koyomi/site/ ）に従います。各ページの内容は自由に利用でき、出典として「(C) 国立天文台」の表示（またはページへのリンク）が求められています。理科年表の値は届け出が要るので使っていません。

出典：(C) 国立天文台 暦計算室

## fixture の形

`scripts/naoj-parse.ts` の `NaojFixtureYear`（design.md「NaojVerification」）です。

- 時刻はすべて日本時間（UT+9h）の `YYYY-MM-DDTHH:mm` で、国立天文台のページの表記のままです
- `moonPhases`、`solsticesEquinoxes`、天象の多くは分までの値です（`precision: 'minute'`）
- 最大離角は時までの値です（`precision: 'hour'`）。国立天文台は最も近い時に丸めて書くので（「24h」もあります。これは翌日の `00:00` にしました）、`jst` はその時の `HH:00` です。真の時刻は `jst` の前後 30 分の中にあります。照合のテストでは、計算の値と `jst` の差を要件 10.4 の 1 時間以内として比べます
- `tokyoRiseSet` の時刻は `HH:mm`、その日に起こらないもの（ページの「--:--」）は `null` です

### 天象の種類の対応

| 国立天文台の「天象」 | `type` | `bodies` |
|---|---|---|
| 月 最近 / 最遠 | `perigee` / `apogee` | `['moon']` |
| 月 最北 / 最南 | `max-north` / `max-south` | `['moon']` |
| 外惑星 合（基準 太陽） | `conjunction` | `['sun', 惑星]` |
| 外惑星 衝 | `opposition` | `[惑星]` |
| 水星・金星 内合 / 外合 | `inferior-conjunction` / `superior-conjunction` | `[惑星]` |
| 東方最大離角 / 西方最大離角 | `greatest-elongation-east` / `greatest-elongation-west` | `[惑星]` |
| 留 | `station-retrograde` / `station-prograde`（下を見てください） | `[惑星]` |

本 spec が扱わない現象（朔弦望と二十四節気は暦要項から取るので天象からは取らない、月との合、惑星の合、矩、近日点・遠日点、地球最近・最遠、赤道通過、黄道通過、日心黄緯最北・最南、最大光度など）は取り込みません。

### 留の向き

国立天文台の天象は「留」とだけ書き、向き（逆行の始まりか終わりか）を書きません。取り込みのスクリプトが次の決まりで向きを決めて書きます（`classifyStations`）。

1. 逆行は、外惑星（火星〜海王星）では衝を、内惑星（水星・金星）では内合をはさみます。同じ惑星の衝・内合のうち最も近いもの（外惑星は 120 日、内惑星は 40 日以内。前後の年の天象も探します）より前の留は `station-retrograde`（順行から逆行に変わる）、あとの留は `station-prograde`（逆行から順行に戻る）です
2. 近くに衝・内合がない留（年の境で、それが国立天文台の未公開の翌年にあるもの）は、同じ惑星の留が交互に来ることを使い、最も近い向きの決まった留から交互に決めます
3. どちらでも決まらない留があれば、スクリプトは失敗します

2019〜2027 年のすべての惑星で、留の向きが交互に並ぶことを確かめています。照合のテスト（要件 10.5）は、`type` と `bodies` が同じ計算の留と、時刻の差が 1 日以内かを比べます。

## 取り込みのやり直し

取り込みはネットワークに出るので、手で実行します（テストからは呼びません）。要求は 1 つずつ、1 秒の間を空けて送ります。

```sh
# 年を指定する（例：2027 年）
docker compose run --rm -w /workspace/packages/astro-core api node scripts/fetch-naoj-fixtures.ts 2027
# 年を省くと VERIFIED_YEAR_RANGE のすべての年
docker compose run --rm -w /workspace/packages/astro-core api node scripts/fetch-naoj-fixtures.ts
```

スクリプトは各年の値を確かめてから（`validateFixtureYear`）、`fixtures/naoj/{year}.json` を書き直します。終わったら `pnpm test packages/astro-core` を通し、差分を確かめてから commit します。

### 年を足すとき

国立天文台が翌年の暦要項と天象を公開したら（例年 2 月ごろ）、その年を取り込み、`src/contract.ts` の `VERIFIED_YEAR_RANGE.to` を広げます。前の年の fixture も取り込み直すと、年の境の留の向きが前後の年の衝・内合で確かめられます。

## 解析のテストの断片

`snippets/` には、解析の単体テスト（`scripts/naoj-parse.test.ts`）のための、ページの断片を元の文字コード（Shift_JIS、EUC-JP）のまま置いています。2027 年の実際のページから行を抜き出したものです（天象の断片には、読み飛ばす現象の行を同じ年の天象から足しています）。
