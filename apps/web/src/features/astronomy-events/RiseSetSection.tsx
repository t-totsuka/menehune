// 置くための部品：日の出・日の入り、月の出・月の入り（design.md「置くための部品」）(7.2–7.4, 9.2, 11.1)。
// 地点は当面 TOKYO_OBSERVER に固定し、東京を基準にした時刻であることを添える（7.4。利用者の地点を使えるように
// なったら props に observer を足す）。失敗は部品の場所に LoadError を出す。見出しは置く側が持つ。
// RiseSetChart.tsx は 'use client' なので、ここからは値を import しない（Implementation Notes 4.4）
import { TOKYO_OBSERVER } from '@menehune/astro-core/contract';
import { getT } from '../../platform/i18n-server';
import { AccuracyNote } from './AccuracyNote';
import { todayInTokyo } from './dates';
import { loadRiseSet } from './load';
import { LoadError } from './LoadError';
import { RiseSetTimes } from './RiseSetTimes';
import itemStyles from './EventItem.module.css';

export interface RiseSetSectionProps {
  /** YYYY-MM-DD。省くと日本時間の今日 */
  readonly date?: string;
  /** true なら時刻の行の前に 0〜24 時の図を出す (7.3) */
  readonly chart?: boolean;
}

export async function RiseSetSection({ date, chart = false }: RiseSetSectionProps) {
  const [result, t] = await Promise.all([loadRiseSet({ date: date ?? todayInTokyo(), observer: TOKYO_OBSERVER }), getT()]);
  if (!result.ok) return <LoadError messageKey={result.messageKey} />;
  return (
    <div className={itemStyles.section}>
      <p className={itemStyles.note}>{t('astro.riseset.basis-tokyo')}</p>
      <AccuracyNote accuracy={result.data.accuracy} />
      <RiseSetTimes riseSet={result.data} chart={chart} />
    </div>
  );
}
