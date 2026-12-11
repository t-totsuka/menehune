// 言語とテーマの好みの読み取り（design.md の「PreferenceStore」）。サーバの描画の中で、
// Cookie と Accept-Language から決める。保存の Server Action は preference-actions.ts
import { negotiateLocale, type Locale } from '@menehune/i18n';
import { cookies, headers } from 'next/headers';
import { LOCALE_COOKIE, THEME_COOKIE, parseThemePreference, type ThemePreference } from './preference-values';

export { LOCALE_COOKIE, THEME_COOKIE, THEME_PREFERENCES, parseThemePreference, themeAttribute, type ThemePreference } from './preference-values';

/** Cookie の言語、なければ Accept-Language の q の順、なければ ja (4.1、4.3) */
export async function getLocale(): Promise<Locale> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  return negotiateLocale({ cookie: cookieStore.get(LOCALE_COOKIE)?.value, acceptLanguage: headerList.get('accept-language') });
}

/** Cookie のテーマ。ないときと不正な値は「システム設定に合わせる」(8.1) */
export async function getThemePreference(): Promise<ThemePreference> {
  return parseThemePreference((await cookies()).get(THEME_COOKIE)?.value);
}
