import { describe, expect, it } from 'vitest';
import type { PlaceName, PublicLocation } from '@menehune/shared';
import { describeMap, formatPlace } from './place-format';

const JAPAN = { code: 'JP', ja: '日本', en: 'Japan' } as const;
const FRANCE = { code: 'FR', ja: 'フランス', en: 'France' } as const;

/** 国内で市区町村まである地名（「正確な地点」「約 1 km」「市区町村」） */
const MINAMIMAKI: PlaceName = { country: JAPAN, prefecture: { code: '20', ja: '長野県' }, municipality: '南牧村' };
/** 国内で都道府県まで */
const NAGANO: PlaceName = { country: JAPAN, prefecture: { code: '20', ja: '長野県' }, municipality: null };
/** 国内で国だけ */
const JAPAN_ONLY: PlaceName = { country: JAPAN, prefecture: null, municipality: null };
/** 国外（国だけ） */
const FRANCE_ONLY: PlaceName = { country: FRANCE, prefecture: null, municipality: null };

const POINT = { latitude: 35.9, longitude: 138.5 };

describe('formatPlace', () => {
  it('日本語は「都道府県 市区町村」', () => {
    expect(formatPlace(MINAMIMAKI, 'ja')).toBe('長野県 南牧村');
  });

  it('英語は「市区町村, 都道府県の英語名」で、市区町村は日本語の表記のまま (13.2)', () => {
    expect(formatPlace(MINAMIMAKI, 'en')).toBe('南牧村, Nagano');
  });

  it('英語の都道府県名はコードで引く (13.2)', () => {
    const tokyo: PlaceName = { country: JAPAN, prefecture: { code: '13', ja: '東京都' }, municipality: '新宿区' };
    expect(formatPlace(tokyo, 'en')).toBe('新宿区, Tokyo');
    expect(formatPlace({ ...NAGANO, prefecture: { code: '01', ja: '北海道' } }, 'en')).toBe('Hokkaido');
  });

  it('知らないコードの都道府県は、英語でも日本語の名前にする', () => {
    expect(formatPlace({ ...NAGANO, prefecture: { code: '99', ja: '不明県' } }, 'en')).toBe('不明県');
  });

  it('都道府県だけなら都道府県名', () => {
    expect(formatPlace(NAGANO, 'ja')).toBe('長野県');
    expect(formatPlace(NAGANO, 'en')).toBe('Nagano');
  });

  it('国だけなら国名（国内と国外）', () => {
    expect(formatPlace(JAPAN_ONLY, 'ja')).toBe('日本');
    expect(formatPlace(JAPAN_ONLY, 'en')).toBe('Japan');
    expect(formatPlace(FRANCE_ONLY, 'ja')).toBe('フランス');
    expect(formatPlace(FRANCE_ONLY, 'en')).toBe('France');
  });
});

const exact: PublicLocation = { effective: 'exact', point: POINT, place: MINAMIMAKI, domestic: true, timeZone: 'Asia/Tokyo' };
const fuzzed: PublicLocation = {
  effective: 'fuzzed-1km',
  center: POINT,
  radiusMeters: 1000,
  place: MINAMIMAKI,
  domestic: true,
  timeZone: 'Asia/Tokyo',
};
const municipality: PublicLocation = {
  effective: 'municipality',
  areaCode: '20304',
  point: POINT,
  place: MINAMIMAKI,
  domestic: true,
  timeZone: 'Asia/Tokyo',
};
const prefecture: PublicLocation = {
  effective: 'prefecture',
  areaCode: '20',
  point: POINT,
  place: NAGANO,
  domestic: true,
  timeZone: 'Asia/Tokyo',
};
const country: PublicLocation = { effective: 'country', countryCode: 'JP', place: JAPAN_ONLY, domestic: true };
const abroadCountry: PublicLocation = { effective: 'country', countryCode: 'FR', place: FRANCE_ONLY, domestic: false };
const abroadExact: PublicLocation = {
  effective: 'exact',
  point: { latitude: 48.85, longitude: 2.35 },
  place: FRANCE_ONLY,
  domestic: false,
  timeZone: 'Europe/Paris',
};

describe('describeMap (5.5)', () => {
  it('精度ごとに、地名と精度の名前と示している範囲を日本語で説明する', () => {
    expect(describeMap(exact, 'ja')).toBe('長野県 南牧村（正確な地点）を示す地図。投稿した地点を印で示しています。');
    expect(describeMap(fuzzed, 'ja')).toBe(
      '長野県 南牧村（約 1 km の範囲）を示す地図。投稿した地点を含む、半径約 1 km の円を示しています。円の中心は投稿した地点ではありません。',
    );
    expect(describeMap(municipality, 'ja')).toBe('長野県 南牧村（市区町村）を示す地図。長野県 南牧村の区域を塗って示しています。');
    expect(describeMap(prefecture, 'ja')).toBe('長野県（都道府県）を示す地図。長野県の区域を塗って示しています。');
    expect(describeMap(country, 'ja')).toBe('日本（国）を示す地図。国の全体を塗って示しています。');
  });

  it('英語でも、精度ごとに説明する', () => {
    expect(describeMap(exact, 'en')).toBe('Map of 南牧村, Nagano (Exact spot), with a marker on the posted spot.');
    expect(describeMap(fuzzed, 'en')).toBe(
      'Map of 南牧村, Nagano (Within about 1 km), with a circle of about 1 km radius that contains the posted spot. The center of the circle is not the posted spot.',
    );
    expect(describeMap(municipality, 'en')).toBe('Map of 南牧村, Nagano (City or town), with the area of 南牧村, Nagano shaded.');
    expect(describeMap(prefecture, 'en')).toBe('Map of Nagano (Prefecture), with the area of Nagano shaded.');
    expect(describeMap(country, 'en')).toBe('Map of Japan (Country), with the whole country shaded.');
  });

  it('国外は国名で説明する', () => {
    expect(describeMap(abroadCountry, 'ja')).toBe('フランス（国）を示す地図。国の全体を塗って示しています。');
    expect(describeMap(abroadExact, 'en')).toBe('Map of France (Exact spot), with a marker on the posted spot.');
  });

  it('本人には、地点の印の説明を足す (4.5)', () => {
    expect(describeMap(municipality, 'ja', { owner: true })).toBe(
      '長野県 南牧村（市区町村）を示す地図。長野県 南牧村の区域を塗って示しています。あなたが指定した地点も印で示しています。この印はあなたにだけ表示されます。',
    );
    expect(describeMap(country, 'en', { owner: true })).toBe(
      'Map of Japan (Country), with the whole country shaded. The spot you set is also marked. Only you can see this mark.',
    );
  });
});
