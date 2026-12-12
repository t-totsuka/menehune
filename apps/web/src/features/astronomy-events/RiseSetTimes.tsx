'use client';
// 日月の出没の 4 行の時刻（design.md「RiseSetTimes」）(7.2, 7.3, 9.4)。構造とクラスの意味はモック集の mk-rise-set
// （dl の中に行ごとの div、dt に項目の名前、dd に time。起こらない行は data-none と「なし（この日は起こりません）」）に合わせる。
// 時刻はデータのタイムゾーンで分まで出し、日本時間以外は共通の書式どおりタイムゾーンを添える。
// chart を指定すると、時刻の行の前に 0〜24 時の図（RiseSetChart）を置く (7.3)。
// RiseSetSection（Server の部品）などから使うので、文言は useT で引く
import { useFormatDate, useT } from '../../platform/i18n-client';
import { RISE_SET_ITEMS, RiseSetChart, riseSetAt, riseSetTimeText, type RiseSetSource } from './RiseSetChart';
import styles from './RiseSet.module.css';

export type { RiseSetSource } from './RiseSetChart';

export interface RiseSetTimesProps {
  readonly riseSet: RiseSetSource;
  /** true なら時刻の行の前に 0〜24 時の図を出す (7.3) */
  readonly chart?: boolean;
}

export function RiseSetTimes({ riseSet, chart = false }: RiseSetTimesProps) {
  const t = useT();
  const formatDate = useFormatDate();
  const list = (
    <dl className={styles.times}>
      {RISE_SET_ITEMS.map((entry) => {
        const at = riseSetAt(riseSet, entry);
        return (
          <div key={entry.item} className={styles.item} data-item={entry.item} data-body={entry.body} data-none={at === null ? '' : undefined}>
            <dt>{t(entry.labelKey)}</dt>
            <dd>{at === null ? riseSetTimeText(at, riseSet.timeZone, t, formatDate) : <time dateTime={at}>{riseSetTimeText(at, riseSet.timeZone, t, formatDate)}</time>}</dd>
          </div>
        );
      })}
    </dl>
  );
  if (!chart) return list;
  return (
    <div className={styles.withChart}>
      <RiseSetChart riseSet={riseSet} />
      {list}
    </div>
  );
}
