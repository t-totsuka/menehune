'use client';
// 照合した範囲の外と旧暦 2033 年問題の注記（design.md「表示の部品」の AlmanacNotes）(10.1, 10.2, 10.4)。
// 応答の accuracy.verified が false なら almanac.note.unverified を、表示する日（日の詳細は 1 日、
// 月のカレンダーは月の全日）に lunar.ambiguous の日があれば almanac.note.lunar-2033 を、この順に出す。
// どちらもなければ何も描かない。MonthCalendar（Client）からも使うので、サーバでしか使えないものを読み込まない
import { useT } from '../../platform/i18n-client';
import styles from './AlmanacSummary.module.css';

export interface AlmanacNotesProps {
  /** 応答の accuracy（すべての日が照合した範囲の中なら verified: true） */
  readonly accuracy: { readonly verified: boolean };
  /** 表示する日（応答の days。lunar.ambiguous だけを見る） */
  readonly days: readonly { readonly lunar: { readonly ambiguous: boolean } }[];
}

export function AlmanacNotes({ accuracy, days }: AlmanacNotesProps) {
  const t = useT();
  const unverified = !accuracy.verified;
  const lunar2033 = days.some((day) => day.lunar.ambiguous);
  if (!unverified && !lunar2033) return null;
  return (
    <div className={styles.notes}>
      {unverified && (
        <p className={styles.note} data-note="unverified">
          {t('almanac.note.unverified')}
        </p>
      )}
      {lunar2033 && (
        <p className={styles.note} data-note="lunar-2033">
          {t('almanac.note.lunar-2033')}
        </p>
      )}
    </div>
  );
}
