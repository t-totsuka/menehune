'use client';
// 取得の失敗の警告（design.md「LoadError」）(11.1)。一覧や部品の場所に、渡された文言のキーの文を
// 読み上げられる警告（role="alert"）として出す。見た目はモック集の mk-event-list__error
import type { MessageKey } from '@menehune/i18n';
import { useT } from '../../platform/i18n-client';
import styles from './EventItem.module.css';

export function LoadError({ messageKey }: { readonly messageKey: MessageKey }) {
  const t = useT();
  return (
    <p className={styles.error} role="alert">
      {t(messageKey)}
    </p>
  );
}
