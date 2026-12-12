// 暦の文言の純粋な関数（design.md「DayText」）(3.3, 7.4, 7.5, 7.8, 10.4)。
// 名前は選んでいる言語の辞書から引く（sekki.{id}、kou.{id}、zassetsu.{id}、holiday.{id}、rokuyo.{id}、moon-phase.{id}）。
// 天文現象の名前と色の区分は 030 の eventTitle と eventTone を使う。
// Client の部品（DayCell、MonthCalendar）からも使うので、030 の入口 index.ts（Server の DayEventsSection の先で
// next/headers を読む）ではなく、純粋な関数のファイル event-text.ts を直接読む
import type { MessageKey, Translator } from '@menehune/i18n';
import type { LunarDate } from '@menehune/almanac-core/contract';
import type { FormatDate } from '../../platform/i18n-client';
import { eventTitle, eventTone } from '../astronomy-events/event-text';
import type { AlmanacData, MonthEventsData } from './load';

/** API の応答の 1 日（祝日は ID と「予定」の印） */
export type AlmanacDayDto = AlmanacData['days'][number];
/** API の応答の天文現象の 1 件（date は日本時間の日付） */
export type EventDto = MonthEventsData['events'][number];

/** 1 日の印。記号（◆ ◇ ■ ★）は部品が kind から決める */
export type Mark = { readonly kind: 'sekki' | 'kou' | 'zassetsu' | 'event'; readonly text: string; readonly tone?: 'moon' | 'planet' };

/**
 * 1 日の印の一覧 (7.5)。二十四節気（節気の日）、七十二候（始まりの日だけ）、雑節（契約の順）、
 * その日の天文現象（events のうち date がその日のもの、渡された順）の順
 */
export function marksOf(day: AlmanacDayDto, events: readonly EventDto[], t: Translator): readonly Mark[] {
  const marks: Mark[] = [];
  if (day.sekki !== null) marks.push({ kind: 'sekki', text: t(`sekki.${day.sekki}` satisfies MessageKey) });
  if (day.kou.start) marks.push({ kind: 'kou', text: t(`kou.${day.kou.id}` satisfies MessageKey) });
  for (const id of day.zassetsu) marks.push({ kind: 'zassetsu', text: t(`zassetsu.${id}` satisfies MessageKey) });
  for (const event of events) {
    if (event.date === day.date) marks.push({ kind: 'event', text: eventTitle(event, t), tone: eventTone(event) });
  }
  return marks;
}

/** 旧暦の日付（例「旧暦2月14日」「旧暦閏6月1日」）(7.4) */
export function lunarText(lunar: LunarDate, t: Translator): string {
  return t(lunar.leap ? 'lunar-month.date-leap' : 'lunar-month.date', { month: lunar.month, day: lunar.day });
}

/** 月齢の文。小数第 1 位まで出す（例「月齢 15.0」）(3.3, 7.4) */
export function moonAgeText(age: number, t: Translator): string {
  return t('moon-phase.age', { age: age.toFixed(1) });
}

/**
 * 狭い幅のマスの読み上げの文 (7.4, 7.5, 7.8)。日付、今日の印、祝日の名前と「予定」、六曜、旧暦、
 * 相の名前（相の日だけ）、月齢、印の名前の順に、辞書の区切り（common.list-separator）でつなぐ
 */
export function dayLabel(day: AlmanacDayDto, marks: readonly Mark[], today: string, t: Translator, formatDate: FormatDate): string {
  const parts = [formatDate(day.date, 'date-long')];
  if (day.date === today) parts.push(t('calendar.today'));
  if (day.holiday !== null) {
    parts.push(t(`holiday.${day.holiday.id}` satisfies MessageKey));
    if (day.holiday.provisional) parts.push(t('holiday.provisional'));
  }
  parts.push(t(`rokuyo.${day.rokuyo}` satisfies MessageKey), lunarText(day.lunar, t));
  if (day.moonPhase !== null) parts.push(t(`moon-phase.${day.moonPhase}` satisfies MessageKey));
  parts.push(moonAgeText(day.moonAge, t));
  for (const mark of marks) parts.push(mark.text);
  return parts.join(t('common.list-separator'));
}
