// プライバシーポリシーの章立てのデータ（design.md の「AttributionPage / PrivacyPage」、9.2）。章の順と
// 見出しのキーはモック集のプライバシーポリシーの画面と同じ。個人の情報を使い始める spec が、自分の章の
// bodyKey を埋める（文面は辞書に足す）。モック集の例文（screen.privacy.*.body）は確定した文面ではないので
// ここからは参照しない。本 spec では 7 章とも null で、ページは準備中の表示を出す (9.3)
import type { MessageKey } from '@menehune/i18n';

export interface PrivacySection {
  id: 'collected' | 'purpose' | 'location' | 'sharing' | 'retention' | 'cookies' | 'contact';
  // screen.privacy.{id}
  headingKey: MessageKey;
  // null なら PendingNote を出す
  bodyKey: MessageKey | null;
}

export const PRIVACY_SECTIONS: readonly PrivacySection[] = [
  { id: 'collected', headingKey: 'screen.privacy.collected', bodyKey: null },
  { id: 'purpose', headingKey: 'screen.privacy.purpose', bodyKey: null },
  { id: 'location', headingKey: 'screen.privacy.location', bodyKey: null },
  { id: 'sharing', headingKey: 'screen.privacy.sharing', bodyKey: null },
  { id: 'retention', headingKey: 'screen.privacy.retention', bodyKey: null },
  { id: 'cookies', headingKey: 'screen.privacy.cookies', bodyKey: null },
  { id: 'contact', headingKey: 'screen.privacy.contact', bodyKey: null },
];
