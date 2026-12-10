// 言語とテーマの好みの読み取り（design.md の「PreferenceStore」）。サーバの描画の中で、
// Cookie と Accept-Language から決める。保存の Server Action は preference-actions.ts（4.6）
import { negotiateLocale, type Locale } from '@menehune/i18n';
import { cookies, headers } from 'next/headers';

export type ThemePreference = 'system' | 'light' | 'dark';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];
export const LOCALE_COOKIE = 'locale';
export const THEME_COOKIE = 'theme';

/** Cookie の言語、なければ Accept-Language の q の順、なければ ja (4.1、4.3) */
export async function getLocale(): Promise<Locale> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  return negotiateLocale({ cookie: cookieStore.get(LOCALE_COOKIE)?.value, acceptLanguage: headerList.get('accept-language') });
}

/** Cookie のテーマ。ないときと不正な値は「システム設定に合わせる」(8.1) */
export async function getThemePreference(): Promise<ThemePreference> {
  return parseThemePreference((await cookies()).get(THEME_COOKIE)?.value);
}

export function parseThemePreference(value: string | undefined): ThemePreference {
  return THEME_PREFERENCES.find((theme) => theme === value) ?? 'system';
}

/**
 * `<html data-theme>` の値。system のときは付けず、tokens.css の prefers-color-scheme に任せる。
 * サーバが最初の HTML に付けるので、違うテーマが一瞬出ることはない (8.2、8.4)
 */
export function themeAttribute(theme: ThemePreference): 'light' | 'dark' | undefined {
  return theme === 'system' ? undefined : theme;
}
