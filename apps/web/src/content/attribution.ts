// 出典表示の章立てのデータ（design.md の「AttributionPage / PrivacyPage」、9.1）。章の順と見出しのキーは
// モック集の出典表示の画面と同じ。外部のデータを使い始める spec が、自分の章の entries を埋める
// （名前と提供元の文言は辞書に足す）。020 では 6 章とも空で、ページは準備中の表示を出す (9.3)。
// 030 で天文の章に astronomy-engine と国立天文台 暦計算室の 2 件と、時刻の精度の注記を足した
// （030 の design.md「AstroEventsPage と出典の章（要約）」、030 の 9.5）。
// 040 で暦の章に暦要項と暦象年表、祝日の章に内閣府の表と、それぞれの注記を足した（040 の design.md
// 「AttributionSections」、040 の 10.3）。URL と利用条件は packages/almanac-core/fixtures/README.md と同じ。
// 050 で星図の章に 6 件と注記を足した（050 の design.md「AttributionSections」、050 の 12.5）
import type { MessageKey } from '@menehune/i18n';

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
  { id: 'map', headingKey: 'screen.attribution.map', entries: [] },
  { id: 'weather', headingKey: 'screen.attribution.weather', entries: [] },
];
