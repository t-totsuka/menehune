// その日の天文現象（design.md「DayEvents」）(7.5, 7.6)。EventItem と同じ行の形で、日数と過去の印を出さない。
// 並びは渡された順（API が日時の昇順で返す）。0 件なら見出しを含めて何も出さないため null を返す（見出しは置く側が持つ）
import { EventItem, type EventItemSource } from './EventItem';
import styles from './EventItem.module.css';

export function DayEvents({ events }: { readonly events: readonly EventItemSource[] }) {
  if (events.length === 0) return null;
  return (
    <ol className={styles.items}>
      {events.map((event) => (
        <EventItem key={event.id} event={event} />
      ))}
    </ol>
  );
}
