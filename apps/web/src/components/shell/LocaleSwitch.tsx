'use client';
// 言語の切り替え（design.md の「LocaleSwitch」と「ChoiceHooks」、4.2、4.6、5.4、7.1、7.6、7.7）。使える言語の
// 一覧からボタンを作るので、言語を足しても画面のコードは変わらない。選んだときの保存（Cookie と、会員なら
// 会員の設定）は設定の画面と同じ useLocaleChoice が行う。保存できないときは、その理由の文を出す:
//   - not-saved：Cookie に保存できず、ブラウザの言語の設定のまま（4.6）
//   - not-synced：この端末の言語は切り替えたが、会員の設定に保存できなかった（7.7）
import { LOCALE_LABELS, LOCALES } from '@menehune/i18n';
import { useT } from '../../platform/i18n-client';
import { useLocaleChoice } from '../../platform/locale-choice';
import styles from './SwitchGroup.module.css';
import { SwitchGroup } from './SwitchGroup';

const NOTICE_KEYS = { 'not-saved': 'toggle.lang.not-saved', 'not-synced': 'toggle.lang.not-synced' } as const;

export function LocaleSwitch({ isMember }: { isMember: boolean }) {
  const t = useT();
  const { current, choose, notice } = useLocaleChoice({ isMember: isMember });

  return (
    <SwitchGroup
      label={t('toggle.lang.label')}
      options={LOCALES.map((locale) => ({ value: locale, label: LOCALE_LABELS[locale], lang: locale }))}
      selected={current}
      onChoose={(locale) => void choose(locale)}
    >
      {/* 読み上げに知らせるため、領域は最初から置き、文だけを入れ替える */}
      <p className={styles.notice} role="status">
        {notice === null ? '' : t(NOTICE_KEYS[notice])}
      </p>
    </SwitchGroup>
  );
}
