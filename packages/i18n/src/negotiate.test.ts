import { describe, expect, it } from 'vitest';
import { negotiateLocale } from './negotiate';

describe('negotiateLocale', () => {
  it('uses ja when there is no cookie and no Accept-Language', () => {
    expect(negotiateLocale({ cookie: undefined, acceptLanguage: null })).toBe('ja');
    expect(negotiateLocale({ cookie: undefined, acceptLanguage: '' })).toBe('ja');
  });

  it('prefers a saved locale over Accept-Language', () => {
    expect(negotiateLocale({ cookie: 'en', acceptLanguage: 'ja' })).toBe('en');
    expect(negotiateLocale({ cookie: 'ja', acceptLanguage: 'en-US,en;q=0.9' })).toBe('ja');
  });

  it('ignores an invalid cookie and reads Accept-Language', () => {
    expect(negotiateLocale({ cookie: 'fr', acceptLanguage: 'en' })).toBe('en');
    expect(negotiateLocale({ cookie: '', acceptLanguage: 'en' })).toBe('en');
  });

  it('takes the first supported language in q order', () => {
    expect(negotiateLocale({ cookie: undefined, acceptLanguage: 'fr, en;q=0.8' })).toBe('en');
    expect(negotiateLocale({ cookie: undefined, acceptLanguage: 'fr, ja;q=0.9, en;q=0.8' })).toBe('ja');
    expect(negotiateLocale({ cookie: undefined, acceptLanguage: 'ja;q=0.5, en-GB;q=0.7' })).toBe('en');
    expect(negotiateLocale({ cookie: undefined, acceptLanguage: 'EN-us' })).toBe('en');
  });

  it('keeps the header order for equal q values and skips q=0, wildcards and broken parts', () => {
    expect(negotiateLocale({ cookie: undefined, acceptLanguage: 'en, ja' })).toBe('en');
    expect(negotiateLocale({ cookie: undefined, acceptLanguage: 'en;q=0, fr' })).toBe('ja');
    expect(negotiateLocale({ cookie: undefined, acceptLanguage: '*, en;q=0.5' })).toBe('en');
    expect(negotiateLocale({ cookie: undefined, acceptLanguage: ';;, en;q=abc, en;q=0.3' })).toBe('en');
  });

  it('uses ja when no listed language is supported', () => {
    expect(negotiateLocale({ cookie: undefined, acceptLanguage: 'fr, de;q=0.8' })).toBe('ja');
  });
});
