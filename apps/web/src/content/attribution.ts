// 出典表示の章立てのデータ（design.md の「AttributionPage / PrivacyPage」、9.1）。章の順と見出しのキーは
// モック集の出典表示の画面と同じ。外部のデータを使い始める spec が、自分の章の entries を埋める
// （名前と提供元の文言は辞書に足す）。020 では 6 章とも空で、ページは準備中の表示を出す (9.3)。
// 030 で天文の章に astronomy-engine と国立天文台 暦計算室の 2 件と、時刻の精度の注記を足した
// （030 の design.md「AstroEventsPage と出典の章（要約）」、030 の 9.5）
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
  { id: 'almanac', headingKey: 'screen.attribution.almanac', entries: [] },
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
  { id: 'holidays', headingKey: 'screen.attribution.holidays', entries: [] },
  { id: 'star-chart', headingKey: 'screen.attribution.star-chart', entries: [] },
  { id: 'map', headingKey: 'screen.attribution.map', entries: [] },
  { id: 'weather', headingKey: 'screen.attribution.weather', entries: [] },
];
