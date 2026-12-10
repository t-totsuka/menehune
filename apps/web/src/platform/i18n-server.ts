// サーバの部品の文言と日付（design.md の「I18nWeb」）。言語は要求ごとに preferences.ts で決める
import { createTranslator, formatDate, loadMessages, type Messages, type Translator } from '@menehune/i18n';
import type { FormatDate } from './i18n-client';
import { getLocale } from './preferences';

export { getLocale };

export async function getMessages(): Promise<Messages> {
  return loadMessages(await getLocale());
}

export async function getT(): Promise<Translator> {
  return createTranslator(await getMessages());
}

export async function getFormatDate(): Promise<FormatDate> {
  const locale = await getLocale();
  return (value, style, timeZone) => formatDate(value, style, timeZone === undefined ? { locale } : { locale, timeZone });
}
