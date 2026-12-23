'use client';
// フォームの位置の欄（design.md「LocationField / PrecisionField」の LocationField）(1.1–1.9, 1.11, 2.1–2.5, 13.3, 13.4)。
// 「投稿に位置情報を付ける」のチェックボックスを置き、オンのときだけ、地点を選ぶ地図、「現在地を使う」、
// 地点の状態（読み上げの領域）、公開精度の折りたたみ、公開の説明を出す (1.1, 1.3)。値は投稿のフォームが持つ。
// - 「現在地を使う」は押したときだけブラウザの位置情報を求める (1.4, 1.8)。得られなければ欄の下に出し、地点は変えない (1.5)。
//   得た地点は、位置の入力の決まり（小数 6 桁まで）に合わせて地図と同じく 6 桁にする
// - 地点か精度が変わったら 400 ms 待ってから地点を確かめ、地名を読み上げの領域に「地点を {地名} に置きました」と出す (13.4)。
//   国外なら国として公開する注記を精度の近くに出し (2.5)、地図の最大の縮尺を国外の上限にする (5.4)。
//   陸から遠ければ（範囲の外も）欄の誤りにする (1.14)
// - 欄の誤り（フォームの検査かサーバの fields.location）は欄の下に出し、欄の入れ物とチェックボックスに
//   aria-invalid と aria-describedby で結び付ける。精度の誤りだけは公開精度の折りたたみに出す (2.4, 13.3)
// 構造はモック集の screens/post-edit.html（screen-check と mk-precision-picker の collapsed）に合わせる
import type { MessageKey } from '@menehune/i18n';
import type { LatLon, PlaceName } from '@menehune/shared';
import { useEffect, useRef, useState } from 'react';
import { useLocale, useT } from '../../platform/i18n-client';
import { previewLocation } from './client-api';
import { LeafletMap } from './LeafletMap';
import styles from './LocationField.module.css';
import type { LocationFieldValue } from './location-form-value';
import type { MapConfig } from './map-config';
import { formatPlace } from './place-format';
import { PrecisionField } from './PrecisionField';

export interface LocationFieldProps {
  readonly value: LocationFieldValue;
  readonly onChange: (next: LocationFieldValue) => void;
  /** 欄の誤り（フォームの検査かサーバの fields.location）。なければ null */
  readonly error: MessageKey | null;
  /** 要素の id の接頭辞。チェックボックスの id はこの値そのもの（誤りの要約の導線の先）、欄の誤りは `{idPrefix}-error` */
  readonly idPrefix: string;
  readonly mapConfig: MapConfig;
}

/** 地点か精度が変わってから確かめるまでの待ち時間 */
export const PREVIEW_DELAY_MS = 400;
/** 現在地を待つ時間 */
const GEOLOCATION_TIMEOUT_MS = 10_000;
/** 位置の入力の小数の桁数（地図で置く地点と同じ） */
const POINT_DECIMALS = 6;
const PRECISION_ERROR: MessageKey = 'location.error.precision-invalid';

type PreviewState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'placed'; readonly place: PlaceName; readonly abroad: boolean }
  /** 欄の誤り（陸から遠い、範囲の外、精度） */
  | { readonly kind: 'field'; readonly messageKey: MessageKey }
  /** 確かめられなかった（503、通信の失敗、ログインが切れたなど）。欄の誤りにはしない */
  | { readonly kind: 'message'; readonly messageKey: MessageKey };

const round = (value: number): number => Number(value.toFixed(POINT_DECIMALS));

export function LocationField({ value, onChange, error, idPrefix, mapConfig }: LocationFieldProps) {
  const t = useT();
  const locale = useLocale();
  const [preview, setPreview] = useState<PreviewState>({ kind: 'idle' });
  // 直近に確かめた地点が国外か。地点を確かめ直すあいだも保ち、地図の縮尺の上限を行き来させない
  const [abroad, setAbroad] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geolocationFailed, setGeolocationFailed] = useState(false);
  // 現在地の応答のときに、最新の値と onChange を読む
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });

  const { enabled, point, precision } = value;
  const latitude = point?.latitude;
  const longitude = point?.longitude;

  // 地点か精度が変わったら、少し待ってから確かめる。続けて変わったら前の待ちと呼び出しを取り消す (13.4)
  useEffect(() => {
    if (!enabled || latitude === undefined || longitude === undefined) {
      setPreview({ kind: 'idle' });
      return;
    }
    setPreview({ kind: 'checking' });
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void previewLocation({ latitude, longitude, precision }, controller.signal).then((outcome) => {
        if (controller.signal.aborted) return;
        if (outcome.ok) {
          setPreview({ kind: 'placed', place: outcome.value.place, abroad: outcome.value.abroad });
          setAbroad(outcome.value.abroad);
          return;
        }
        if (outcome.kind === 'aborted') return;
        setPreview(outcome.kind === 'field' ? { kind: 'field', messageKey: outcome.messageKey } : { kind: 'message', messageKey: outcome.messageKey });
      });
    }, PREVIEW_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, latitude, longitude, precision]);

  const ids = {
    checkbox: idPrefix,
    label: `${idPrefix}-label`,
    hint: `${idPrefix}-hint`,
    panel: `${idPrefix}-panel`,
    error: `${idPrefix}-error`,
    precision: `${idPrefix}-precision`,
  };

  const change = (next: Partial<LocationFieldValue>) => onChange({ ...value, ...next });
  const pick = (next: LatLon) => {
    setGeolocationFailed(false);
    change({ point: next });
  };

  /** 押したときだけ位置情報を求める (1.4, 1.8)。得られなければ地点を変えない (1.5) */
  const requestCurrentLocation = () => {
    setGeolocationFailed(false);
    const geolocation = globalThis.navigator.geolocation as Geolocation | undefined;
    if (geolocation === undefined) {
      setGeolocationFailed(true);
      return;
    }
    setLocating(true);
    geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const current = latest.current;
        current.onChange({
          ...current.value,
          point: { latitude: round(position.coords.latitude), longitude: round(position.coords.longitude) },
        });
      },
      () => {
        setLocating(false);
        setGeolocationFailed(true);
      },
      { enableHighAccuracy: true, timeout: GEOLOCATION_TIMEOUT_MS, maximumAge: 0 },
    );
  };

  // 欄の誤りは、フォームの誤りを先に、なければ確かめの誤り。精度の誤りは折りたたみに回す
  const previewError = preview.kind === 'field' ? preview.messageKey : null;
  const formFieldError = error !== null && error !== PRECISION_ERROR ? error : null;
  const fieldError = formFieldError ?? (previewError !== PRECISION_ERROR ? previewError : null);
  const precisionError = error === PRECISION_ERROR || previewError === PRECISION_ERROR ? PRECISION_ERROR : null;
  const showFieldError = enabled && fieldError !== null;

  const status = (): string => {
    if (locating) return t('location.current.locating');
    if (point === null) return t('location.point.unset');
    switch (preview.kind) {
      case 'placed':
        return t('location.point.placed', { place: formatPlace(preview.place, locale) });
      case 'message':
        return t(preview.messageKey);
      case 'field':
        // 誤りは欄の下に出す（確かめの誤りはそこで読み上げる）
        return '';
      case 'idle':
      case 'checking':
        return t('location.point.checking');
    }
  };

  const checkboxDescribedBy = [ids.hint, showFieldError ? ids.error : undefined].filter(Boolean).join(' ');

  return (
    <div className={styles.root}>
      <div className={styles.check}>
        <input
          type="checkbox"
          id={ids.checkbox}
          name="location"
          checked={enabled}
          aria-describedby={checkboxDescribedBy}
          aria-invalid={showFieldError ? true : undefined}
          {...(enabled ? { 'aria-controls': ids.panel } : {})}
          onChange={(event) => change({ enabled: event.target.checked })}
        />
        <label id={ids.label} htmlFor={ids.checkbox}>
          {t('screen.post-edit.location-on')}
        </label>
        <p className={`field-hint ${styles.checkHint}`} id={ids.hint}>
          {t('screen.post-edit.location-hint')}
        </p>
      </div>

      {enabled && (
        <div
          id={ids.panel}
          className={styles.panel}
          role="group"
          aria-labelledby={ids.label}
          aria-invalid={showFieldError ? true : undefined}
          aria-describedby={showFieldError ? ids.error : undefined}
        >
          <LeafletMap mode="picker" point={point} domestic={!abroad} onPick={pick} label={t('location.map.label')} config={mapConfig} />
          <div className="l-cluster">
            <button type="button" data-variant="secondary" onClick={requestCurrentLocation} disabled={locating}>
              {t('location.current')}
            </button>
          </div>
          <p className={styles.text} role="status">
            {status()}
          </p>
          {showFieldError && (
            // 確かめの誤りは、出たときに読み上げる（フォームの誤りは要約が読み上げる）
            <p className={`field-error ${styles.text}`} id={ids.error} {...(formFieldError === null ? { role: 'alert' } : {})}>
              {t(fieldError)}
            </p>
          )}
          {geolocationFailed && (
            <p className={`field-error ${styles.text}`} role="alert">
              {t('location.error.geolocation-failed')}
            </p>
          )}
          <PrecisionField
            value={precision}
            onChange={(next) => change({ precision: next })}
            error={precisionError}
            idPrefix={ids.precision}
            {...(preview.kind === 'placed' && preview.abroad ? { note: t('location.abroad-note') } : {})}
          />
        </div>
      )}
    </div>
  );
}
