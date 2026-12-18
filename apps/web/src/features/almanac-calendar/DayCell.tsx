'use client';
// 1 日のマス（design.md「表示の部品」の DayCell）(3.3, 4.4, 6.3, 6.5, 7.3, 7.4, 7.5, 7.7, 7.8)。
// 構造とクラスの意味はモック集の mk-day-cell（mockups/assets/js/components/almanac.js）に合わせる。
// - full（PC）：日付（日の詳細へのリンク。名前は長い日付）と曜日、今日の印、祝日の名前と「予定」、六曜、旧暦の日付、
//   相の印と名前（相の日だけ）、月齢、印の一覧（記号は読み上げず、名前を文字で出す）
// - compact（狭い幅）：日付、「祝」、相の印、印の記号だけで、全体を dayLabel の文で読み上げる画像にする
//   （MonthCalendar のボタンは、この文から名前を取る）
// 土日と祝日は data-weekday と data-holiday を付け、色に加えて曜日の文字と祝日の名前（狭い幅は「祝」）で示す。
// MonthCalendar（Client）から使うので、030 は純粋な関数のファイルを直接読む（day-text.ts が読む）
import type { MessageKey } from '@menehune/i18n';
import Link from 'next/link';
import { useFormatDate, useT } from '../../platform/i18n-client';
import { dayLabel, lunarText, marksOf, moonAgeText, type AlmanacDayDto, type EventDto, type Mark } from './day-text';
import { PhaseMark } from './MoonIcon';
import styles from './DayCell.module.css';

/** 印の記号（凡例と同じ） */
export const MARK_SYMBOLS: Readonly<Record<Mark['kind'], string>> = { sekki: '◆', kou: '◇', zassetsu: '■', event: '★' };

/** AlmanacDay の weekday（0 が日曜）を data-weekday の値にする */
const WEEKDAY_IDS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export interface DayCellProps {
  readonly day: AlmanacDayDto;
  /** 月の天文現象（その日の分は marksOf が date で選ぶ）。取得できなかったときは空 */
  readonly events: readonly EventDto[];
  /** 日本時間の今日 YYYY-MM-DD */
  readonly today: string;
  /** full は PC の形（既定）、compact は狭い幅の形 */
  readonly variant?: 'full' | 'compact';
}

/** 日の詳細の URL (7.7) */
export const dayDetailHref = (date: string): string => `/calendar/${date}`;

export function DayCell({ day, events, today, variant = 'full' }: DayCellProps) {
  const t = useT();
  const formatDate = useFormatDate();
  const marks = marksOf(day, events, t);
  const isToday = day.date === today;
  const dayOfMonth = String(Number(day.date.slice(8, 10)));
  const attrs = {
    'data-day-cell': '',
    'data-weekday': WEEKDAY_IDS[day.weekday],
    'data-holiday': day.holiday === null ? undefined : '',
    'data-today': isToday ? '' : undefined,
  };

  if (variant === 'compact') {
    return (
      <span {...attrs} className={styles.cell} data-compact="" role="img" aria-label={dayLabel(day, marks, today, t, formatDate)}>
        <span className={styles.num}>{dayOfMonth}</span>
        {day.holiday !== null && (
          <span className={styles.holidayMark} data-holiday-mark="" data-provisional={day.holiday.provisional ? '' : undefined}>
            {t('calendar.holiday-short')}
          </span>
        )}
        {day.moonPhase !== null && <PhaseMark phase={day.moonPhase} age={day.moonAge} />}
        {marks.length > 0 && (
          <span className={styles.markSymbols}>
            {marks.map((mark, index) => (
              <span key={index} className={styles.markSymbol} data-mark={mark.kind} data-tone={mark.tone}>
                {MARK_SYMBOLS[mark.kind]}
              </span>
            ))}
          </span>
        )}
      </span>
    );
  }

  return (
    <div {...attrs} className={styles.cell}>
      <div className={styles.head}>
        <Link className={styles.date} href={dayDetailHref(day.date)} aria-label={formatDate(day.date, 'date-long')}>
          <span className={styles.num}>{dayOfMonth}</span>
          <span className={styles.weekday}>{formatDate(day.date, 'weekday')}</span>
        </Link>
        {isToday && <span className={styles.today}>{t('calendar.today')}</span>}
      </div>
      {day.holiday !== null && (
        <p className={styles.holiday} data-holiday-name="">
          <span>{t(`holiday.${day.holiday.id}` satisfies MessageKey)}</span>
          {day.holiday.provisional && (
            <>
              {' '}
              <span className={styles.provisional}>{t('holiday.provisional')}</span>
            </>
          )}
        </p>
      )}
      <p className={styles.rokuyo} data-rokuyo={day.rokuyo}>
        {t(`rokuyo.${day.rokuyo}` satisfies MessageKey)}
      </p>
      <p className={styles.lunar}>{lunarText(day.lunar, t)}</p>
      <p className={styles.moon}>
        {day.moonPhase !== null && (
          <>
            <PhaseMark phase={day.moonPhase} age={day.moonAge} hidden /> <span>{t(`moon-phase.${day.moonPhase}` satisfies MessageKey)}</span>{' '}
          </>
        )}
        <span>{moonAgeText(day.moonAge, t)}</span>
      </p>
      {marks.length > 0 && (
        <ul className={styles.marks}>
          {marks.map((mark, index) => (
            <li key={index} className={styles.mark} data-mark={mark.kind} data-tone={mark.tone}>
              <span className={styles.markSymbol} aria-hidden="true">
                {MARK_SYMBOLS[mark.kind]}
              </span>
              <span>{mark.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
