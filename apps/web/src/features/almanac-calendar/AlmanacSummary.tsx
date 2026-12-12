'use client';
// 日の詳細の暦の要約（design.md「表示の部品」の AlmanacSummary）(3.3, 3.4, 4.5, 6.3, 8.2, 8.3, 10.4)。
// 構造とクラスの意味はモック集の mk-almanac-summary（full、kou="period"、hide-empty、hide-date。
// mockups/assets/js/components/almanac.js）に合わせる。天文現象は 030 の DayEventsSection が別に出すので含めない。
// - 毎日：六曜、旧暦、月齢（相の日は相の印と名前、それ以外は月齢から描く月の形）、七十二候（「名前（n日目）」）
// - 値のある日だけ：二十四節気（節気の日）、雑節、祝日（予定の祝日は文字の「予定」）。値のない項目は見出しごと出さない
// 定義の一覧（SummaryItem）を作ってから描く。月の形と相の印は装飾で、相の名前と月齢は文字で出す
import type { MessageKey, Translator } from '@menehune/i18n';
import type { ReactNode } from 'react';
import { useT } from '../../platform/i18n-client';
import { lunarText, moonAgeText, type AlmanacDayDto } from './day-text';
import { MoonShape, PhaseMark } from './MoonIcon';
import styles from './AlmanacSummary.module.css';

type SummaryItemId = 'rokuyo' | 'lunar' | 'moon' | 'sekki' | 'kou' | 'zassetsu' | 'holiday';

/** 要約の 1 項目（dt の見出しと dd の値） */
interface SummaryItem {
  readonly id: SummaryItemId;
  readonly label: string;
  readonly value: ReactNode;
  readonly attrs?: Readonly<Record<`data-${string}`, string>>;
}

/** 月齢の値：相の日は相の印（読み上げない）と名前と区切り、それ以外は月の形（装飾）。続けて月齢の文 (3.3, 3.4) */
function moonValue(day: AlmanacDayDto, t: Translator): ReactNode {
  return (
    <>
      {day.moonPhase !== null ? (
        <>
          <PhaseMark phase={day.moonPhase} age={day.moonAge} hidden /> {t(`moon-phase.${day.moonPhase}` satisfies MessageKey)}
          {t('almanac.moon-separator')}
        </>
      ) : (
        <MoonShape age={day.moonAge} />
      )}
      {moonAgeText(day.moonAge, t)}
    </>
  );
}

/** 要約の項目の一覧。値のない項目（節気、雑節、祝日）は含めない (8.2, 8.3) */
function summaryItems(day: AlmanacDayDto, t: Translator): readonly SummaryItem[] {
  const items: SummaryItem[] = [
    { id: 'rokuyo', label: t('rokuyo.label'), value: t(`rokuyo.${day.rokuyo}` satisfies MessageKey), attrs: { 'data-rokuyo': day.rokuyo } },
    { id: 'lunar', label: t('lunar-month.label'), value: lunarText(day.lunar, t), ...(day.lunar.leap ? { attrs: { 'data-leap': '' } } : {}) },
    { id: 'moon', label: t('almanac.moon'), value: moonValue(day, t) },
  ];
  if (day.sekki !== null) items.push({ id: 'sekki', label: t('sekki.label'), value: t(`sekki.${day.sekki}` satisfies MessageKey) });
  items.push({
    id: 'kou',
    label: t('kou.label'),
    value: t('almanac.kou-period-day', { name: t(`kou.${day.kou.id}` satisfies MessageKey), day: day.kou.day }),
  });
  if (day.zassetsu.length > 0) {
    items.push({
      id: 'zassetsu',
      label: t('zassetsu.label'),
      value: day.zassetsu.map((id) => t(`zassetsu.${id}` satisfies MessageKey)).join(t('common.list-separator')),
    });
  }
  if (day.holiday !== null) {
    items.push({
      id: 'holiday',
      label: t('almanac.holiday'),
      value: (
        <>
          <span className={styles.holiday}>{t(`holiday.${day.holiday.id}` satisfies MessageKey)}</span>
          {day.holiday.provisional && (
            <>
              {' '}
              <span className={styles.provisional} data-provisional="">
                {t('holiday.provisional')}
              </span>
            </>
          )}
        </>
      ),
    });
  }
  return items;
}

export interface AlmanacSummaryProps {
  readonly day: AlmanacDayDto;
}

export function AlmanacSummary({ day }: AlmanacSummaryProps) {
  const t = useT();
  return (
    <dl className={styles.items}>
      {summaryItems(day, t).map((item) => (
        <div key={item.id} className={styles.item} data-item={item.id} {...item.attrs}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
