'use client';
// 日時と地点と限界等級の入力（design.md「ConditionsForm」）(2.1, 2.4, 3.1–3.4, 3.7, 3.8, 6.2)。
// 入力欄の文字列を手元に持ち、確定（submit、プリセットの選択、現在地の成功、限界等級の選択）のときに
// validateForm で検証して onCommit に渡す。限界等級は onLimitChange で別に渡す（取り直さない、6.3）。
// 取り直しと URL は呼ぶ側（StarChart）が受け持つ
import { MAGNITUDE_LIMITS, type MagnitudeLimit } from '@menehune/star-catalog';
import type { MessageKey } from '@menehune/i18n';
import { useId, useState, type FormEvent } from 'react';
import { useT } from '../../platform/i18n-client';
import { roundCoordinate, validateForm, type ChartConditions, type ChartPlace, type FormErrors } from './conditions';
import { PREFECTURE_CAPITALS, prefectureCapital } from './presets';
import styles from './ConditionsForm.module.css';

export interface ConditionsFormProps {
  /** 確定している条件。替わると入力欄をこの条件にする */
  readonly conditions: ChartConditions;
  /** 日時か地点の確定（submit、プリセット、現在地） */
  readonly onCommit: (next: ChartConditions) => void;
  /** 限界等級の選択。まだ確定していない日時と地点の入力はそのまま残す */
  readonly onLimitChange: (limit: MagnitudeLimit) => void;
}

interface FormState {
  readonly at: string;
  readonly latitude: string;
  readonly longitude: string;
  readonly place: ChartPlace;
}

/** 現在地の打ち切り（3.8） */
const GEOLOCATION_TIMEOUT_MS = 10_000;

const LIMIT_LABEL: Readonly<Record<MagnitudeLimit, MessageKey>> = {
  4: 'screen.star-chart.limit.4',
  5: 'screen.star-chart.limit.5',
  6.5: 'screen.star-chart.limit.6-5',
};

const stateOf = (conditions: ChartConditions): FormState => ({
  at: conditions.at,
  latitude: String(conditions.latitude),
  longitude: String(conditions.longitude),
  place: conditions.place,
});

/** 入力欄を作り直す基準（限界等級は含めない。限界等級だけの変更で未確定の入力を消さない） */
const syncKeyOf = ({ at, latitude, longitude, place }: ChartConditions): string => JSON.stringify([at, latitude, longitude, place]);

export function ConditionsForm({ conditions, onCommit, onLimitChange }: ConditionsFormProps) {
  const t = useT();
  const id = useId();
  const ids = {
    at: `${id}-at`,
    atHint: `${id}-at-hint`,
    atError: `${id}-at-error`,
    lat: `${id}-lat`,
    latError: `${id}-lat-error`,
    lon: `${id}-lon`,
    lonError: `${id}-lon-error`,
    coordinatesHint: `${id}-coordinates-hint`,
    placeHint: `${id}-place-hint`,
    preset: `${id}-preset`,
    limit: `${id}-limit`,
  };
  const [form, setForm] = useState<FormState>(() => stateOf(conditions));
  const [errors, setErrors] = useState<FormErrors>({});
  const [geolocationFailed, setGeolocationFailed] = useState(false);
  const [locating, setLocating] = useState(false);

  // 確定した日時か地点が替わったら（取り直しの成功）、入力欄をその条件にする（描画中の状態の調整）
  const syncKey = syncKeyOf(conditions);
  const [syncedKey, setSyncedKey] = useState(syncKey);
  if (syncKey !== syncedKey) {
    setSyncedKey(syncKey);
    setForm(stateOf(conditions));
    setErrors({});
  }

  /** 検証して確定する。誤りがあれば欄に出して確定しない */
  const commit = (next: FormState) => {
    setGeolocationFailed(false);
    const result = validateForm({ ...next, limit: conditions.limit });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onCommit(result.conditions);
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    commit(form);
  };

  /** 手で緯度経度を変えたら、地点は緯度経度だけ（プリセットや URL の名前ではない） */
  const editCoordinate = (field: 'latitude' | 'longitude', value: string) => {
    setForm((current) => ({ ...current, [field]: value, place: { kind: 'coordinates' } }));
  };

  const onPresetChange = (code: string) => {
    const preset = prefectureCapital(code);
    if (preset === undefined) {
      setForm((current) => ({ ...current, place: { kind: 'coordinates' } }));
      return;
    }
    const next: FormState = { ...form, latitude: String(preset.latitude), longitude: String(preset.longitude), place: { kind: 'preset', code: preset.code } };
    setForm(next);
    commit(next);
  };

  /** 限界等級は選ぶとすぐ渡す（取り直さない、6.3） */
  const onLimitSelect = (value: string) => {
    const limit = MAGNITUDE_LIMITS.find((l) => String(l) === value);
    if (limit !== undefined) onLimitChange(limit);
  };

  const onLocate = () => {
    const geolocation = typeof navigator === 'undefined' ? undefined : navigator.geolocation;
    if (geolocation === undefined || geolocation === null) {
      setGeolocationFailed(true);
      return;
    }
    setLocating(true);
    geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        // 得た値は丸めた後の値しか持たない（3.4）
        const latitude = roundCoordinate(position.coords.latitude);
        const longitude = roundCoordinate(position.coords.longitude);
        const next: FormState = { ...form, latitude: String(latitude), longitude: String(longitude), place: { kind: 'coordinates' } };
        setForm(next);
        commit(next);
      },
      () => {
        setLocating(false);
        setGeolocationFailed(true);
      },
      { enableHighAccuracy: false, timeout: GEOLOCATION_TIMEOUT_MS },
    );
  };

  const describedBy = (...list: (string | false)[]): string => list.filter(Boolean).join(' ');

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      <div className="field">
        <label htmlFor={ids.at}>{t('screen.star-chart.datetime')}</label>
        <input
          id={ids.at}
          type="datetime-local"
          step={60}
          value={form.at}
          onChange={(event) => setForm((current) => ({ ...current, at: event.target.value }))}
          aria-invalid={errors.at ? true : undefined}
          aria-describedby={describedBy(ids.atHint, errors.at !== undefined && ids.atError)}
        />
        <p className="field-hint" id={ids.atHint}>
          {t('screen.star-chart.datetime-hint')}
        </p>
        {errors.at && (
          <p className="field-error" id={ids.atError}>
            {t(errors.at)}
          </p>
        )}
      </div>

      <fieldset className={styles.place} aria-describedby={ids.placeHint}>
        <legend>{t('screen.star-chart.place')}</legend>
        <p className="field-hint" id={ids.placeHint}>
          {t('screen.star-chart.place-hint')}
        </p>
        <div className={styles.coordinates}>
          <div className="field">
            <label htmlFor={ids.lat}>{t('screen.star-chart.latitude')}</label>
            <input
              id={ids.lat}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={form.latitude}
              onChange={(event) => editCoordinate('latitude', event.target.value)}
              aria-invalid={errors.lat ? true : undefined}
              aria-describedby={describedBy(ids.coordinatesHint, errors.lat !== undefined && ids.latError)}
            />
            {errors.lat && (
              <p className="field-error" id={ids.latError}>
                {t(errors.lat)}
              </p>
            )}
          </div>
          <div className="field">
            <label htmlFor={ids.lon}>{t('screen.star-chart.longitude')}</label>
            <input
              id={ids.lon}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={form.longitude}
              onChange={(event) => editCoordinate('longitude', event.target.value)}
              aria-invalid={errors.lon ? true : undefined}
              aria-describedby={describedBy(ids.coordinatesHint, errors.lon !== undefined && ids.lonError)}
            />
            {errors.lon && (
              <p className="field-error" id={ids.lonError}>
                {t(errors.lon)}
              </p>
            )}
          </div>
        </div>
        <p className="field-hint" id={ids.coordinatesHint}>
          {t('screen.star-chart.coordinates-hint')}
        </p>
        <div className={styles.placeActions}>
          <div className="field">
            <label htmlFor={ids.preset}>{t('screen.star-chart.preset')}</label>
            <select id={ids.preset} value={form.place.kind === 'preset' ? form.place.code : ''} onChange={(event) => onPresetChange(event.target.value)}>
              <option value="">{t('screen.star-chart.preset-none')}</option>
              {PREFECTURE_CAPITALS.map(({ code }) => (
                <option key={code} value={code}>
                  {t(`place.capital.${code}`)}
                </option>
              ))}
            </select>
          </div>
          <button type="button" className={styles.locate} onClick={onLocate} disabled={locating}>
            {t('screen.star-chart.current-location')}
          </button>
        </div>
        {geolocationFailed && (
          <p className="field-error" role="alert">
            {t('screen.star-chart.geolocation-failed')}
          </p>
        )}
      </fieldset>

      <div className={styles.bottom}>
        <div className="field">
          <label htmlFor={ids.limit}>{t('screen.star-chart.limit')}</label>
          <select id={ids.limit} value={String(conditions.limit)} onChange={(event) => onLimitSelect(event.target.value)}>
            {MAGNITUDE_LIMITS.map((limit) => (
              <option key={limit} value={String(limit)}>
                {t(LIMIT_LABEL[limit])}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={styles.submit}>
          {t('screen.star-chart.submit')}
        </button>
      </div>
    </form>
  );
}
