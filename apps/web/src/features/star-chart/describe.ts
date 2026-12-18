// 代替テキストとキャプションと地点の表示の文（design.md「Describe」）(3.6, 4.5, 5.5, 8.3, 8.4, 9.2, 10.1–10.4)。純粋な関数。
// 文型はモック集から移した sky.describe.*、sky.caption、sky.daytime-note。
// - 代替テキスト：日時と地点と図の向き、地平線の上の天体と 8 方位、名前のある恒星（明るい順）と方位、星座の名前、
//   昼間なら最後に注記。図に置けなかった名前も含める（scene.visible を使う、9.2）。地平線の上に何もない項目の文は省く
// - 文のつなぎ：直前の文が英字の句読点（. ! ?）で終われば空白を挟む（英語）。「。」で終わる日本語は空白を挟まない
// - 地点の表示：プリセットと URL の名前は「名前（北緯・東経）」（sky.place.named）、それ以外は北緯・南緯と東経・西経の形。
//   URL の名前は利用者の書いた文字なので、そのまま使い、辞書の引数としてだけ渡す
import type { MessageKey, Translator } from '@menehune/i18n';
import { roundCoordinate, type ChartConditions } from './conditions';
import type { SkyScene } from './scene';
import { compass8 } from './sky-math';

export interface DescribeContext {
  /** 表示用に書式を整えた日時 */
  readonly dateTime: string;
  /** placeLabelOf の文 */
  readonly placeLabel: string;
  readonly t: Translator;
}

const direction = (t: Translator, azimuthDeg: number): string => t(`sky.compass.${compass8(azimuthDeg)}`);

function joinSentences(sentences: readonly string[]): string {
  return sentences.reduce((text, sentence) => (text === '' ? sentence : `${text}${/[.!?]$/.test(text) ? ' ' : ''}${sentence}`), '');
}

/** 全天図の代替テキスト (10.1–10.4, 8.3, 9.2) */
export function describeSky(scene: SkyScene, { dateTime, placeLabel, t }: DescribeContext): string {
  const separator = t('common.list-separator');
  const sentences = [t('sky.describe.intro', { datetime: dateTime, place: placeLabel })];
  const { bodies, namedStars, constellations } = scene.visible;
  if (bodies.length > 0) {
    const list = bodies.map((body) => t('sky.describe.body', { name: t(`astro.body.${body.id}`), direction: direction(t, body.azimuthDeg) }));
    sentences.push(t('sky.describe.bodies', { list: list.join(separator) }));
  }
  if (namedStars.length > 0) {
    const list = namedStars.map((star) => t('sky.describe.star', { name: t(`star.hr${star.hr}` as MessageKey), direction: direction(t, star.azimuthDeg) }));
    sentences.push(t('sky.describe.stars', { list: list.join(separator) }));
  }
  if (constellations.length > 0) {
    sentences.push(t('sky.describe.constellations', { list: constellations.map((id) => t(`constellation.${id}` as MessageKey)).join(separator) }));
  }
  if (scene.daytime) sentences.push(t('sky.daytime-note'));
  return joinSentences(sentences);
}

/** 全天図の下のキャプション（日時、地点、図の向き）(5.5) */
export function captionOf({ dateTime, placeLabel, t }: DescribeContext): string {
  return t('sky.caption', { datetime: dateTime, place: placeLabel });
}

/** 北緯・南緯と東経・西経の形（小数 2 桁）。0 は北緯と東経にする */
function coordinatesLabel(latitude: number, longitude: number, t: Translator): string {
  // 現在地と同じ 10 進の四捨五入（roundCoordinate）にそろえてから、2 桁で書く
  const lat = roundCoordinate(latitude).toFixed(2);
  const lon = roundCoordinate(longitude).toFixed(2);
  const south = Number(lat) < 0;
  const west = Number(lon) < 0;
  const key = `sky.place.coordinates.${south ? 's' : 'n'}${west ? 'w' : 'e'}` as const;
  return t(key, { lat: lat.replace(/^-/, ''), lon: lon.replace(/^-/, '') });
}

/** 全天図の区画に出す地点 (3.6, 4.5) */
export function placeLabelOf(conditions: ChartConditions, t: Translator): string {
  const coordinates = coordinatesLabel(conditions.latitude, conditions.longitude, t);
  switch (conditions.place.kind) {
    case 'preset':
      return t('sky.place.named', { name: t(`place.capital.${conditions.place.code}`), coordinates });
    case 'named':
      return t('sky.place.named', { name: conditions.place.name, coordinates });
    case 'coordinates':
      return coordinates;
  }
}
