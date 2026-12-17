'use client';
// 「設定」の画面の中身（design.md の「SettingsView」、6.1、6.11、6.12）。会員にだけ描く。区画を、プロフィール、
// 表示、投稿の既定値、お知らせ、アカウントの順に置く（6.1）。見出しは screen.settings.* と notice.label。
// 表示の区画は AppearanceSettings（言語とテーマ。ヘッダーと同じ値、7.1–7.3）。
// プロフィール、投稿の既定値、お知らせの区画の入力と保存は SettingsForm、アカウントの区画のログアウトと
// 退会は AccountActions が入れる（tasks.md の 4.4、4.5）。モック集の注記（screen.settings.mock-note）は描かない（6.11）
import type { MeView } from '../../platform/member';
import { useT } from '../../platform/i18n-client';
import type { ThemePreference } from '../../platform/preference-values';
import { AppearanceSettings } from './AppearanceSettings';
import { SettingsSection } from './SettingsSection';

export interface SettingsViewProps {
  /** 会員（表示名と設定の初期値は SettingsForm が使う） */
  member: MeView;
  /** サーバが Cookie から読んだテーマ */
  theme: ThemePreference;
}

/** 区画の見出しの id（モック集と同じ名前） */
const SETTINGS_SECTION_IDS = {
  profile: 'settings-profile',
  appearance: 'settings-appearance',
  postDefaults: 'settings-post-defaults',
  notices: 'settings-notices',
  account: 'settings-account',
} as const;

export function SettingsView({ theme }: SettingsViewProps) {
  const t = useT();
  return (
    <>
      <h1>{t('screen.settings.title')}</h1>
      <SettingsSection id={SETTINGS_SECTION_IDS.profile} title={t('screen.settings.profile')} />
      <SettingsSection id={SETTINGS_SECTION_IDS.appearance} title={t('screen.settings.appearance')}>
        <AppearanceSettings theme={theme} />
      </SettingsSection>
      <SettingsSection id={SETTINGS_SECTION_IDS.postDefaults} title={t('screen.settings.post-defaults')} />
      <SettingsSection id={SETTINGS_SECTION_IDS.notices} title={t('notice.label')} />
      <SettingsSection id={SETTINGS_SECTION_IDS.account} title={t('screen.settings.account')} />
    </>
  );
}
