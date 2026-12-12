// 2.1: the product dictionaries keep every mock key and its copy unchanged, drop the mock-only
// keys, and add the keys this spec needs in every language.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ADDED_MESSAGES, EXCLUDED_KEYS, MESSAGES_DIR, readMockMessages } from './import-mock-messages.ts';

const readJson = (locale: string): Record<string, string> =>
  JSON.parse(readFileSync(new URL(`${locale}.json`, MESSAGES_DIR), 'utf8')) as Record<string, string>;

const LANGS = ['ja', 'en'] as const;

// Keys that later specs add by hand to messages/*.json. Each spec appends its own keys here so
// that the exact-set check below still catches keys that slipped in by mistake.
const LATER_SPEC_KEYS: readonly string[] = [
  // 030-astronomy-events
  'astro.kind.planet-station',
  'astro.event.station-retrograde',
  'astro.event.station-prograde',
  'astro.riseset.basis-tokyo',
  'astro.accuracy.unverified',
  'event-list.period-invalid',
  'event-list.period-too-long',
  'error.astro-not-computable',
  'attribution.astronomy.engine.name',
  'attribution.astronomy.engine.provider',
  'attribution.astronomy.naoj.name',
  'attribution.astronomy.naoj.provider',
  'attribution.astronomy.accuracy',
  // 040-almanac-calendar（design.md「文言のキー（本 spec が足すもの、ja と en）」）
  'holiday.taiiku-no-hi',
  'holiday.kekkon-no-gi-1959',
  'holiday.taiso-no-rei',
  'holiday.sokuirei-seiden-no-gi',
  'holiday.kekkon-no-gi-1993',
  'holiday.sokui-no-hi',
  'almanac.note.unverified',
  'almanac.note.lunar-2033',
  'calendar.month-invalid',
  'calendar.events-unavailable',
  'calendar.legend.kou-start',
  'error.almanac-not-computable',
  'attribution.almanac.yoko.name',
  'attribution.almanac.yoko.provider',
  'attribution.almanac.nenpyo.name',
  'attribution.almanac.nenpyo.provider',
  'attribution.almanac.note',
  'attribution.holidays.cao.name',
  'attribution.holidays.cao.provider',
  'attribution.holidays.note',
];
const product = { ja: readJson('ja'), en: readJson('en') };
const mock = { ja: readMockMessages('ja'), en: readMockMessages('en') };

describe('messages/*.json moved from the mockups', () => {
  it('has the same key set in ja and en', () => {
    expect(Object.keys(product.en).sort()).toEqual(Object.keys(product.ja).sort());
  });

  it('drops the mock-only keys', () => {
    expect(EXCLUDED_KEYS).toEqual(['error.missing-sample', 'footer.note']);
    for (const lang of LANGS) {
      for (const key of EXCLUDED_KEYS) expect(product[lang]).not.toHaveProperty([key]);
    }
  });

  it('adds the keys of this spec to every language', () => {
    const added = [
      'error.server',
      'error.rate-limited',
      'error.back-to-top',
      'pending.title',
      'pending.body',
      'pending.section',
      'toggle.lang.not-saved',
      'screen.attribution.field.name',
      'screen.attribution.field.provider',
      'screen.attribution.field.license',
      'screen.attribution.field.link',
    ];
    for (const lang of LANGS) {
      expect(Object.keys(ADDED_MESSAGES[lang]).sort()).toEqual([...added].sort());
      for (const key of added) expect(product[lang][key]).toBe(ADDED_MESSAGES[lang][key]);
    }
  });

  it('keeps every moved key with the same copy as the mockups', () => {
    for (const lang of LANGS) {
      const moved = Object.entries(mock[lang]).filter(([key]) => !EXCLUDED_KEYS.includes(key));
      expect(moved.length).toBeGreaterThan(600);
      for (const [key, copy] of moved) expect(product[lang][key], `${lang} ${key}`).toBe(copy);
    }
  });

  it('holds nothing but the moved, the added and the later-spec keys', () => {
    for (const lang of LANGS) {
      const expected = [
        ...Object.keys(mock[lang]).filter((key) => !EXCLUDED_KEYS.includes(key)),
        ...Object.keys(ADDED_MESSAGES[lang]),
        ...LATER_SPEC_KEYS,
      ].sort();
      expect(Object.keys(product[lang]).sort()).toEqual(expected);
    }
  });
});
