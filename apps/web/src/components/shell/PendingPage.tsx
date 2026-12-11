'use client';
// 準備中のページの中身（design.md の「PendingPage」、7.11）。見出しはそのページの画面の題名（モック集の
// screen.{画面ID}.title）。後続の spec は、ルートのページをこの部品から自分の画面に置き換える
import type { MessageKey } from '@menehune/i18n';
import { useT } from '../../platform/i18n-client';

export function PendingPage({ titleKey }: { titleKey: MessageKey }) {
  const t = useT();
  return (
    <>
      <h1>{t(titleKey)}</h1>
      <p>{t('pending.body')}</p>
    </>
  );
}
