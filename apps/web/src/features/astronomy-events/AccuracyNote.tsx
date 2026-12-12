'use client';
// 照合で確かめた範囲の外の注記（design.md「AccuracyNote」）(9.2)。応答の accuracy.verified が false のときだけ、
// 一覧や部品の近くに時刻の精度が確かめられていないことを出す
import { useT } from '../../platform/i18n-client';
import styles from './EventItem.module.css';

export function AccuracyNote({ accuracy }: { readonly accuracy: { readonly verified: boolean } }) {
  const t = useT();
  if (accuracy.verified) return null;
  return <p className={styles.note}>{t('astro.accuracy.unverified')}</p>;
}
