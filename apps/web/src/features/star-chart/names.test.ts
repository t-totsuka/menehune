// 星図が名前を出すもの（星表の 88 星座、名前の印のある恒星、47 地点）に、日英の辞書のキーがあることを確かめる
// （design.md「Testing Strategy」の names.test.ts、要件 1.5）
import { loadMessages, type Locale } from '@menehune/i18n';
import { loadStarCatalog, NAMED_STAR_HRS } from '@menehune/star-catalog';
import { describe, expect, it } from 'vitest';
import { PREFECTURE_CAPITALS } from './presets';

const LOCALES: readonly Locale[] = ['ja', 'en'];

function missingKeys(keys: readonly string[]): Record<string, string[]> {
  return Object.fromEntries(
    LOCALES.map((locale) => {
      const messages = loadMessages(locale);
      return [locale, keys.filter((key) => !Object.hasOwn(messages, key) || (messages as Record<string, string>)[key] === '')];
    }),
  );
}

const none = { ja: [], en: [] };

describe('star chart names in the dictionaries (1.5)', () => {
  it('has a Japanese and an English name for every constellation of the catalog', async () => {
    const { constellations } = await loadStarCatalog();
    expect(constellations).toHaveLength(88);
    expect(missingKeys(constellations.map((c) => `constellation.${c.id}`))).toEqual(none);
  });

  it('has a Japanese and an English name for every named star of the catalog and of the contract', async () => {
    const { stars } = await loadStarCatalog();
    const named = stars.filter((s) => s.named).map((s) => s.hr);
    expect(new Set(named)).toEqual(new Set(NAMED_STAR_HRS));
    expect(missingKeys(named.map((hr) => `star.hr${hr}`))).toEqual(none);
  });

  it('has a Japanese and an English name for the 47 presets', () => {
    expect(PREFECTURE_CAPITALS).toHaveLength(47);
    expect(missingKeys(PREFECTURE_CAPITALS.map((p) => `place.capital.${p.code}`))).toEqual(none);
  });
});
