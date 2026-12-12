// 置くための部品：その日の天文現象（design.md「置くための部品」）(7.5, 7.6, 9.2, 11.1)。
// 日付（日本時間）の 1 日を全種類で読み込み、日時の昇順（API の順）で並べる。
// 0 件なら範囲の外でも注記を含めて何も描かない（null。見出しは置く側が持つので、置く側も見出しを出さない）。
// 失敗は null ではなく部品の場所に LoadError を出す
import { AccuracyNote } from './AccuracyNote';
import { DayEvents } from './DayEvents';
import { loadEvents } from './load';
import { LoadError } from './LoadError';
import itemStyles from './EventItem.module.css';

export interface DayEventsSectionProps {
  /** YYYY-MM-DD（日本時間の日付） */
  readonly date: string;
}

export async function DayEventsSection({ date }: DayEventsSectionProps) {
  // 種類は省いてすべてにする（空の配列は送らない。Implementation Notes 4.2）
  const result = await loadEvents({ from: date, to: date });
  if (!result.ok) return <LoadError messageKey={result.messageKey} />;
  if (result.data.events.length === 0) return null;
  return (
    <div className={itemStyles.section}>
      <AccuracyNote accuracy={result.data.accuracy} />
      <DayEvents events={result.data.events} />
    </div>
  );
}
