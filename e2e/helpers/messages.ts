// E2E で画面の文言を確かめるための辞書（packages/i18n/messages の JSON をそのまま読む）。
// 文言をテストに書き写さず、辞書の値と照らし合わせる
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Messages = Readonly<Record<string, string>>;

function load(locale: 'ja' | 'en'): Messages {
  const url = new URL(`../../packages/i18n/messages/${locale}.json`, import.meta.url);
  return JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) as Messages;
}

const dictionaries = { ja: load('ja'), en: load('en') };

// 辞書の値を返す。キーがなければテストを失敗させる（キーの書き間違いで、空の文字と照らし合わせないため）
export function msg(key: string, locale: 'ja' | 'en' = 'ja'): string {
  const value = dictionaries[locale][key];
  if (value === undefined) throw new Error(`unknown message key: ${key}`);
  return value;
}
