'use client';
// 投稿の作成と編集のフォーム（design.md の「PostForm」、1.1–1.3、1.5、1.7、1.10、2.3–2.5、2.8、11.4、14.6）。
// 対象日（min と max、選べる範囲の説明）、本文、公開範囲のチェックボックスを置く。
// 送る前に共有の規則（isAllowedTargetDate、checkPostBody）で確かめ、誤りなら送らずに、欄の直下と
// フォームの先頭の要約に出す。欄の誤りは aria-invalid と aria-describedby で欄に結び付け、要約には欄への導線を並べて
// フォーカスを移す（読み上げでもわかるようにする）。
// 編集で対象日を変えないときは、今日より前の対象日のまま保存できる（2.4）。変えたときだけ範囲で確かめる（2.3）。
// 成功したら、作成でも編集でも詳細へ移る（1.9）。失敗と回数の上限では、入力を保ったまま文言を出す（1.10、2.8、11.4）。
// 公開範囲の後に、080 の位置の欄（LocationField）を置く。欄の値はこのフォームが持ち、送る前に toLocationInput で
// 位置の入力にする（オフなら null で位置を外す。オンで地点がなければ欄の誤り）。位置の誤り（送る前の検査か、
// サーバの fields.location）もほかの欄と同じく要約に並べ、導線の先は「投稿に位置情報を付ける」にする (080 の 1.9、13.3)。
// 構造はモック集の screens/post-edit.html に合わせる（モック用の注記は出さない）
import type { MessageKey } from '@menehune/i18n';
import { checkPostBody, isAllowedTargetDate, targetDateRange, type IsoDate } from '@menehune/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { useFormatDate, useT } from '../../platform/i18n-client';
import { LocationField, toLocationInput, type LocationFieldValue, type MapConfig } from '../post-location-weather';
import { createPost, updatePost, type PostInput } from './client-api';
import { postDetailPath } from './PostCard';
import styles from './PostForm.module.css';

export interface PostFormProps {
  /** 編集する投稿の id。作成のときは渡さない */
  postId?: string;
  /** 入力の初期値（作成は既定の公開範囲と対象日、編集は保存した値） */
  initial: PostInput;
  /** 位置の欄の初期値（作成はオフで会員の既定の精度、編集は保存した地点と精度。080 の 1.2、1.11、2.2） */
  initialLocation: LocationFieldValue;
  /** 地図の設定（サーバの環境変数から、ページが読んで渡す） */
  mapConfig: MapConfig;
  /** 今日（JST）。サーバの描画で決めて渡す（描画とブラウザで日付がずれないように） */
  today: IsoDate;
}

type Field = 'targetDate' | 'body' | 'location';
type FieldErrors = Partial<Record<Field, MessageKey>>;

/** 要約に並べる順（DOM の欄の順） */
const FIELD_ORDER: readonly Field[] = ['targetDate', 'body', 'location'];

const BODY_ERROR_KEYS = { empty: 'post.error.body-empty', 'too-long': 'post.error.body-too-long' } as const;

export function PostForm({ postId, initial, initialLocation, mapConfig, today }: PostFormProps) {
  const t = useT();
  const formatDate = useFormatDate();
  const id = useId();
  const router = useRouter();
  const [values, setValues] = useState<PostInput>(initial);
  const [location, setLocation] = useState<LocationFieldValue>(initialLocation);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<MessageKey | null>(null);
  // 誤りを出すたびに増やし、描画のあとで要約にフォーカスを移す
  const [shownErrors, setShownErrors] = useState(0);
  const sendingRef = useRef(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const fieldRefs = { targetDate: useRef<HTMLInputElement>(null), body: useRef<HTMLTextAreaElement>(null) };

  const isEdit = postId !== undefined;
  const range = targetDateRange(today);
  // 編集で保存した対象日が今日より前なら、その日を選び直せるように min を下げる（2.4）
  const min = isEdit && initial.targetDate < range.from ? initial.targetDate : range.from;
  // 位置の欄の id は LocationField の idPrefix（チェックボックスの id、欄の誤りは `{idPrefix}-error`）
  const fieldIds: Record<Field, string> = { targetDate: `${id}-target-date`, body: `${id}-body`, location: `${id}-location` };
  const errorId = (field: Field) => `${fieldIds[field]}-error`;
  const dateHintId = `${fieldIds.targetDate}-hint`;
  const guestId = `${id}-guest-visible`;
  const guestHintId = `${guestId}-hint`;

  useEffect(() => {
    if (shownErrors > 0) summaryRef.current?.focus();
  }, [shownErrors]);

  function change(next: Partial<PostInput>): void {
    setValues((current) => ({ ...current, ...next }));
  }

  /** 送る前の確かめ。通れば送る値（前後の空白を除いた本文）を返す */
  function validate(): { input: PostInput } | { errors: FieldErrors } {
    const found: FieldErrors = {};
    // 編集で対象日を変えないときは、範囲で確かめない（2.4）
    const keepsDate = isEdit && values.targetDate === initial.targetDate;
    if (!keepsDate && !isAllowedTargetDate(values.targetDate, today)) found.targetDate = 'post.error.target-date';
    const body = checkPostBody(values.body);
    if (!body.ok) found.body = BODY_ERROR_KEYS[body.reason];
    // オンで地点がなければ送らない (080 の 1.9)
    const place = toLocationInput(location);
    if (!place.ok) found.location = place.error;
    if (!body.ok || !place.ok || found.targetDate !== undefined) return { errors: found };
    return { input: { ...values, body: body.value, location: place.input } };
  }

  function showErrors(found: FieldErrors): void {
    setErrors(found);
    setShownErrors((count) => count + 1);
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (sendingRef.current) return;
    setFailure(null);
    const checked = validate();
    if ('errors' in checked) {
      // 誤りなら送らず、入力を保つ (1.7)
      showErrors(checked.errors);
      return;
    }
    setErrors({});
    sendingRef.current = true;
    const result = isEdit ? await updatePost(postId, checked.input) : await createPost(checked.input);
    sendingRef.current = false;
    if (!result.ok) {
      // 入力はそのまま保つ (1.10, 2.8, 11.4)
      if (result.kind === 'fields') showErrors(result.fields);
      else setFailure(result.messageKey);
      return;
    }
    router.push(postDetailPath(result.value.id));
  }

  function focusField(event: MouseEvent<HTMLAnchorElement>, field: Field): void {
    event.preventDefault();
    // 位置の欄は LocationField の中にあるので、id（チェックボックス）で探す
    const target = field === 'location' ? document.getElementById(fieldIds.location) : fieldRefs[field].current;
    target?.focus();
  }

  const listed = FIELD_ORDER.flatMap((field) => {
    const key = errors[field];
    return key === undefined ? [] : [{ field, key }];
  });
  const describedBy = (field: Field, hintId?: string) =>
    [hintId, errors[field] !== undefined ? errorId(field) : undefined].filter(Boolean).join(' ') || undefined;

  return (
    <form className="l-stack" noValidate onSubmit={(event) => void submit(event)}>
      {listed.length > 0 && (
        <div ref={summaryRef} className={`l-stack ${styles.summary}`} role="alert" tabIndex={-1}>
          <p>{t('error.validation')}</p>
          <ul>
            {listed.map(({ field, key }) => (
              <li key={field}>
                <a href={`#${fieldIds[field]}`} onClick={(event) => focusField(event, field)}>
                  {t(key)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="field">
        <label htmlFor={fieldIds.targetDate}>{t('screen.post-edit.target-date')}</label>
        <input
          ref={fieldRefs.targetDate}
          type="date"
          id={fieldIds.targetDate}
          name="target-date"
          min={min}
          max={range.to}
          value={values.targetDate}
          aria-invalid={errors.targetDate !== undefined ? true : undefined}
          aria-describedby={describedBy('targetDate', dateHintId)}
          onChange={(event) => change({ targetDate: event.target.value })}
        />
        <p className={`field-hint ${styles.text}`} id={dateHintId}>
          {t('post.target-date-range', { from: formatDate(range.from, 'date-long'), to: formatDate(range.to, 'date-long') })}
        </p>
        {errors.targetDate !== undefined && (
          <p className={`field-error ${styles.text}`} id={errorId('targetDate')}>
            {t(errors.targetDate)}
          </p>
        )}
      </div>

      <div className="field">
        <label htmlFor={fieldIds.body}>{t('screen.post-edit.body')}</label>
        <textarea
          ref={fieldRefs.body}
          className={styles.body}
          id={fieldIds.body}
          name="body"
          rows={12}
          value={values.body}
          aria-invalid={errors.body !== undefined ? true : undefined}
          aria-describedby={describedBy('body')}
          onChange={(event) => change({ body: event.target.value })}
        />
        {errors.body !== undefined && (
          <p className={`field-error ${styles.text}`} id={errorId('body')}>
            {t(errors.body)}
          </p>
        )}
      </div>

      <div className={styles.check}>
        <input
          type="checkbox"
          id={guestId}
          name="guest-visible"
          checked={values.guestVisible}
          aria-describedby={guestHintId}
          onChange={(event) => change({ guestVisible: event.target.checked })}
        />
        <label htmlFor={guestId}>{t('screen.post-edit.guest-visible')}</label>
        <p className={`field-hint ${styles.checkHint}`} id={guestHintId}>
          {t('screen.post-edit.guest-visible-hint')}
        </p>
      </div>

      <LocationField
        value={location}
        onChange={setLocation}
        error={errors.location ?? null}
        idPrefix={fieldIds.location}
        mapConfig={mapConfig}
      />

      <div className="l-stack">
        <div className="l-cluster">
          <button type="submit">{t(isEdit ? 'button.save' : 'button.post')}</button>
          <Link className="button" data-variant="secondary" href={isEdit ? postDetailPath(postId) : '/my-posts'}>
            {t('button.cancel')}
          </Link>
        </div>
        {failure !== null && (
          <p className={styles.error} role="alert">
            {t(failure)}
          </p>
        )}
      </div>
    </form>
  );
}
