'use client';
// カードの地名の 1 行（design.md「画面の部品」の PlaceLine）(9.1, 9.2, 9.3)。
// 投稿の一覧のカード（PostCard、MyPostList）が使う。地名があるときだけ 1 つの段落で出し、なければ何も描かない。
// 地点ではなく地名の材料だけを受け取り、書式は place-format の formatPlace に任せる
import type { PlaceName } from '@menehune/shared';
import { useLocale } from '../../platform/i18n-client';
import { formatPlace } from './place-format';
import styles from './PlaceLine.module.css';

export interface PlaceLineProps {
  /** 位置のない投稿は null */
  readonly place: PlaceName | null;
}

export function PlaceLine({ place }: PlaceLineProps) {
  const locale = useLocale();
  if (place === null) return null;
  return <p className={styles.place}>{formatPlace(place, locale)}</p>;
}
