// プライバシーポリシーの章立てのデータ（design.md の「AttributionPage / PrivacyPage」、9.2）。章の順と
// 見出しのキーはモック集のプライバシーポリシーの画面と同じ。個人の情報を使い始める spec が、自分の章の
// bodyKey を埋める（文面は辞書に足す）。モック集の例文（screen.privacy.*.body）は確定した文面ではないので
// ここからは参照しない。bodyKey が null の章は、ページが準備中の表示を出す (9.3)
// 060-auth-users（design.md の「PrivacyContent」）：取得する情報、利用の目的、保存の期間と削除、Cookie の
// 4 章に会員の文面 privacy.{id}.body を結び付ける (2.4)。位置情報、第三者への提供、お問い合わせの章は
// 準備中のまま (2.5)。後続の spec は、自分の取得するものを同じキーの文に足す
import type { MessageKey } from '@menehune/i18n';

export interface PrivacySection {
  id: 'collected' | 'purpose' | 'location' | 'sharing' | 'retention' | 'cookies' | 'contact';
  // screen.privacy.{id}
  headingKey: MessageKey;
  // null なら PendingNote を出す
  bodyKey: MessageKey | null;
}

export const PRIVACY_SECTIONS: readonly PrivacySection[] = [
  { id: 'collected', headingKey: 'screen.privacy.collected', bodyKey: 'privacy.collected.body' },
  { id: 'purpose', headingKey: 'screen.privacy.purpose', bodyKey: 'privacy.purpose.body' },
  { id: 'location', headingKey: 'screen.privacy.location', bodyKey: null },
  { id: 'sharing', headingKey: 'screen.privacy.sharing', bodyKey: null },
  { id: 'retention', headingKey: 'screen.privacy.retention', bodyKey: 'privacy.retention.body' },
  { id: 'cookies', headingKey: 'screen.privacy.cookies', bodyKey: 'privacy.cookies.body' },
  { id: 'contact', headingKey: 'screen.privacy.contact', bodyKey: null },
];
