// 設定の画面の 1 つの区画（design.md の「SettingsView」、6.1）。モック集の screens/settings.html と同じく、
// h2 の見出しを aria-labelledby で区画の名前にする（読み上げでは見出しの名前の region になる）
import type { ReactNode } from 'react';

export interface SettingsSectionProps {
  /** 見出しの id（ページの中で重ならない値） */
  id: string;
  title: string;
  children?: ReactNode;
}

export function SettingsSection({ id, title, children }: SettingsSectionProps) {
  return (
    <section className="l-stack" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

/** 区画の見出しの id（モック集と同じ名前）。SettingsView と SettingsForm が使う */
export const SETTINGS_SECTION_IDS = {
  profile: 'settings-profile',
  appearance: 'settings-appearance',
  postDefaults: 'settings-post-defaults',
  notices: 'settings-notices',
  account: 'settings-account',
} as const;
