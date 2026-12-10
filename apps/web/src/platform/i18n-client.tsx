'use client';
// クライアントの部品の文言と日付（design.md の「I18nWeb」）。RootLayout が、その言語の辞書を
// 丸ごと I18nProvider に渡す。ページごとに分けないので、機能の部品はキーを気にせず使える (5.1)
import { createTranslator, formatDate, type DateStyle, type Locale, type Messages, type Translator } from '@menehune/i18n';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

export type FormatDate = (value: string, style: DateStyle, timeZone?: string) => string;

interface I18nValue {
  locale: Locale;
  t: Translator;
  formatDate: FormatDate;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ locale, messages, children }: { locale: Locale; messages: Messages; children: ReactNode }) {
  const value = useMemo<I18nValue>(
    () => ({
      locale,
      t: createTranslator(messages),
      formatDate: (date, style, timeZone) => formatDate(date, style, timeZone === undefined ? { locale } : { locale, timeZone }),
    }),
    [locale, messages],
  );
  return <I18nContext value={value}>{children}</I18nContext>;
}

function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (value === null) throw new Error('useT, useLocale and useFormatDate must be used inside <I18nProvider>');
  return value;
}

export function useT(): Translator {
  return useI18n().t;
}

export function useLocale(): Locale {
  return useI18n().locale;
}

export function useFormatDate(): FormatDate {
  return useI18n().formatDate;
}
