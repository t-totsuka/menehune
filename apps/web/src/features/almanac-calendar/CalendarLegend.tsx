'use client';
// 印の凡例（design.md「表示の部品」の CalendarLegend）(7.3, 7.5)。構造とクラスの意味はモック集の
// mk-calendar__legend（mockups/assets/js/components/almanac.js の legend）に合わせる。
// 祝日の「祝」、予定の祝日の「祝」、◆ 二十四節気、◇ 七十二候（始まりの日）、■ 雑節、★ 天文現象、4 つの相を、
// マスと同じ見本（同じクラスと属性）と名前の文字で並べる。相の見本の月の形は代表の月齢で描く
import { MOON_PHASE_IDS } from '@menehune/almanac-core/contract';
import type { MessageKey } from '@menehune/i18n';
import type { ReactNode } from 'react';
import { useT } from '../../platform/i18n-client';
import { MARK_SYMBOLS } from './DayCell';
import type { Mark } from './day-text';
import { PHASE_AGES, PhaseMark } from './MoonIcon';
import styles from './DayCell.module.css';

const MARK_LABELS: readonly (readonly [Mark['kind'], MessageKey])[] = [
  ['sekki', 'sekki.label'],
  ['kou', 'calendar.legend.kou-start'],
  ['zassetsu', 'zassetsu.label'],
  ['event', 'calendar.legend.event'],
];

function Item({ sample, text }: { readonly sample: ReactNode; readonly text: string }) {
  return (
    <li>
      {sample}
      <span>{text}</span>
    </li>
  );
}

export function CalendarLegend() {
  const t = useT();
  return (
    <div className={styles.legend}>
      <p className={styles.legendTitle}>{t('calendar.legend.label')}</p>
      <ul className={styles.legendList}>
        <Item
          sample={
            <span className={styles.holidayMark} data-holiday-mark="">
              {t('calendar.holiday-short')}
            </span>
          }
          text={t('calendar.legend.holiday')}
        />
        <Item
          sample={
            <span className={styles.holidayMark} data-holiday-mark="" data-provisional="">
              {t('calendar.holiday-short')}
            </span>
          }
          text={t('calendar.legend.provisional')}
        />
        {MARK_LABELS.map(([kind, key]) => (
          <Item
            key={kind}
            sample={
              <span className={styles.markSymbol} data-mark={kind}>
                {MARK_SYMBOLS[kind]}
              </span>
            }
            text={t(key)}
          />
        ))}
        {MOON_PHASE_IDS.map((phase) => (
          <Item key={phase} sample={<PhaseMark phase={phase} age={PHASE_AGES[phase]} hidden />} text={t(`moon-phase.${phase}` satisfies MessageKey)} />
        ))}
      </ul>
    </div>
  );
}
