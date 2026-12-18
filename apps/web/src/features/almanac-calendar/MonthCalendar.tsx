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
// - 狭い幅（7.7、7.8）：表（FullGrid）と並べて、小さなマスの table[role=grid]（CompactGrid）と選んだ日の要約
//   （DaySummary）を描き、600px 未満で CSS が切り替える。日はボタンで、選んだ日だけを Tab で入れる（roving tabindex）。
//   矢印キー（±1 日、±7 日）と Home／End（週の始まりと終わり）で選び、月の外へは出ない（1 日か月末で止まる）。
//   最初に選ぶ日は、今日がその月にあれば今日、なければ 1 日。月を移ったら決め直す（暦の失敗で月が残るときはそのまま）
// Client の部品なので、030 は入口 index.ts（Server の DayEventsSection の先で next/headers を読む）ではなく、
// 部品のファイルを直接読む
import type { MessageKey } from '@menehune/i18n';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { getBrowserApiClient } from '../../platform/api-client';
import { useFormatDate, useT } from '../../platform/i18n-client';
import { LoadError } from '../astronomy-events/LoadError';
import { AlmanacNotes } from './AlmanacNotes';
import { CalendarLegend } from './CalendarLegend';
import { DayCell, dayDetailHref } from './DayCell';
import type { AlmanacDayDto, EventDto } from './day-text';
import { loadAlmanac, loadMonthEvents, type AlmanacData, type LoadResult, type MonthEventsData } from './load';
import { canMove, monthDays, monthGrid, parseMonth, shiftMonth } from './month';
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
        <WeekHeader />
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

/** 曜日の見出しの行（月曜始まり。PC の表と狭い幅の格子で同じ） */
function WeekHeader() {
  const formatDate = useFormatDate();
  return (
    <tr>
      {WEEK_COLUMNS.map(([weekday, date]) => (
        <th key={weekday} scope="col" data-weekday={weekday}>
          {formatDate(date, 'weekday')}
        </th>
      ))}
    </tr>
  );
}

/** 最初に選ぶ日：今日がその月にあれば今日、なければ 1 日 (7.8) */
const firstSelection = (month: string, today: string): string => (today.startsWith(`${month}-`) ? today : `${month}-01`);

/** 狭い幅の格子のキー操作：日の増減（Home／End は週の端なので別に数える） */
const KEY_OFFSETS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

interface CompactGridProps extends FullGridProps {
  /** 選んでいる日 YYYY-MM-DD（表示中の月の日） */
  readonly selected: string;
  readonly onSelect: (date: string) => void;
}

/**
 * 狭い幅の格子（7.8）。小さなマスのボタンを並べた table[role=grid]。選んだ日の td に aria-selected="true"、
 * ボタンに tabindex="0"（ほかは -1）。今日の td に aria-current="date"
 */
function CompactGrid({ month, days, events, today, selected, onSelect }: CompactGridProps) {
  const t = useT();
  const formatDate = useFormatDate();
  const gridRef = useRef<HTMLTableElement>(null);
  // キー操作とクリックで選んだ日。描き直したあと、その日のボタンにフォーカスを移す
  const focusRef = useRef<string | null>(null);
  const weeks = monthGrid(month);
  const firstColumn = weeks[0]?.indexOf(`${month}-01`) ?? 0;
  const lastDay = Number(monthDays(month).to.slice(8, 10));

  useEffect(() => {
    // 頼んだフォーカスは、描き直しごとに取り出して消す（古い頼みで移動のボタンのフォーカスを奪わない）
    const target = focusRef.current;
    focusRef.current = null;
    if (target !== selected) return;
    gridRef.current?.querySelector<HTMLButtonElement>(`button[data-date="${selected}"]`)?.focus();
  }, [selected]);

  const select = (date: string): void => {
    // 選んでいる日を押したときは描き直さない（ボタンはクリックでフォーカスを得る）ので、フォーカスを頼まない
    if (date === selected) return;
    focusRef.current = date;
    onSelect(date);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>): void => {
    const current = event.target instanceof HTMLElement ? event.target.closest('button[data-date]')?.getAttribute('data-date') : null;
    if (current === null || current === undefined) return;
    const day = Number(current.slice(8, 10));
    const column = (firstColumn + day - 1) % 7;
    let next = day;
    const offset = KEY_OFFSETS[event.key];
    if (offset !== undefined) next += offset;
    else if (event.key === 'Home') next -= column;
    else if (event.key === 'End') next += 6 - column;
    else return;
    event.preventDefault();
    next = Math.min(Math.max(next, 1), lastDay);
    const date = `${month}-${String(next).padStart(2, '0')}`;
    // 同じ日（月の端）でもフォーカスはそのボタンに残す
    if (date !== current) select(date);
  };

  return (
    <table
      ref={gridRef}
      className={`${styles.grid} ${styles.compactGrid}`}
      role="grid"
      aria-label={t('calendar.grid-label', { month: formatDate(`${month}-01`, 'month-year') })}
      onKeyDown={onKeyDown}
    >
      <thead>
        <WeekHeader />
      </thead>
      <tbody>
        {weeks.map((week, row) => (
          <tr key={row}>
            {week.map((date, column) => {
              const day = date === null ? undefined : days.get(date);
              if (day === undefined) return <td key={column} className={styles.blank} />;
              const isSelected = day.date === selected;
              return (
                <td key={column} aria-selected={isSelected} aria-current={day.date === today ? 'date' : undefined}>
                  <button
                    type="button"
                    className={styles.day}
                    tabIndex={isSelected ? 0 : -1}
                    data-date={day.date}
                    onClick={() => select(day.date)}
                  >
                    <DayCell day={day} events={events} today={today} variant="compact" />
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface DaySummaryProps {
  readonly day: AlmanacDayDto;
  readonly events: readonly EventDto[];
  readonly today: string;
}

/** 選んだ日の要約（7.7、7.8）。日付の見出し、1 日のマス（PC の形）、日の詳細へのリンク。選び直すと読み上げる */
function DaySummary({ day, events, today }: DaySummaryProps) {
  const t = useT();
  const formatDate = useFormatDate();
  return (
    <section className={styles.summary} aria-label={t('calendar.summary-label')} aria-live="polite">
      <h3 className={styles.summaryTitle}>{formatDate(day.date, 'date-long')}</h3>
      <DayCell day={day} events={events} today={today} />
      <Link className={styles.detailLink} href={dayDetailHref(day.date)}>
        {t('calendar.open-day-detail')}
      </Link>
    </section>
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
  // 狭い幅の格子で選んだ日（選んだときの月と組にする）。null か表示中の月と違えば最初に選ぶ日 (7.8)
  const [selection, setSelection] = useState<{ readonly month: string; readonly date: string } | null>(null);
  // 送っている要求を止めるための AbortController（最後の要求だけを使う）
  const requestRef = useRef<AbortController | null>(null);

  // サーバから新しい初めの月が届いたら（ヘッダーの /calendar など、同じページへの遷移。App Router は部品を
  // 作り直さずに props だけを変える）、表示を props から決め直す。描画の中で前の props と比べて state を直す
  const [source, setSource] = useState(initialAlmanac);
  if (source !== initialAlmanac) {
    setSource(initialAlmanac);
    setView({
      month: initialMonth,
      almanac: initialAlmanac.ok ? initialAlmanac.data : null,
      events: initialEvents.ok ? initialEvents.data.events : null,
    });
    setAlmanacError(initialAlmanac.ok ? null : initialAlmanac.messageKey);
    setNotice(initialNotice);
    setAnnounced(null);
    setLoading(false);
    setSelection(null);
  }

  // 描いたときと新しい props が届いたときに、送っている移動の要求を止める（結果は signal.aborted で捨てる）。
  // URL の月がサーバの月と違えば、URL の月を取り直す。移動では replaceState で URL だけを書くので、ブラウザの
  // 「戻る」で戻ると App Router は移る前の月のページ（props）を描く。そのとき URL の月に合わせる
  useEffect(() => {
    requestRef.current?.abort();
    requestRef.current = null;
    const raw = new URLSearchParams(window.location.search).get('month');
    if (raw === null) return;
    const parsed = parseMonth(raw);
    if (parsed.problem === null && parsed.month !== initialMonth) moveTo(parsed.month);
    // moveTo は描画ごとに作り直す関数だが、ここでは props が変わったときだけ動かす
  }, [initialAlmanac]);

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
        // 新しく出す月では選ぶ日を決め直す（前にその月で選んだ日は使わない）。失敗したときは残す (7.8)
        setSelection(null);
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
  const selected = selection !== null && selection.month === month ? selection.date : firstSelection(month, today);
  const selectedDay = days.get(selected);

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
            <div className={styles.compact} data-layout="compact">
              <CompactGrid
                month={month}
                days={days}
                events={events ?? []}
                today={today}
                selected={selected}
                onSelect={(date) => setSelection({ month, date })}
              />
              {selectedDay !== undefined && <DaySummary day={selectedDay} events={events ?? []} today={today} />}
            </div>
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
