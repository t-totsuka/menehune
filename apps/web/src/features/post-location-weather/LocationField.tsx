'use client';
// フォームの位置の欄（design.md「LocationField / PrecisionField」の LocationField）(1.1–1.9, 1.11, 2.1–2.5, 13.3, 13.4)。
// 「投稿に位置情報を付ける」のチェックボックスを置き、オンのときだけ、地点を選ぶ地図、「現在地を使う」、
// 地点の状態（読み上げの領域）、公開精度の折りたたみ、公開の説明を出す (1.1, 1.3)。値は投稿のフォームが持つ。
// - 「現在地を使う」は押したときだけブラウザの位置情報を求める (1.4, 1.8)。得られなければ欄の下に出し、地点は変えない (1.5)。
//   得た地点は、位置の入力の決まり（小数 6 桁まで）に合わせて地図と同じく 6 桁にする
// - 地点か精度が変わったら 400 ms 待ってから地点を確かめ、地名を読み上げの領域に「地点を {地名} に置きました」と出す (13.4)。
//   国外なら国として公開する注記を精度の近くに出し (2.5)、地図の最大の縮尺を国外の上限にする (5.4)。
//   陸から遠ければ（範囲の外も）欄の誤りにする (1.14)。
//   編集を開いたときの初めの確かめ（保存した地点）は読み上げの文を変えず、結果は国外の注記と地図にだけ使う。
//   国外の注記は、国外と確かめた地点がいまの地点と同じときだけ出す（精度だけを変えて確かめ直すあいだは消さず、
//   別の地点では、その確かめが国外と返すまで出さない）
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

/** 確かめの対象（オンとオフ、地点、精度）を比べるための文字列 */
const keyOf = (value: LocationFieldValue): string =>
  JSON.stringify([value.enabled, value.point?.latitude, value.point?.longitude, value.precision]);

const round = (value: number): number => Number(value.toFixed(POINT_DECIMALS));

export function LocationField({ value, onChange, error, idPrefix, mapConfig }: LocationFieldProps) {
  const t = useT();
  const locale = useLocale();
  const [preview, setPreview] = useState<PreviewState>({ kind: 'idle' });
  // 直近に確かめた地点が国外か。地点を確かめ直すあいだも保ち、地図の縮尺の上限を行き来させない
  const [abroad, setAbroad] = useState(false);
  // 国外と確かめた地点（国内なら null）。国外の注記は、この地点がいまの地点と同じときだけ出す (2.5)
  const [abroadAt, setAbroadAt] = useState<LatLon | null>(null);
  const [locating, setLocating] = useState(false);
  const [geolocationFailed, setGeolocationFailed] = useState(false);
  // 現在地の応答のときに、最新の値と onChange を読む
  const latest = useRef({ value, onChange });
  // 開いたときの値（地点がある編集）。この値のままの確かめは読み上げない。一度でも変われば読み上げる (13.4)
  const initialKey = useRef(value.enabled && value.point !== null ? keyOf(value) : null);
  const [quiet, setQuiet] = useState(initialKey.current !== null);
  useEffect(() => {
    latest.current = { value, onChange };
  });

  const { enabled, point, precision } = value;
  const latitude = point?.latitude;
  const longitude = point?.longitude;

  // 地点か精度が変わったら、少し待ってから確かめる。続けて変わったら前の待ちと呼び出しを取り消す (13.4)
  useEffect(() => {
    if (initialKey.current !== null && keyOf({ enabled, point: latitude === undefined || longitude === undefined ? null : { latitude, longitude }, precision }) !== initialKey.current) {
      initialKey.current = null;
      setQuiet(false);
    }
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
          setAbroadAt(outcome.value.abroad ? { latitude, longitude } : null);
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
  const toggle = (on: boolean) => {
    // オフにしたら現在地の失敗の文を消す（オンに戻したときに古い文を出さない）
    if (!on) setGeolocationFailed(false);
    change({ enabled: on });
  };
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
  const showAbroadNote =
    abroadAt !== null && point !== null && abroadAt.latitude === point.latitude && abroadAt.longitude === point.longitude;

  const status = (): string => {
    // 開いたときの確かめは読み上げない（結果は注記と地図にだけ使う）
    if (quiet && !locating && preview.kind !== 'message') return '';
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
          onChange={(event) => toggle(event.target.checked)}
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
            {...(showAbroadNote ? { note: t('location.abroad-note') } : {})}
          />
        </div>
      )}
    </div>
  );
}
