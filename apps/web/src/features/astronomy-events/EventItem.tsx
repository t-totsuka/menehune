'use client';
// 天文現象の 1 行（design.md「EventItem」）(6.2, 6.5, 6.6)。構造とクラスの意味はモック集の mk-event-list の行
// （mk-event）に合わせる：日時の欄（過去の印、日時、今日からの日数）、種類の欄（アイコンと名前）、現象の名前の欄。
// today を渡すと、今日より前は日時の前に文字の「過去」の印（行は破線と淡い文字。色だけに頼らない）を付けて日数を出さず、
// 今日以降は日時の後ろに日数を出す。today を省くと、どちらも出さない（DayEvents の形、7.5）。
// EventList（Client）と DayEvents（Server の部品の中）の両方から使うので、文言は useT で引く
import type { AstroEventKind, AstroEventType, BodyId } from '@menehune/astro-core/contract';
import type { MessageKey, Translator } from '@menehune/i18n';
import { useFormatDate, useT } from '../../platform/i18n-client';
import { relativeDays } from './dates';
import { eventTitle, eventTone } from './event-text';
import { EventKindIcon } from './EventKindIcon';
import styles from './EventItem.module.css';

/** 1 行に要る項目（API の EventDto と同じ形） */
export interface EventItemSource {
  readonly id: string;
  readonly kind: AstroEventKind;
  readonly type: AstroEventType;
  /** 分に丸めた UTC の ISO 8601 */
  readonly at: string;
  /** at の日本時間の日付 YYYY-MM-DD */
  readonly date: string;
  readonly bodies: readonly BodyId[];
}

export interface EventItemProps {
  readonly event: EventItemSource;
  /** 日本時間の今日 YYYY-MM-DD。省くと過去の印と日数を出さない */
  readonly today?: string;
}

/** 今日からの日数の文（日付で数える。0 は「今日」）(6.6) */
function daysText(days: number, t: Translator): string {
  if (days === 0) return t('event-list.today');
  return days === 1 ? t('event-list.days-later-one') : t('event-list.days-later', { count: days });
}

export function EventItem({ event, today }: EventItemProps) {
  const t = useT();
  const formatDate = useFormatDate();
  const days = today === undefined ? undefined : relativeDays(event.date, today);
  const past = days === 'past';
  return (
    <li className={styles.event} data-kind={event.kind} data-tone={eventTone(event)} data-past={past ? '' : undefined}>
      <span className={styles.when}>
        {past && (
          <>
            <span className={styles.past}>{t('event-list.past')}</span>{' '}
          </>
        )}
        <time className={styles.at} dateTime={event.at}>
          {formatDate(event.at, 'datetime')}
        </time>
        {typeof days === 'number' && (
          <>
            {' '}
            <span className={styles.relative} data-days={days}>
              {daysText(days, t)}
            </span>
          </>
        )}
      </span>
      <span className={styles.kind}>
        <EventKindIcon kind={event.kind} />
        {t(`astro.kind.${event.kind}` satisfies MessageKey)}
      </span>
      <span className={styles.title}>{eventTitle(event, t)}</span>
    </li>
  );
}
