'use client';
// 言語の切り替え（design.md の「LocaleSwitch」、4.2、4.6、5.4）。使える言語の一覧からボタンを作るので、
// 言語を足しても画面のコードは変わらない。選ぶと Server Action で Cookie に保存する。Next.js は、
// Cookie を書いた Server Action の応答で、いまのページを URL を変えずに描き直す (4.2)。
// 保存できないとき（4.6）は、選んだ言語の表示を残さず、ブラウザの言語の設定のまま、保存できない旨を出す:
//   - ブラウザが Cookie を書けない：Server Action を呼ばない（選んだ言語で描き直されない）
//   - 応答の Cookie が残らなかった・呼び出しが失敗した：Cookie どおりの言語に描き戻す
import { LOCALE_LABELS, LOCALES, type Locale } from '@menehune/i18n';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useLocale, useT } from '../../platform/i18n-client';
import { setLocale } from '../../platform/preference-actions';
import { LOCALE_COOKIE } from '../../platform/preference-values';
import styles from './SwitchGroup.module.css';
import { SwitchGroup } from './SwitchGroup';

const PROBE_COOKIE = `${LOCALE_COOKIE}-probe`;

/** ブラウザが Cookie を書けるか。試しに書いて、すぐに消す */
function canWriteCookies(): boolean {
  if (!navigator.cookieEnabled) return false;
  document.cookie = `${PROBE_COOKIE}=1; path=/; SameSite=Lax`;
  const written = document.cookie.split(';').some((pair) => pair.trim() === `${PROBE_COOKIE}=1`);
  document.cookie = `${PROBE_COOKIE}=; path=/; max-age=0`;
  return written;
}

/** ブラウザに、選んだ言語の Cookie が残ったか（以前の Cookie が残っていても、違う値なら残っていない） */
function isLocaleSaved(locale: Locale): boolean {
  return document.cookie.split(';').some((pair) => pair.trim() === `${LOCALE_COOKIE}=${locale}`);
}

export function LocaleSwitch() {
  const t = useT();
  const current = useLocale();
  const router = useRouter();
  const [notSaved, setNotSaved] = useState(false);

  async function choose(locale: Locale) {
    if (locale === current) return;
    if (!canWriteCookies()) {
      setNotSaved(true);
      return;
    }
    let accepted = false;
    try {
      accepted = await setLocale(locale);
    } catch {
      // 通信の失敗などは、保存できなかったときと同じに扱う（エラーの画面にしない）
    }
    if (accepted && isLocaleSaved(locale)) {
      // ページは Server Action の応答で、選んだ言語に描き直されている
      setNotSaved(false);
      return;
    }
    setNotSaved(true);
    // 応答で選んだ言語に描き直されていても、ブラウザの Cookie どおり（保存前の言語）に描き戻す
    router.refresh();
  }

  return (
    <SwitchGroup
      label={t('toggle.lang.label')}
      options={LOCALES.map((locale) => ({ value: locale, label: LOCALE_LABELS[locale], lang: locale }))}
      selected={current}
      onChoose={(locale) => void choose(locale)}
    >
      {/* 読み上げに知らせるため、領域は最初から置き、文だけを入れ替える */}
      <p className={styles.notice} role="status">
        {notSaved ? t('toggle.lang.not-saved') : ''}
      </p>
    </SwitchGroup>
  );
}
