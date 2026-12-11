// 出典表示の章立てのデータ（design.md の「AttributionPage / PrivacyPage」、9.1）。章の順と見出しのキーは
// モック集の出典表示の画面と同じ。外部のデータを使い始める spec が、自分の章の entries を埋める
// （名前と提供元の文言は辞書に足す）。本 spec では 6 章とも空で、ページは準備中の表示を出す (9.3)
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
}

export const ATTRIBUTION_SECTIONS: readonly AttributionSection[] = [
  { id: 'almanac', headingKey: 'screen.attribution.almanac', entries: [] },
  { id: 'astronomy', headingKey: 'screen.attribution.astronomy', entries: [] },
  { id: 'holidays', headingKey: 'screen.attribution.holidays', entries: [] },
  { id: 'star-chart', headingKey: 'screen.attribution.star-chart', entries: [] },
  { id: 'map', headingKey: 'screen.attribution.map', entries: [] },
  { id: 'weather', headingKey: 'screen.attribution.weather', entries: [] },
];
