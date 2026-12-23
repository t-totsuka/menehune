// 出典表示の章立てのデータ（design.md の「AttributionPage / PrivacyPage」、9.1）。章の順と見出しのキーは
// モック集の出典表示の画面と同じ。外部のデータを使い始める spec が、自分の章の entries を埋める
// （名前と提供元の文言は辞書に足す）。020 では 6 章とも空で、ページは準備中の表示を出す (9.3)。
// 030 で天文の章に astronomy-engine と国立天文台 暦計算室の 2 件と、時刻の精度の注記を足した
// （030 の design.md「AstroEventsPage と出典の章（要約）」、030 の 9.5）。
// 040 で暦の章に暦要項と暦象年表、祝日の章に内閣府の表と、それぞれの注記を足した（040 の design.md
// 「AttributionSections」、040 の 10.3）。URL と利用条件は packages/almanac-core/fixtures/README.md と同じ。
// 050 で星図の章に 6 件と注記を足した（050 の design.md「AttributionSections」、050 の 12.5）
// 080 で地図の章に 4 件と区域のデータの版と注記を、天気の章に Open-Meteo と注記を足した（080 の 12.1, 12.2,
// 11.2）。利用条件は 080 の research.md。区域のデータの版は @menehune/shared の GEO_DATASET_VERSIONS から読む
import type { MessageArgs, MessageKey } from '@menehune/i18n';
import { GEO_DATASET_VERSIONS } from '@menehune/shared';

export interface AttributionEntry {
  nameKey: MessageKey;
  providerKey: MessageKey;
  // ライセンスの名前（例：'CC BY 4.0'）。訳さない固有の名前
  license: string;
  // 提供元へのリンク
  url: string;
}

export interface AttributionSection {
  id: 'almanac' | 'astronomy' | 'holidays' | 'star-chart' | 'map' | 'weather';
  // screen.attribution.{id}
  headingKey: MessageKey;
  // 空なら PendingNote を出す
  entries: readonly AttributionEntry[];
  // 項目のあとに出す、引数つきの 1 行（任意。080 の 11.2 で、取り込んでいる区域のデータの版を出すために足した）
  versionNote?: { key: MessageKey; args: MessageArgs };
  // 章の末尾に出す注記（任意。030 の 9.5 で足した）
  noteKey?: MessageKey;
}

export const ATTRIBUTION_SECTIONS: readonly AttributionSection[] = [
  {
    id: 'almanac',
    headingKey: 'screen.attribution.almanac',
    entries: [
      // 照合に使った資料。暦計算室の利用規定で自由に利用でき、「(C) 国立天文台」の表示を求める (040 の 10.3)
      {
        nameKey: 'attribution.almanac.yoko.name',
        providerKey: 'attribution.almanac.yoko.provider',
        license: '(C) 国立天文台',
        url: 'https://eco.mtk.nao.ac.jp/koyomi/yoko/',
      },
      {
        nameKey: 'attribution.almanac.nenpyo.name',
        providerKey: 'attribution.almanac.nenpyo.provider',
        license: '(C) 国立天文台',
        url: 'https://eco.mtk.nao.ac.jp/koyomi/cande/',
      },
    ],
    // 日本時間の基準と、旧暦 2033 年問題の扱い（閏 11 月の案）の 2 文
    noteKey: 'attribution.almanac.note',
  },
  {
    id: 'astronomy',
    headingKey: 'screen.attribution.astronomy',
    entries: [
      // 計算の基盤 (030 の 9.5)
      {
        nameKey: 'attribution.astronomy.engine.name',
        providerKey: 'attribution.astronomy.engine.provider',
        license: 'MIT',
        url: 'https://github.com/cosinekitty/astronomy',
      },
      // 照合に使った資料。利用条件は自由な利用で、「(C) 国立天文台」の表示を求める (030 の research.md)
      {
        nameKey: 'attribution.astronomy.naoj.name',
        providerKey: 'attribution.astronomy.naoj.provider',
        license: '(C) 国立天文台',
        url: 'https://eco.mtk.nao.ac.jp/koyomi/',
      },
    ],
    noteKey: 'attribution.astronomy.accuracy',
  },
  {
    id: 'holidays',
    headingKey: 'screen.attribution.holidays',
    entries: [
      // 照合に使った表。内閣府ホームページの利用規約（公共データ利用規約 第1.0版）で、出典の記載を求める (040 の 10.3)
      {
        nameKey: 'attribution.holidays.cao.name',
        providerKey: 'attribution.holidays.cao.provider',
        license: '公共データ利用規約 第1.0版',
        url: 'https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html',
      },
    ],
    // 祝日は祝日法の規則から求め、この表と照らし合わせている
    noteKey: 'attribution.holidays.note',
  },
  {
    id: 'star-chart',
    headingKey: 'screen.attribution.star-chart',
    // 050 の 12.5。継承の義務のあるライセンス（CC BY-SA など）のデータは使わない (12.6)。
    // 取得の元と利用条件は packages/star-catalog/README.md と packages/astro-core/README.md
    entries: [
      // 恒星の位置と等級。出典の引用を求める
      {
        nameKey: 'attribution.star-chart.bsc.name',
        providerKey: 'attribution.star-chart.bsc.provider',
        license: 'Citation: Hoffleit & Warren (1991)',
        url: 'http://tdc-www.harvard.edu/catalogs/bsc5.html',
      },
      // 星座線と星座の名前の位置（コミット 7e720a3 に固定）
      {
        nameKey: 'attribution.star-chart.d3-celestial.name',
        providerKey: 'attribution.star-chart.d3-celestial.provider',
        license: 'BSD-3-Clause, Copyright (c) 2015, Olaf Frohn',
        url: 'https://github.com/ofrohn/d3-celestial',
      },
      // 恒星の英語の名前（IAU-CSN.txt）
      {
        nameKey: 'attribution.star-chart.iau-wgsn.name',
        providerKey: 'attribution.star-chart.iau-wgsn.provider',
        license: 'IAU',
        url: 'https://www.pas.rochester.edu/~emamajek/WGSN/',
      },
      // 星座の和名。自由に利用でき、「(C) 国立天文台」の表示を求める
      {
        nameKey: 'attribution.star-chart.naoj-constellations.name',
        providerKey: 'attribution.star-chart.naoj-constellations.provider',
        license: '(C) 国立天文台',
        url: 'https://eco.mtk.nao.ac.jp/koyomi/faq/constellations.html',
      },
      // 47 地点の緯度経度（読み取って加工した旨は注記に書く）
      {
        nameKey: 'attribution.star-chart.gsi.name',
        providerKey: 'attribution.star-chart.gsi.provider',
        license: '公共データ利用規約 第1.0版',
        url: 'https://maps.gsi.go.jp/',
      },
      // 太陽、月、惑星の位置の照合に使った資料
      {
        nameKey: 'attribution.star-chart.horizons.name',
        providerKey: 'attribution.star-chart.horizons.provider',
        license: 'NASA/JPL',
        url: 'https://ssd.jpl.nasa.gov/horizons/',
      },
    ],
    // 天体の位置の計算、星座線、47 地点の加工、恒星の和名の表記
    noteKey: 'attribution.star-chart.note',
  },
  {
    id: 'map',
    headingKey: 'screen.attribution.map',
    // 080 の 12.1。地図の画像、市区町村と都道府県の区域、国の区域、国外の時刻帯
    entries: [
      // 標準地図。申請は要らず、「地理院タイル」と一覧のページへのリンクを表示する
      {
        nameKey: 'attribution.map.gsi.name',
        providerKey: 'attribution.map.gsi.provider',
        license: '公共データ利用規約 第1.0版',
        url: 'https://maps.gsi.go.jp/development/ichiran.html',
      },
      // 行政区域データ。出典と加工した旨の表示を求める（加工の旨は注記に書く）。ページの URL は版ごと
      {
        nameKey: 'attribution.map.n03.name',
        providerKey: 'attribution.map.n03.provider',
        license: 'CC BY 4.0',
        url: `https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-${GEO_DATASET_VERSIONS.n03.version}.html`,
      },
      // 国の境界（admin-0、日本の視点の版）
      {
        nameKey: 'attribution.map.natural-earth.name',
        providerKey: 'attribution.map.natural-earth.provider',
        license: 'Public domain',
        url: 'https://www.naturalearthdata.com/',
      },
      // 国外の時刻帯の境界。geo-tz（MIT）が同梱するデータ
      {
        nameKey: 'attribution.map.timezone.name',
        providerKey: 'attribution.map.timezone.provider',
        license: 'ODbL 1.0',
        url: 'https://github.com/evansiroky/timezone-boundary-builder',
      },
    ],
    // 取り込んでいる区域のデータの版（11.2）。基準の日付は ISO の書式のまま出す
    versionNote: {
      key: 'attribution.map.dataset-version',
      args: {
        n03Version: GEO_DATASET_VERSIONS.n03.version,
        n03BaseDate: GEO_DATASET_VERSIONS.n03.baseDate,
        naturalEarthVersion: GEO_DATASET_VERSIONS.naturalEarth.version,
      },
    },
    // 行政区域データの加工の旨、国と時刻帯のデータのライセンス、地理院タイルの小縮尺の追加の出典
    noteKey: 'attribution.map.note',
  },
  {
    id: 'weather',
    headingKey: 'screen.attribution.weather',
    // 080 の 12.2。非商用の無料枠は API キーなし
    entries: [
      {
        nameKey: 'attribution.weather.open-meteo.name',
        providerKey: 'attribution.weather.open-meteo.provider',
        license: 'CC BY 4.0',
        url: 'https://open-meteo.com/',
      },
    ],
    // 公開位置のまわりの値を取り、丸める前の地点は送らないこと
    noteKey: 'attribution.weather.note',
  },
];
