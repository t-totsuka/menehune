'use client';
// 月のカレンダー（design.md「MonthCalendar」）(7.3–7.7, 7.9, 7.10, 10.1, 10.2, 12.1–12.3)。
// サーバで読み込んだ初めの月の暦と天文現象を受け取り、表示中の年月の見出し、月の移動、注記、PC の表、凡例を描く。
// - 移動（7.6）：「前の月」「今月」「次の月」で前の要求を止め、ブラウザ用のクライアントで暦と天文現象を並行して
//   取り直す。暦を取得できたら描き直し、URL の month を history.replaceState で書き（ほかのパラメータは残す）、
//   表示中の月を読み上げの領域に出す。初めの表示では URL を書き換えない
// - 範囲の端（7.10）：canMove が false の向きのボタンは disabled
// - 暦の取得の失敗（12.1、12.2）：前の月の格子と月を残し、030 の LoadError を格子の上に出す。URL は書かない
// - 天文現象だけの失敗（12.3）：格子は描き、現象の印を出さず、calendar.events-unavailable を格子の上に出す
// - 不正な月（7.9）：notice があれば calendar.month-invalid を出す（移動に成功したら消す）
// 構造とクラスの意味はモック集の mk-month-calendar（mockups/assets/js/components/almanac.js）と
// screens/calendar-month.html（h2 は表示中の年月、表の caption は見えなくする）に合わせる。
// 狭い幅の格子と選んだ日の要約（7.8）は 4.6 で、表（FullGrid）と並べて足す。
// Client の部品なので、030 は入口 index.ts（Server の DayEventsSection の先で next/headers を読む）ではなく、
// 部品のファイルを直接読む
import type { MessageKey } from '@menehune/i18n';
import { useEffect, useId, useRef, useState } from 'react';
import { getBrowserApiClient } from '../../platform/api-client';
import { useFormatDate, useT } from '../../platform/i18n-client';
import { LoadError } from '../astronomy-events/LoadError';
import { AlmanacNotes } from './AlmanacNotes';
import { CalendarLegend } from './CalendarLegend';
import { DayCell } from './DayCell';
import type { AlmanacDayDto, EventDto } from './day-text';
import { loadAlmanac, loadMonthEvents, type AlmanacData, type LoadResult, type MonthEventsData } from './load';
import { canMove, monthDays, monthGrid, shiftMonth } from './month';
import styles from './MonthCalendar.module.css';

export interface MonthCalendarProps {
  /** 初めに表示する月 YYYY-MM（parseMonth を通したもの） */
  readonly initialMonth: string;
  readonly initialAlmanac: LoadResult<AlmanacData>;
  readonly initialEvents: LoadResult<MonthEventsData>;
  /** 日本時間の今日 YYYY-MM-DD（サーバで決める） */
  readonly today: string;
  /** URL の月を表示できなかった理由（7.9） */
  readonly notice: 'invalid' | 'out-of-range' | null;
}

/** 表示中の月。暦は初めの取得に失敗したときだけ null、天文現象は取得に失敗したら null */
interface MonthView {
  readonly month: string;
  readonly almanac: AlmanacData | null;
  readonly events: readonly EventDto[] | null;
}

/** 曜日の見出し（月曜始まり）。名前は 2024-01-01（月曜）からの 1 週間の日付の曜日で出す */
const WEEK_COLUMNS = [
  ['mon', '2024-01-01'],
  ['tue', '2024-01-02'],
  ['wed', '2024-01-03'],
  ['thu', '2024-01-04'],
  ['fri', '2024-01-05'],
  ['sat', '2024-01-06'],
  ['sun', '2024-01-07'],
] as const;

/** 表示中の月を URL の month に書く（ほかのパラメータは残し、読み込み直さない）(7.6) */
function writeMonthToUrl(month: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set('month', month);
  // Next.js の App Router は history.replaceState を自分のルーターに反映する（state は渡さない）
  window.history.replaceState(null, '', url);
}

interface FullGridProps {
  readonly month: string;
  readonly days: ReadonlyMap<string, AlmanacDayDto>;
  readonly events: readonly EventDto[];
  readonly today: string;
}

/** PC の表（7.3）。caption は見えなくし（見出しが年月を出す）、曜日の見出しは月曜から。今日の td に aria-current */
function FullGrid({ month, days, events, today }: FullGridProps) {
  const formatDate = useFormatDate();
  return (
    <table className={styles.grid} data-layout="full">
      <caption className="visually-hidden">{formatDate(`${month}-01`, 'month-year')}</caption>
      <thead>
        <tr>
          {WEEK_COLUMNS.map(([weekday, date]) => (
            <th key={weekday} scope="col" data-weekday={weekday}>
              {formatDate(date, 'weekday')}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {monthGrid(month).map((week, row) => (
          <tr key={row}>
            {week.map((date, column) => {
              const day = date === null ? undefined : days.get(date);
              if (day === undefined) return <td key={column} className={styles.blank} />;
              return (
                <td key={column} aria-current={day.date === today ? 'date' : undefined}>
                  <DayCell day={day} events={events} today={today} />
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function MonthCalendar({ initialMonth, initialAlmanac, initialEvents, today, notice: initialNotice }: MonthCalendarProps) {
  const t = useT();
  const formatDate = useFormatDate();
  const headingId = useId();
  const [view, setView] = useState<MonthView>(() => ({
    month: initialMonth,
    almanac: initialAlmanac.ok ? initialAlmanac.data : null,
    events: initialEvents.ok ? initialEvents.data.events : null,
  }));
  const [almanacError, setAlmanacError] = useState<MessageKey | null>(initialAlmanac.ok ? null : initialAlmanac.messageKey);
  const [notice, setNotice] = useState(initialNotice);
  // 読み上げる月（移動に成功したときだけ。初めは空）
  const [announced, setAnnounced] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // 送っている要求を止めるための AbortController（最後の要求だけを使う）
  const requestRef = useRef<AbortController | null>(null);

  // 部品を外したら、送っている要求を止める
  useEffect(() => () => requestRef.current?.abort(), []);

  const monthYear = (month: string): string => formatDate(`${month}-01`, 'month-year');

  function moveTo(target: string): void {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    const client = getBrowserApiClient();
    const { from, to } = monthDays(target);
    void Promise.all([loadAlmanac(client, from, to, controller.signal), loadMonthEvents(client, from, to, controller.signal)]).then(
      ([almanac, events]) => {
        // 止めた要求も error.fetch を返すので、結果を捨てる（Implementation Notes 4.1）
        if (controller.signal.aborted) return;
        requestRef.current = null;
        setLoading(false);
        if (!almanac.ok) {
          // 表示していた月を残し、URL も書かない (12.1, 12.2)
          setAlmanacError(almanac.messageKey);
          return;
        }
        writeMonthToUrl(target);
        setView({ month: target, almanac: almanac.data, events: events.ok ? events.data.events : null });
        setAlmanacError(null);
        setNotice(null);
        setAnnounced(target);
      },
    );
  }

  const navButton = (target: string, labelKey: MessageKey, disabled: boolean, before: string, after: string) => {
    const label = t(labelKey);
    return (
      <button
        type="button"
        data-variant="secondary"
        disabled={disabled}
        aria-label={label + t('calendar.nav.target', { month: monthYear(target) })}
        onClick={() => moveTo(target)}
      >
        {before !== '' && <span aria-hidden="true">{before}</span>}
        {label}
        {after !== '' && <span aria-hidden="true">{after}</span>}
      </button>
    );
  };

  const { month, almanac, events } = view;
  const days = new Map((almanac?.days ?? []).map((day) => [day.date, day] as const));

  return (
    <section className={styles.calendar} aria-labelledby={headingId}>
      <h2 id={headingId}>{monthYear(month)}</h2>
      <nav className={styles.nav} aria-label={t('calendar.nav.label')}>
        {navButton(shiftMonth(month, -1), 'calendar.nav.prev', !canMove(month, -1), '‹', '')}
        {navButton(today.slice(0, 7), 'calendar.nav.this-month', false, '', '')}
        {navButton(shiftMonth(month, 1), 'calendar.nav.next', !canMove(month, 1), '', '›')}
      </nav>
      {notice !== null && (
        <p className={styles.notice} data-calendar-notice="">
          {t('calendar.month-invalid')}
        </p>
      )}
      <div className={styles.body} aria-busy={loading ? true : undefined}>
        {almanacError !== null && <LoadError messageKey={almanacError} />}
        {almanac !== null && (
          <>
            {events === null && <LoadError messageKey="calendar.events-unavailable" />}
            <AlmanacNotes accuracy={almanac.accuracy} days={almanac.days} />
            <FullGrid month={month} days={days} events={events ?? []} today={today} />
            <CalendarLegend />
          </>
        )}
      </div>
      <p className="visually-hidden" aria-live="polite" data-calendar-status="">
        {announced === null ? '' : t('calendar.nav.shown', { month: monthYear(announced) })}
      </p>
    </section>
  );
}
