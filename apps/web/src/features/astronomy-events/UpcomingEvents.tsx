// 置くための部品：今日と直近の天文現象（design.md「置くための部品」）(7.1, 9.2, 11.1)。
// 日本時間の今日から 14 日後までを全種類で読み込み、絞り込みを閉じた EventList に渡す。
// 失敗の警告（LoadError）と範囲の外の注記（AccuracyNote）は EventList が出す。見出しは置く側が持つ
import { upcomingRange, todayInTokyo } from './dates';
import { EventList } from './EventList';
import { loadEvents } from './load';

export interface UpcomingEventsProps {
  /** 置く側の見出しの id。一覧の名前に使う */
  readonly headingId?: string;
}

export async function UpcomingEvents({ headingId }: UpcomingEventsProps) {
  const today = todayInTokyo();
  const { from, to } = upcomingRange(today);
  // 種類は省いてすべてにする（空の配列は送らない。Implementation Notes 4.2）
  const initial = await loadEvents({ from, to });
  return (
    <EventList
      initial={initial}
      initialFrom={from}
      initialTo={to}
      today={today}
      filters="collapsed"
      {...(headingId === undefined ? {} : { headingId })}
    />
  );
}
