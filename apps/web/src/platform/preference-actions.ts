'use server';
// 言語とテーマを Cookie に保存する Server Action（design.md の「PreferenceStore」、4.3、8.3）。
// 値が不正なら何も保存せず false を返す。Cookie は 1 年、Path=/、SameSite=Lax。保存できたかを
// クライアントが document.cookie で確かめるので HttpOnly にしない（個人の情報は含まない）。
// HTTPS で届いた要求では Secure を付ける。auth-users の設定の画面も、この 2 つを呼ぶ
import { isLocale, type Locale } from '@menehune/i18n';
import { cookies, headers } from 'next/headers';
import { LOCALE_COOKIE, THEME_COOKIE, isThemePreference, type ThemePreference } from './preference-values';

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

async function savePreference(name: string, value: string): Promise<void> {
  const secure = (await headers()).get('x-forwarded-proto') === 'https';
  (await cookies()).set(name, value, { path: '/', maxAge: ONE_YEAR_SECONDS, sameSite: 'lax', httpOnly: false, secure });
}

export async function setLocale(locale: Locale): Promise<boolean> {
  // 型はクライアントからの値を保証しないので、実行時にも確かめる
  if (!isLocale(locale)) return false;
  await savePreference(LOCALE_COOKIE, locale);
  return true;
}

export async function setTheme(theme: ThemePreference): Promise<boolean> {
  if (!isThemePreference(theme)) return false;
  await savePreference(THEME_COOKIE, theme);
  return true;
}
