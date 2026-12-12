# 暦の照合の fixture

暦の照合のテスト（要件 11.1〜11.7、`src/naoj.test.ts`）が読む、国立天文台と内閣府の資料です。テストはこの fixture だけを読み、ネットワークに出ません。

| ファイル | 中身 | 作り方 |
|---|---|---|
| `yoko/{year}.json`（2004〜2027 年） | 二十四節気の日時、暦要項にある雑節の日付、朔の日時、祝日と休日の日付と名前 | `scripts/fetch-fixtures.ts` で取り込み |
| `cao-holidays.json` | 内閣府「国民の祝日」の表（1955〜2027 年） | `scripts/fetch-fixtures.ts` で取り込み |
| `moon-age-samples.json` | 暦象年表の正午月齢の標本（2021、2024〜2027 年） | PDF から書き写し |
| `lunar-2033.json` | 旧暦 2033 年問題の案 1（閏 11 月）の月の並び | 暦Wiki の表から書き写し |
| `yoko/snippets/` | 解析の単体テスト（`scripts/yoko-parse.test.ts`）の入力 | 実際のページと CSV の一部 |

## 出典と取得日

取得日はすべて 2026-12-12（UTC）です。取り込んだものは、各 fixture の `sources`／`source` に URL と時刻（`fetchedAt`、UTC）を書いています。

### 国立天文台 暦要項（`yoko/{year}.json`）

国立天文台 暦計算室「暦要項」の HTML（Shift_JIS）。年ごとに次の 3 ページを読みます（`yy` は西暦の下 2 桁）。

| fixture の項目 | ページ |
|---|---|
| `holidays`、`notedHolidays`、`holidayNotes` | 国民の祝日 `https://eco.mtk.nao.ac.jp/koyomi/yoko/{year}/rekiyou{yy}1.html` |
| `sekki`、`zassetsu` | 二十四節気および雑節 `https://eco.mtk.nao.ac.jp/koyomi/yoko/{year}/rekiyou{yy}2.html` |
| `newMoons` | 朔弦望 `https://eco.mtk.nao.ac.jp/koyomi/yoko/{year}/rekiyou{yy}3.html` |

- 暦要項の HTML は 2004 年からです（2001〜2003 年は 404。それより前は PDF だけ）。そのため照合した範囲（`ALMANAC_VERIFIED_YEAR_RANGE`）は 2004〜2027 年です
- ページは法律が変わると改訂されます（2019〜2021 年版は改訂後のもの）。取り込んだのは取得日の版です

### 内閣府「国民の祝日」（`cao-holidays.json`）

内閣府「国民の祝日について」 https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html の CSV `https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv`（Shift_JIS、取得時の Last-Modified は 2026-02-02）を、UTF-8 の JSON に直しました。

### 国立天文台 暦象年表（`moon-age-samples.json`）

国立天文台 暦計算室「暦象年表」の PDF 版 `https://eco.mtk.nao.ac.jp/koyomi/cande/pdf/cande{year}.pdf` の「月」の表（毎月 1 ページ）の「正午月齢」の列から、実装者が書き写しました。暦象年表の Web 版（`/cgi-bin/koyomi/cande/moon.cgi` など）には正午月齢の列がなく、毎日の正午月齢が載るのは PDF 版だけです。PDF 版が取れるのは 2021 年と 2024〜2027 年です。

- 年ごとに 1 月と 7 月から、1 日、15 日、朔の前の日（月齢が 29 前後）と朔の次の日（月齢が 0 に戻る日）を選びました。`page` は PDF のページ番号です
- 値は PDF の表のまま（小数第 1 位）で、推測で補った値はありません。PDF の文字の層から読んだ値を、ページの画像と 1 つずつ見比べて確かめました

### 暦Wiki「旧暦2033年問題」（`lunar-2033.json`）

国立天文台 暦計算室「暦Wiki／太陰太陽暦／2033年問題」 https://eco.mtk.nao.ac.jp/koyomi/wiki/C2C0B1A2C2C0CDDBCEF12F2033C7AFCCE4C2EA.html の表から、朔（日本時間の日付）、中気、案 1 の列（2033-07-26〜2034-03-20 の 9 か月）を書き写しました。案 1 は閏 11 月を置く案で、日本カレンダー暦文化振興協会が推奨しています（https://www.rekibunkyo.or.jp/year2033problem.html ）。

## 利用条件

- 国立天文台 暦計算室の資料（暦要項、暦象年表、暦Wiki）：暦計算室の利用規定（https://eco.mtk.nao.ac.jp/koyomi/site/ ）に従います。内容は自由に利用でき、届け出は要りません。出典として「(C) 国立天文台」の表示（またはページへのリンク）が求められています
- 内閣府「国民の祝日」の CSV：内閣府ホームページの利用規約（https://www.cao.go.jp/notice/rule.html 、公共データ利用規約 第1.0版）に従います。出典の記載が要ります

出典：(C) 国立天文台 暦計算室、内閣府「国民の祝日について」

## fixture の形

型は `scripts/yoko-parse.ts` にあります。時刻は日本時間（中央標準時、UT+9h）の `YYYY-MM-DDTHH:mm`、日付は `YYYY-MM-DD` で、出典の表記のままです（分までの値）。

### `yoko/{year}.json`（`YokoFixtureYear`）

- `sekki`：24 個の `{ id, longitude, jst }`（時刻の順）。`id` は `SEKKI_IDS`、`longitude` は太陽黄経（度）
- `zassetsu`：11 個の `{ id, date, jst }`（日付の順）。節分、彼岸の入り（春・秋）、八十八夜、入梅、半夏生、土用の入り（4 つ）、二百十日。黄経で決まる土用の入り（297°・27°・117°・207°）、入梅（80°）、半夏生（100°）だけ `jst` があり、ほかは `null`。暦要項に載らない社日と二百二十日はありません
- `newMoons`：朔の `{ jst }`（12 か 13 個）。上弦・望・下弦は持ちません
- `holidays`：「国民の祝日」の表の `{ date, name, id }`。`name` は表の名称のまま、`id` は `HolidayId`（体育の日は `taiiku-no-hi`）
- `notedHolidays`：表のあとの注記の文で「休日」とされる日付（振替休日、国民の休日、2019 年の法律による休日）。注記は休日の種類を書かないので日付だけです。2019 年の即位の日（5 月 1 日）と即位礼正殿の儀（10 月 22 日）も、暦要項では注記の休日です
- `holidayNotes`：休日を述べる注記の文（そのまま。取り込みを確かめるためで、照合には使いません）

### `cao-holidays.json`（`CaoFixture`）

`{ source, from, to, holidays: { date, name }[] }`。`name` は CSV のまま（振替休日と国民の休日は「休日」、2019 年 5 月 1 日と 10 月 22 日は「休日（祝日扱い）」、2019 年 10 月 14 日は「体育の日（スポーツの日）」）。

### `moon-age-samples.json`

`{ description, fetchedAt, samples: { date, moonAge, source, page }[] }`。`moonAge` は暦象年表の正午月齢（直前の朔から当日の中央標準時 12h までの日数、小数第 1 位）です。

### `lunar-2033.json`

`{ description, source, fetchedAt, plan, months: { newMoon, month, leap, chuki: { id, date }[] }[] }`。`newMoon` はその月の 1 日（朔の日本時間の日付）、`month` と `leap` は案 1 の月、`chuki` は暦Wiki の表の中気（`SEKKI_IDS` の id と日付）です。

## 取り込みのやり直し

取り込みはネットワークに出るので、手で実行します（テストからは呼びません）。依存のパッケージを使わず、Node 24 が型を除いてそのまま実行します。要求は GET だけで、1 つずつ 1.5 秒の間を空けて送ります。

```sh
# 暦要項のすべての年（ALMANAC_VERIFIED_YEAR_RANGE）と内閣府の CSV
node packages/almanac-core/scripts/fetch-fixtures.ts
# 暦要項の指定の年だけ
node packages/almanac-core/scripts/fetch-fixtures.ts 2027
# 内閣府の CSV だけ
node packages/almanac-core/scripts/fetch-fixtures.ts cao
```

コンテナの中で動かすときは `docker compose run --rm -w /workspace api node packages/almanac-core/scripts/fetch-fixtures.ts` です。スクリプトは各年の値を確かめてから（`validateYokoFixtureYear`、`validateCaoFixture`）fixture を書き直します。ページの形が変わって読めないときは、書かずに失敗します。終わったら `pnpm test` を通し、差分を確かめてから commit します。

2026-12-12 の取り込みは、ホストの Node 24 で実行しました。

### 年を足すとき

国立天文台が翌年の暦要項を公開したら（例年 2 月ごろ）、その年を取り込み、`src/contract.ts` の `ALMANAC_VERIFIED_YEAR_RANGE.to` を広げます。内閣府の CSV も取り込み直します。

## 解析のテストの断片

`yoko/snippets/` には、解析の単体テストのための断片を元の文字コード（Shift_JIS）のまま置いています。

- `holidays-2004.html`、`holidays-2019.html`、`holidays-2021.html`、`holidays-2027.html`：暦要項「国民の祝日」の `<head>` と、祝日の表から「日曜表」の見出しまで（2019 年は法律による休日の注記、2021 年は「翌9日」の注記、2027 年は属性の順が違う新しい形）
- `sekki-2004.html`、`phases-2004.html`：暦要項「二十四節気および雑節」「朔弦望」の `<head>` と表
- `cao-syukujitsu.csv`：内閣府の CSV の見出しと 11 行（1955 年、一度きりの祝日、2019 年の休日、2027 年の最後の行）
