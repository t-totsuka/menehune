// 地名と地図の説明の文の組み立て（design.md「画面の部品」の place-format）(3.8, 5.5, 13.2)。
// 地名の材料（PlaceName）は API が実際の精度に合わせて欄を埋めて返すので、ここではあるものを並べるだけにする。
// 市区町村名はどの言語でも日本語の表記のまま。英語の都道府県名はコードで PREFECTURE_NAMES_EN から引く
import { createTranslator, loadMessages, type Locale, type MessageKey, type Translator } from '@menehune/i18n';
import { PREFECTURE_NAMES_EN, type PlaceName, type PublicLocation } from '@menehune/shared';

const translatorFor = (locale: Locale): Translator => createTranslator(loadMessages(locale));

/** 都道府県名。英語は英語名（知らないコードなら日本語の名前のまま） */
function prefectureName(prefecture: NonNullable<PlaceName['prefecture']>, locale: Locale): string {
  if (locale === 'ja') return prefecture.ja;
  return PREFECTURE_NAMES_EN[prefecture.code] ?? prefecture.ja;
}

function placeWith(place: PlaceName, locale: Locale, t: Translator): string {
  if (place.prefecture === null) return locale === 'ja' ? place.country.ja : place.country.en;
  const prefecture = prefectureName(place.prefecture, locale);
  if (place.municipality === null) return prefecture;
  return t('location.place.municipality', { prefecture, municipality: place.municipality });
}

/** 地名の文字列。ja は「長野県 南牧村」、en は「南牧村, Nagano」。都道府県だけ、国だけならその名前 */
export function formatPlace(place: PlaceName, locale: Locale): string {
  return placeWith(place, locale, translatorFor(locale));
}

/**
 * 地図の内容を、地名と公開精度と示している範囲で説明する文 (5.5)。読み上げと、地図を出せないときの文字に使う。
 * 本人（owner）には、地点の印も示していることを足す (4.5)
 */
export function describeMap(location: PublicLocation, locale: Locale, options: { readonly owner?: boolean } = {}): string {
  const t = translatorFor(locale);
  const region = placeWith(location.place, locale, t);
  const precision = t(`location.precision.${location.effective}` satisfies MessageKey);
  const base = t(`map.describe.${location.effective}` satisfies MessageKey, { region, precision });
  if (options.owner !== true) return base;
  // 日本語の文は句点で続け、英語は空白で区切る
  return `${base}${locale === 'ja' ? '' : ' '}${t('map.describe.owner')}`;
}
