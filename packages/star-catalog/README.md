# @menehune/star-catalog

星図（050-star-chart）が描く恒星、星座線、星座の名前の位置のデータと、その型を持つ。データは公開の元のデータ（`sources/`）から前処理のスクリプトで作り、作り直せるようにする（要件 12.1〜12.4）。ほかのワークスペースのパッケージと `apps/*` には依存しない。`src/` は Web の束に入るので、Node 固有のモジュールとグローバルを使わない（ESLint の規則）。`scripts/` とテストは Node で動く。

## 入口

| 入口 | 使う所 | 中身 |
|---|---|---|
| `@menehune/star-catalog` | Web（`apps/web`） | 契約の型と定数（`src/contract.ts`）と、星表の読み込み `loadStarCatalog`（`src/index.ts`） |

型と定数：`UnitVector`、`CatalogStar`、`ConstellationId`、`CatalogConstellation`、`StarCatalog`、`MagnitudeLimit` と、`MAGNITUDE_LIMITS`（4、5、6.5）、`DEFAULT_MAGNITUDE_LIMIT`（5）、`NAMED_STAR_VMAG_BELOW`（1.5）、`POLARIS_HR`（424）、`NAMED_STAR_HRS`（名前を付ける 23 個の恒星。辞書のキー `star.hr{hr}` の正本）。

## 元のデータ（`sources/`）

取得のスクリプトが書く。手で直さない。

| ファイル | 中身 | 取得元 | 取得日 |
|---|---|---|---|
| `ybsc5.gz` | Yale Bright Star Catalogue, 5th Revised Ed.（BSC5）。197 バイトの固定長 × 9,110 行 | Harvard CfA TDC のミラー `http://tdc-www.harvard.edu/catalogs/ybsc5.gz` | 2026-12-13 |
| `bsc5.readme` | BSC5 の ReadMe（列の定義） | `http://tdc-www.harvard.edu/catalogs/bsc5.readme` | 2026-12-13 |
| `constellations.lines.json` | d3-celestial の星座線（FeatureCollection、89 件の MultiLineString） | `https://github.com/ofrohn/d3-celestial` の `data/`（コミット `7e720a3de062059d4c5400a379146a601d9010e0`） | 2026-12-13 |
| `constellations.json` | d3-celestial の星座（89 件の Point。名前を置く位置と IAU 名だけを使う） | 同上 | 2026-12-13 |
| `LICENSE.d3-celestial` | d3-celestial の LICENSE（BSD-3-Clause） | 同上の `LICENSE` | 2026-12-13 |

CDS の配布（VizieR の V/50）は 2026-12 の時点で 404 なので、TDC のミラーから取る。TDC は HTTPS に応じないので HTTP で取る。d3-celestial は、同じデータを取り直せるようにコミットを固定している（`scripts/fetch-sources.ts` の `D3_CELESTIAL_COMMIT`）。

### 利用条件と出典の表示

- **BSC5**：明示のライセンスや「パブリックドメイン」の記載は見つからない。配布元（VizieR）は原典の引用と謝辞を求めるので、出典表示に「Hoffleit, D. & Warren Jr., W. H. (1991), The Bright Star Catalogue, 5th Revised Ed., Yale University Observatory」と配布元（Harvard CfA TDC）を出す
- **d3-celestial**：BSD-3-Clause。出典表示にデータの名前と著作権の行「Copyright (c) 2015, Olaf Frohn」を出し、LICENSE を `sources/` に残す。星座線は d3-celestial の作者が整えた線なので、そのことも出典の注記に書く
- **使わないデータ**：継承の義務のあるライセンス（CC BY-SA など）のデータは使わない（要件 12.6）。具体的には、d3-celestial の `constellations.json` の `ja`（Wikipedia 由来）、`starnames.json`（Stellarium の skyculture 由来。文化ごとに CC BY-SA などがある）、d3-celestial の `stars.*.json`（加工の過程が不明）を読まない。星座と恒星の名前は、日英の辞書（`packages/i18n/messages/`）に書く（和名は国立天文台 暦計算室の星座の一覧と慣用の表記、英名は IAU の名前と IAU WGSN の名前）

### データを足すときの手順

1. 足すデータのライセンスと、配布元が求める出典の記載を確かめる。継承の義務（CC BY-SA など）や表示の義務があれば、出典表示のページ（`apps/web/src/content/attribution.ts` と辞書の `attribution.star-chart.*`）に反映してから公開する。継承の義務のあるデータは、星表を含む束のライセンスに影響するので原則として使わない
2. `scripts/fetch-sources.ts` の `SOURCE_FILES` に取得元を足し（GitHub などは版かコミットを固定する）、このファイルの表に取得日と利用条件を足す
3. 取得と前処理をやり直し（下）、テストを通す

## 取得と前処理の手順

ネットワークを使うのは取得のスクリプトだけで、前処理とテストは `sources/` だけを読む（要件 12.4）。コマンドはリポジトリのルートで、コンテナの中で実行する。

```bash
# 1. 元のデータを取り直す（sources/ を上書きする）。取り直したら上の表の取得日を直す
docker compose run --rm -w /workspace api node packages/star-catalog/scripts/fetch-sources.ts
# 2. sources/ から data/ を作り直す（data/stars.json と data/constellations.json を上書きする）
docker compose run --rm -w /workspace api node packages/star-catalog/scripts/build-catalog.ts
# 3. sources/ の形と、data/ が sources/ から作った結果とバイト単位で一致することを確かめる
docker compose run --rm -w /workspace api pnpm vitest run --project unit packages/star-catalog
```

`data/` は手で直さない。`scripts/catalog-builder.test.ts` が `sources/` から作り直した結果と比べ、違えば失敗する（要件 12.3）。

## 星表のデータ（`data/`）

前処理（`scripts/build-catalog.ts`。読み方は `scripts/parse-bsc.ts`、組み立ては `scripts/catalog-builder.ts`）が書く。

| ファイル | 中身 |
|---|---|
| `stars.json` | BSC5 の位置のある恒星 9,096 個（位置のない 14 行は捨てる）のうち、V 等級 6.5 以下の 8,404 個（最も暗い限界等級 6.5 で星表のすべてを描くよう、それより暗い 692 個を除く。要件 6.2）。1 行に 1 個の `[hr, x, y, z, vmag, named]`。`x, y, z` は J2000 の赤道座標の単位ベクトル（x は春分点、z は天の北極）、`named` は V 等級 < 1.5 か北極星（HR 424）なら 1。V 等級の昇順（同じ等級は HR の昇順） |
| `constellations.json` | 88 星座。1 行に 1 件の `{ id, segments, labelAnchors }`。`id` は IAU の略号の小文字、`segments` は単位ベクトルの 2 点の線分、`labelAnchors` は名前を置く位置（蛇座は Caput と Cauda の 2 つ）。ID の順 |

- BSC5 は J2000 の列（76〜90 桁）だけを読み、B1900 の列は読まない
- 数値は小数 6 桁に丸める（1e-6 rad ≒ 0.2″）。並び、丸め、キーの順を固定し、同じ `sources/` から同じバイト列を作る
- 名前を付ける恒星の集合は、契約の `NAMED_STAR_HRS` とテストで照らす。合わなければ読み方を確かめ、BSC5 の値が正しければ契約と辞書の `star.*` を直す
