import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, LOCALE_LABELS, LOCALES, isLocale } from './locales';

describe('LOCALES', () => {
  it('lists ja and en with ja as the default', () => {
    expect(LOCALES).toEqual(['ja', 'en']);
    expect(DEFAULT_LOCALE).toBe('ja');
  });

  it('labels each locale in its own language', () => {
    expect(LOCALE_LABELS).toEqual({ ja: '日本語', en: 'English' });
  });

  it('has one dictionary file per locale', () => {
    const files = readdirSync(new URL('../messages/', import.meta.url)).filter((f) => f.endsWith('.json'));
    expect(files.map((f) => f.replace(/\.json$/, '')).sort()).toEqual([...LOCALES].sort());
  });
});

describe('isLocale', () => {
  it('accepts only the listed locales', () => {
    expect(isLocale('ja')).toBe(true);
    expect(isLocale('en')).toBe(true);
    for (const value of ['fr', 'EN', 'en-US', '', undefined, null, 1]) expect(isLocale(value)).toBe(false);
  });
});
