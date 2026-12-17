'use client';
// 設定の画面の表示の区画の中身（design.md の「AppearanceSettings」、7.1–7.3、7.7）。言語とテーマのラジオの
// グループを、モック集の screens/settings.html と同じ fieldset と legend で描く。選んだときの振る舞いは、ヘッダーの
// 切り替えと同じ useLocaleChoice と useThemeChoice が行うので、保存のボタンを待たずにすぐ切り替わり、
// ヘッダーと同じ値を出す（7.3）。言語は会員の設定にも保存し（7.1）、テーマはその端末だけに覚える（7.2）
import { LOCALE_LABELS, LOCALES } from '@menehune/i18n';
import { useId } from 'react';
import { useT } from '../../platform/i18n-client';
import { useLocaleChoice } from '../../platform/locale-choice';
import { THEME_PREFERENCES, type ThemePreference } from '../../platform/preference-values';
import { useThemeChoice } from '../../platform/theme-choice';
import styles from './AppearanceSettings.module.css';

const THEME_LABEL_KEYS = { system: 'toggle.theme.system', light: 'toggle.theme.light', dark: 'toggle.theme.dark' } as const;
const NOTICE_KEYS = { 'not-saved': 'toggle.lang.not-saved', 'not-synced': 'toggle.lang.not-synced' } as const;

export interface AppearanceSettingsProps {
  /** サーバが Cookie から読んだテーマ（ヘッダーのテーマの切り替えと同じ値） */
  theme: ThemePreference;
}

export function AppearanceSettings({ theme }: AppearanceSettingsProps) {
  const t = useT();
  const id = useId();
  const locale = useLocaleChoice({ isMember: true });
  const themeChoice = useThemeChoice(theme);

  return (
    <>
      <p className="field-hint">{t('screen.settings.appearance-hint')}</p>
      <fieldset className={styles.choices}>
        <legend>{t('screen.settings.lang')}</legend>
        {LOCALES.map((value) => (
          <div className={styles.check} key={value}>
            <input
              type="radio"
              id={`${id}-lang-${value}`}
              name={`${id}-lang`}
              value={value}
              checked={locale.current === value}
              onChange={() => void locale.choose(value)}
            />
            <label htmlFor={`${id}-lang-${value}`} lang={value}>
              {LOCALE_LABELS[value]}
            </label>
          </div>
        ))}
      </fieldset>
      {/* 読み上げに知らせるため、領域は最初から置き、文だけを入れ替える（ヘッダーの切り替えと同じ） */}
      <p className={styles.notice} role="status">
        {locale.notice === null ? '' : t(NOTICE_KEYS[locale.notice])}
      </p>
      <fieldset className={styles.choices}>
        <legend>{t('screen.settings.theme')}</legend>
        {THEME_PREFERENCES.map((value) => (
          <div className={styles.check} key={value}>
            <input
              type="radio"
              id={`${id}-theme-${value}`}
              name={`${id}-theme`}
              value={value}
              checked={themeChoice.selected === value}
              onChange={() => themeChoice.choose(value)}
            />
            <label htmlFor={`${id}-theme-${value}`}>{t(THEME_LABEL_KEYS[value])}</label>
          </div>
        ))}
      </fieldset>
    </>
  );
}
