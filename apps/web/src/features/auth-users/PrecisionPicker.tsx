'use client';
// 既定の位置の精度の 5 段階の選択（design.md の「PrecisionPicker」、8.3）。モック集の mk-precision-picker と同じく、
// fieldset と legend（location.label）の中に、LOCATION_PRECISIONS の順のラジオを置き、項目ごとの説明
// （location.precision.{p}.description）を aria-describedby で結ぶ。値は親（SettingsForm）が持つ
import type { MessageKey } from '@menehune/i18n';
import { LOCATION_PRECISIONS, type LocationPrecision } from '@menehune/shared';
import { useId } from 'react';
import { useT } from '../../platform/i18n-client';
import styles from './PrecisionPicker.module.css';

export interface PrecisionPickerProps {
  value: LocationPrecision;
  onChange(value: LocationPrecision): void;
}

export function PrecisionPicker({ value, onChange }: PrecisionPickerProps) {
  const t = useT();
  const id = useId();
  return (
    <fieldset className={styles.picker}>
      <legend>{t('location.label')}</legend>
      <div className={styles.options}>
        {LOCATION_PRECISIONS.map((precision) => {
          const inputId = `${id}-${precision}`;
          const descriptionId = `${inputId}-description`;
          return (
            <div className={styles.option} key={precision}>
              <input
                type="radio"
                id={inputId}
                name={`${id}-precision`}
                value={precision}
                checked={value === precision}
                aria-describedby={descriptionId}
                onChange={() => onChange(precision)}
              />
              <label className={styles.label} htmlFor={inputId}>
                {t(`location.precision.${precision}` satisfies MessageKey)}
              </label>
              <p className={styles.description} id={descriptionId}>
                {t(`location.precision.${precision}.description` satisfies MessageKey)}
              </p>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
