'use client';
// ページ送り（design.md「Pager と usePagedList」、モック集の mk-pager）(6.3, 9.3)。
// 名前の付いた navigation に、範囲の文字（「31〜60件目 / 全75件」）、前へ、すべてのページ番号、次へを出す。
// 件数がページの件数以下なら何も描かない。ページを変えたあとの読み込みとフォーカスは usePagedList が持つ
import { useT } from '../../platform/i18n-client';
import styles from './Pager.module.css';

export interface PagerProps {
  page: number;
  total: number;
  pageSize: number;
  onChange(page: number): void;
  /** 読み上げ用の navigation の名前 */
  label: string;
}

/** ページの数（1 以上） */
export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / Math.max(1, pageSize)));
}

export function Pager({ page, total, pageSize, onChange, label }: PagerProps) {
  const t = useT();
  if (total <= pageSize) return null;
  const count = pageCount(total, pageSize);
  const current = Math.min(count, Math.max(1, page));
  const from = (current - 1) * pageSize + 1;
  const to = Math.min(total, current * pageSize);
  const go = (target: number) => {
    if (target !== current) onChange(target);
  };
  return (
    <nav className={styles.pager} aria-label={label}>
      <p className={styles.range}>{t('pager.range', { from, to, total })}</p>
      <ul className={styles.list}>
        <li>
          <button type="button" className={styles.step} disabled={current <= 1} onClick={() => go(current - 1)}>
            <span aria-hidden="true">‹</span>
            <span>{t('pager.prev')}</span>
          </button>
        </li>
        {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
          <li key={n}>
            <button
              type="button"
              className={styles.page}
              aria-label={t('pager.page-label', { page: n })}
              aria-current={n === current ? 'page' : undefined}
              onClick={() => go(n)}
            >
              {n}
            </button>
          </li>
        ))}
        <li>
          <button type="button" className={styles.step} disabled={current >= count} onClick={() => go(current + 1)}>
            <span>{t('pager.next')}</span>
            <span aria-hidden="true">›</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}
