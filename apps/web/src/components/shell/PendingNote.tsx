'use client';
// 章の文面がまだ確定していないことの表示（design.md の「PendingNote」、9.3）。章の見出しの下に置く
import { useT } from '../../platform/i18n-client';

export function PendingNote() {
  const t = useT();
  return <p className="text-muted">{t('pending.section')}</p>;
}
