// The languages the site offers (5.4). Adding a language: see the package README.
// This file has no imports so that scripts/ can load it directly on Node (type stripping).

export const LOCALES = ['ja', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

/** The base language: its dictionary defines MessageKey, and it is the last resort of negotiateLocale. */
export const DEFAULT_LOCALE: Locale = 'ja';

/** Names shown by the language switch, each written in that language itself. */
export const LOCALE_LABELS: Readonly<Record<Locale, string>> = {
  ja: '日本語',
  en: 'English',
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}
