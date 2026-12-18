'use client';
// 「設定」の画面の中身（design.md の「SettingsView」、6.1、6.11、6.12）。会員にだけ描く。区画を、プロフィール、
// 表示、投稿の既定値、お知らせ、アカウントの順に置く（6.1）。見出しは screen.settings.* と notice.label。
// 表示の区画は AppearanceSettings（言語とテーマ。ヘッダーと同じ値、7.1–7.3）。
// プロフィール、投稿の既定値、お知らせの区画は、入力を 1 つのフォームの状態に持つ SettingsForm が描き、
// 表示の区画はそのフォームの中の、プロフィールと投稿の既定値の間に置く（フォームの状態には含めない）。
// アカウントの区画はフォームの外に置き、ログアウトと退会は AccountActions が描く（4.1、10.1）。
// モック集の注記（screen.settings.mock-note）は描かない（6.11）
import type { MeView } from '../../platform/member';
import { useT } from '../../platform/i18n-client';
import type { ThemePreference } from '../../platform/preference-values';
import { AccountActions } from './AccountActions';
import { AppearanceSettings } from './AppearanceSettings';
import { SettingsForm } from './SettingsForm';
import { SETTINGS_SECTION_IDS, SettingsSection } from './SettingsSection';

export interface SettingsViewProps {
  /** 会員（表示名と設定の初期値は SettingsForm が使う） */
  member: MeView;
  /** サーバが Cookie から読んだテーマ */
  theme: ThemePreference;
}

export function SettingsView({ member, theme }: SettingsViewProps) {
  const t = useT();
  const appearance = (
    <SettingsSection id={SETTINGS_SECTION_IDS.appearance} title={t('screen.settings.appearance')}>
      <AppearanceSettings theme={theme} />
    </SettingsSection>
  );
  return (
    <>
      <h1>{t('screen.settings.title')}</h1>
      <SettingsForm member={member} appearance={appearance} />
      <SettingsSection id={SETTINGS_SECTION_IDS.account} title={t('screen.settings.account')}>
        <AccountActions />
      </SettingsSection>
    </>
  );
}
