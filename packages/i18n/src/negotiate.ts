// Decides the display language (4.1, 4.3): the saved locale (cookie), else the first supported
// language of Accept-Language in q order, else the default (ja).
import { DEFAULT_LOCALE, LOCALES, isLocale, type Locale } from './locales';

export interface LocaleInput {
  /** The value of the `locale` cookie. */
  cookie: string | undefined;
  acceptLanguage: string | null;
}

interface Range {
  tag: string;
  q: number;
  index: number;
}

/** Language ranges of an Accept-Language header, highest q first (header order on ties). */
function parseAcceptLanguage(header: string): Range[] {
  const ranges: Range[] = [];
  header.split(',').forEach((part, index) => {
    const [rawTag, ...params] = part.split(';');
    const tag = rawTag?.trim().toLowerCase() ?? '';
    if (tag === '' || tag === '*') return;
    let q = 1;
    for (const param of params) {
      const [name, value] = param.split('=').map((s) => s.trim());
      if (name !== 'q') continue;
      q = value !== undefined && /^(0(\.\d{0,3})?|1(\.0{0,3})?)$/.test(value) ? Number(value) : -1;
    }
    if (q > 0) ranges.push({ tag, q, index });
  });
  return ranges.sort((a, b) => b.q - a.q || a.index - b.index);
}

export function negotiateLocale(input: LocaleInput): Locale {
  if (isLocale(input.cookie)) return input.cookie;
  for (const { tag } of parseAcceptLanguage(input.acceptLanguage ?? '')) {
    const primary = tag.split('-')[0];
    const match = LOCALES.find((locale) => locale === primary);
    if (match) return match;
  }
  return DEFAULT_LOCALE;
}
