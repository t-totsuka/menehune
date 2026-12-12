// 置くための部品：その日の天文現象（design.md「置くための部品」）(7.5, 7.6, 9.2, 11.1)。
// 日付（日本時間）の 1 日を全種類で読み込み、日時の昇順（API の順）で並べる。
// 0 件なら範囲の外でも注記と見出しを含めて何も描かない（null）。
// 失敗は null ではなく部品の場所に LoadError を出す。
// heading を渡すと、現象があるときと失敗のときだけ内容の前に出す（040 の日の詳細の「天文現象」の見出し。8.3）
import type { ReactNode } from 'react';
import { AccuracyNote } from './AccuracyNote';
import { DayEvents } from './DayEvents';
import { loadEvents } from './load';
import { LoadError } from './LoadError';
import itemStyles from './EventItem.module.css';

export interface DayEventsSectionProps {
  /** YYYY-MM-DD（日本時間の日付） */
  readonly date: string;
  /** 内容の前に出す見出し。0 件の日は出さない。省くと見出しを出さない（これまでの使い方） */
  readonly heading?: ReactNode;
}

export async function DayEventsSection({ date, heading }: DayEventsSectionProps) {
  // 種類は省いてすべてにする（空の配列は送らない。Implementation Notes 4.2）
  const result = await loadEvents({ from: date, to: date });
  if (!result.ok) {
    return (
      <>
        {heading}
        <LoadError messageKey={result.messageKey} />
      </>
    );
  }
  if (result.data.events.length === 0) return null;
  return (
    <>
      {heading}
      <div className={itemStyles.section}>
        <AccuracyNote accuracy={result.data.accuracy} />
        <DayEvents events={result.data.events} />
      </div>
    </>
  );
}
