'use client';
// テーマの切り替え（design.md の「ThemeSwitch」と「ChoiceHooks」、7.2、8.1、8.3）。押したときの振る舞い
// （すぐに切り替え、その端末だけに保存、サーバから届いた値に合わせる）は、設定の画面と同じ useThemeChoice が行う
import { useT } from '../../platform/i18n-client';
import { THEME_PREFERENCES, type ThemePreference } from '../../platform/preference-values';
import { useThemeChoice } from '../../platform/theme-choice';
import { SwitchGroup } from './SwitchGroup';

const LABEL_KEYS = { system: 'toggle.theme.system', light: 'toggle.theme.light', dark: 'toggle.theme.dark' } as const;

export function ThemeSwitch({ initial }: { initial: ThemePreference }) {
  const t = useT();
  const { selected, choose } = useThemeChoice(initial);

  return (
    <SwitchGroup
      label={t('toggle.theme.label')}
      options={THEME_PREFERENCES.map((theme) => ({ value: theme, label: t(LABEL_KEYS[theme]) }))}
      selected={selected}
      onChoose={choose}
    />
  );
}
