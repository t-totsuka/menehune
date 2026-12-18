'use server';
// 言語とテーマを Cookie に保存する Server Action（design.md の「PreferenceStore」、4.3、8.3）。
// 値が不正なら何も保存せず false を返す。Cookie の属性は preference-cookie.ts（ログインの完了の
// Route Handler と同じ）。auth-users の設定の画面も、この 2 つを呼ぶ
import { isLocale, type Locale } from '@menehune/i18n';
import { cookies, headers } from 'next/headers';
import { preferenceCookieOptions } from './preference-cookie';
import { LOCALE_COOKIE, THEME_COOKIE, isThemePreference, type ThemePreference } from './preference-values';

async function savePreference(name: string, value: string): Promise<void> {
  (await cookies()).set(name, value, preferenceCookieOptions(await headers()));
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
