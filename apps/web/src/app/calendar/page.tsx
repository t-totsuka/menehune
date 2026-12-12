// 月のカレンダーの画面（design.md「CalendarPage」）(7.1, 7.2, 7.9, 8.7, 10.4, 12.3)。
// URL の month を parseMonth で読み（未指定は日本時間の今月。形の誤りと対象期間の外は今月にして案内する）、
// その月の 1 日から月末までの暦と天文現象をサーバで並行して読み込み、MonthCalendar に渡す。
// 見出しは画面の名前（h1）だけを描き、表示中の年月の h2 は MonthCalendar が描く（月の移動に追わせるため）。
// 初めの表示では URL を書き換えない（不正な月の URL もそのまま）。認証を見ない（未ログインでも表示する）。
// 今日は実行環境のタイムゾーンによらず、日本時間でサーバが決める
import { pendingMetadata } from '../../components/shell/pending-metadata';
import { loadAlmanac, loadMonthEvents } from '../../features/almanac-calendar/load';
import { monthDays, parseMonth } from '../../features/almanac-calendar/month';
import { MonthCalendar } from '../../features/almanac-calendar/MonthCalendar';
import { todayInTokyo } from '../../features/astronomy-events/dates';
import { getServerApiClient } from '../../platform/api-client-server';
import { getT } from '../../platform/i18n-server';

// 題名のひな形に画面の題名を入れる（関数の名前は 020 のものを使い回す。中身は画面の題名を出すだけ）
export const generateMetadata = () => pendingMetadata('screen.calendar-month.title');

interface CalendarPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function CalendarPage({ searchParams }: CalendarPageProps) {
  const t = await getT();
  const raw = (await searchParams).month;
  // 同じ名前のパラメータが 2 つ以上あれば、はじめの値を読む
  const { month, problem } = parseMonth(Array.isArray(raw) ? raw[0] : raw);
  const { from, to } = monthDays(month);
  const client = await getServerApiClient();
  const [almanac, events] = await Promise.all([loadAlmanac(client, from, to), loadMonthEvents(client, from, to)]);
  return (
    <>
      <h1>{t('screen.calendar-month.title')}</h1>
      <MonthCalendar initialMonth={month} initialAlmanac={almanac} initialEvents={events} today={todayInTokyo()} notice={problem} />
    </>
  );
}
