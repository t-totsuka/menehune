'use client';
// 公開精度の折りたたみ（design.md「LocationField / PrecisionField」の PrecisionField）(2.1, 2.3, 2.4, 2.5, 13.3)。
// 設定の機能の精度の選択（PrecisionPicker、5 段階と説明。2.1）を、閉じた <details> に入れ、見出しに
// 「位置の公開精度：{選んだ段階}」を出す (2.3)。構造はモック集の mk-precision-picker の collapsed に合わせる。
// 誤りがあれば折りたたみを開き、誤りを選択の中（近く）に出して aria-invalid と aria-describedby で結び付ける (2.4, 13.3)。
// 国外の注記（note）は、閉じていても見えるように折りたたみのすぐ下に出し、選択の説明にも結び付ける (2.5)
import type { MessageKey } from '@menehune/i18n';
import type { LocationPrecision } from '@menehune/shared';
import { useEffect, useRef } from 'react';
import { useT } from '../../platform/i18n-client';
import { PrecisionPicker } from '../auth-users';
import styles from './PrecisionField.module.css';

export interface PrecisionFieldProps {
  readonly value: LocationPrecision;
  readonly onChange: (next: LocationPrecision) => void;
  /** 精度の誤り（location.error.precision-invalid など）。なければ null */
  readonly error: MessageKey | null;
  /** 誤りと注記の要素の id の接頭辞 */
  readonly idPrefix: string;
  /** 選択の近くに出す注記（国外の地点の読み替え。2.5） */
  readonly note?: string;
}

export function PrecisionField({ value, onChange, error, idPrefix, note }: PrecisionFieldProps) {
  const t = useT();
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const errorId = `${idPrefix}-error`;
  const noteId = `${idPrefix}-note`;

  // 誤りが出たら開く（閉じる操作は利用者に任せる。開いた状態は描き直しても保つ）(2.4)
  useEffect(() => {
    if (error !== null && detailsRef.current !== null) detailsRef.current.open = true;
  }, [error]);

  const describedBy = [note !== undefined ? noteId : undefined, error !== null ? errorId : undefined].filter(Boolean).join(' ') || undefined;
  const summary = t('location.summary', { label: t('location.label'), precision: t(`location.precision.${value}` satisfies MessageKey) });

  return (
    <div className={styles.root}>
      <details ref={detailsRef} className={styles.toggle}>
        <summary className={styles.summary}>{summary}</summary>
        <PrecisionPicker value={value} onChange={onChange} invalid={error !== null} {...(describedBy === undefined ? {} : { describedBy })} />
        {error !== null && (
          <p className={`field-error ${styles.text}`} id={errorId}>
            {t(error)}
          </p>
        )}
      </details>
      {note !== undefined && (
        <p className={`field-hint ${styles.text}`} id={noteId}>
          {note}
        </p>
      )}
    </div>
  );
}
