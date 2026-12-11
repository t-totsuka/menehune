// 言語とテーマの好みの値と Cookie の名前（design.md の「PreferenceStore」）。サーバ（preferences.ts、
// preference-actions.ts）とクライアント（切り替えの部品）の両方が読むので、サーバ専用の import を持たない
export type ThemePreference = 'system' | 'light' | 'dark';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];
export const LOCALE_COOKIE = 'locale';
export const THEME_COOKIE = 'theme';

export function isThemePreference(value: unknown): value is ThemePreference {
  return THEME_PREFERENCES.some((theme) => theme === value);
}

/** 不正な値と、ないときは「システム設定に合わせる」(8.1) */
export function parseThemePreference(value: string | undefined): ThemePreference {
  return isThemePreference(value) ? value : 'system';
}

/**
 * `<html data-theme>` の値。system のときは付けず、tokens.css の prefers-color-scheme に任せる。
 * サーバが最初の HTML に付けるので、違うテーマが一瞬出ることはない (8.2、8.4)
 */
export function themeAttribute(theme: ThemePreference): 'light' | 'dark' | undefined {
  return theme === 'system' ? undefined : theme;
}
