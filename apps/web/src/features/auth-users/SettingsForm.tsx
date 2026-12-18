'use client';
// 設定の画面の入力と保存（design.md の「SettingsForm」、6.3–6.5、6.7–6.10、8.1、8.3、8.5、8.7）。
// プロフィール（表示名）、投稿の既定値（公開範囲の 2 択と位置の精度の 5 段階）、お知らせ（返信のお知らせ）の
// 3 つの区画の入力を 1 つのフォームの状態に持ち、保存のボタンでだけ PUT /api/me/settings を呼ぶ（6.8、6.9）。
// 表示（言語とテーマ）の区画は、DOM の順ではプロフィールと投稿の既定値の間に置くが、フォームの状態には含めない
// （選ぶとすぐに切り替わる。7.3）。
// 送る前に表示名を checkDisplayName で検査し、誤りなら送らずに入力欄の近くに条件を出す（6.3、6.4）。
// 成功で「保存しました。」を出し、router.refresh() でヘッダーの表示名を新しくする。失敗では入力を保ったまま、
// 保存できなかったことを出す（6.10）
import type { MessageKey } from '@menehune/i18n';
import { checkDisplayName, isApiErrorBody, type LocationPrecision } from '@menehune/shared';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { getBrowserApiClient } from '../../platform/api-client';
import { useT } from '../../platform/i18n-client';
import type { MeView } from '../../platform/member';
import { PrecisionPicker } from './PrecisionPicker';
import { SETTINGS_SECTION_IDS, SettingsSection } from './SettingsSection';
import styles from './SettingsForm.module.css';

export interface SettingsFormProps {
  /** 会員（入力の初期値） */
  member: MeView;
  /** 表示の区画（プロフィールと投稿の既定値の間に置く。フォームの状態には含めない） */
  appearance: ReactNode;
}

interface FormValues {
  displayName: string;
  defaultGuestVisible: boolean;
  defaultLocationPrecision: LocationPrecision;
  replyNotices: boolean;
}

type SaveResult = 'saved' | 'failed' | 'invalid';

const STATUS_KEYS = { saved: 'status.saved', failed: 'screen.settings.save-failed' } as const satisfies Record<string, MessageKey>;

function initialValues(member: MeView): FormValues {
  return {
    displayName: member.displayName,
    defaultGuestVisible: member.settings.defaultGuestVisible,
    defaultLocationPrecision: member.settings.defaultLocationPrecision,
    replyNotices: member.settings.replyNotices,
  };
}

/** 設定を保存する。表示名の誤り（400 の fields.displayName。設計の API の契約）は invalid、それ以外の失敗と通信の失敗は failed */
async function saveSettings(values: FormValues): Promise<{ result: 'saved'; member: MeView } | { result: Exclude<SaveResult, 'saved'> }> {
  try {
    const res = await getBrowserApiClient().api.me.settings.$put({ json: values });
    if (res.ok) {
      const body = await res.json();
      return { result: 'saved', member: body.member };
    }
    const body: unknown = await res.json().catch(() => null);
    if (isApiErrorBody(body) && body.error.fields?.['displayName'] !== undefined) return { result: 'invalid' };
    return { result: 'failed' };
  } catch {
    return { result: 'failed' };
  }
}

export function SettingsForm({ member, appearance }: SettingsFormProps) {
  const t = useT();
  const id = useId();
  const router = useRouter();
  const [values, setValues] = useState<FormValues>(() => initialValues(member));
  const [nameInvalid, setNameInvalid] = useState(false);
  const [status, setStatus] = useState<keyof typeof STATUS_KEYS | null>(null);
  const savingRef = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const nameId = `${id}-display-name`;
  const nameHintId = `${nameId}-hint`;
  const nameErrorId = `${nameId}-error`;
  const replyId = `${id}-reply-notices`;
  const replyHintId = `${replyId}-hint`;
  const guestVisibleName = `${id}-guest-visible`;

  /** 入力を変えたら、前の保存の結果の表示を消す（保存まで反映しない。6.9） */
  function change(next: Partial<FormValues>): void {
    setValues((current) => ({ ...current, ...next }));
    setStatus(null);
  }

  function showNameError(): void {
    setNameInvalid(true);
    nameRef.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (savingRef.current) return;
    setStatus(null);
    const checked = checkDisplayName(values.displayName);
    if (!checked.ok) {
      // 誤りなら送らない（6.4）
      showNameError();
      return;
    }
    setNameInvalid(false);
    savingRef.current = true;
    const saved = await saveSettings({ ...values, displayName: checked.value });
    savingRef.current = false;
    if (saved.result !== 'saved') {
      if (saved.result === 'invalid') showNameError();
      // 入力はそのまま保つ（6.10）
      else setStatus('failed');
      return;
    }
    // 前後の空白を除いた、保存した値を入力欄に戻す（6.5）
    setValues(initialValues(saved.member));
    setStatus('saved');
    // ヘッダーの表示名を新しくする
    router.refresh();
  }

  return (
    <form className="l-stack" noValidate onSubmit={(event) => void submit(event)}>
      <SettingsSection id={SETTINGS_SECTION_IDS.profile} title={t('screen.settings.profile')}>
        <div className="field">
          <label htmlFor={nameId}>{t('screen.settings.display-name')}</label>
          <input
            ref={nameRef}
            type="text"
            id={nameId}
            name="display-name"
            autoComplete="nickname"
            value={values.displayName}
            aria-invalid={nameInvalid ? true : undefined}
            aria-describedby={nameInvalid ? `${nameHintId} ${nameErrorId}` : nameHintId}
            onChange={(event) => change({ displayName: event.target.value })}
          />
          <p className={`field-hint ${styles.text}`} id={nameHintId}>
            {t('screen.settings.display-name-hint')}
          </p>
          {nameInvalid && (
            <p className={`field-error ${styles.text}`} id={nameErrorId}>
              {t('auth.display-name.invalid')}
            </p>
          )}
        </div>
      </SettingsSection>

      {appearance}

      <SettingsSection id={SETTINGS_SECTION_IDS.postDefaults} title={t('screen.settings.post-defaults')}>
        <p className="field-hint">{t('screen.settings.post-defaults-hint')}</p>
        <fieldset className={styles.choices}>
          <legend>{t('screen.settings.guest-visible')}</legend>
          {([true, false] as const).map((visible) => {
            const optionId = `${guestVisibleName}-${visible ? 'yes' : 'no'}`;
            return (
              <div className={styles.check} key={optionId}>
                <input
                  type="radio"
                  id={optionId}
                  name={guestVisibleName}
                  value={visible ? 'yes' : 'no'}
                  checked={values.defaultGuestVisible === visible}
                  onChange={() => change({ defaultGuestVisible: visible })}
                />
                <label htmlFor={optionId}>{t(visible ? 'screen.settings.guest-visible-yes' : 'screen.settings.guest-visible-no')}</label>
              </div>
            );
          })}
        </fieldset>
        <PrecisionPicker value={values.defaultLocationPrecision} onChange={(precision) => change({ defaultLocationPrecision: precision })} />
      </SettingsSection>

      <SettingsSection id={SETTINGS_SECTION_IDS.notices} title={t('notice.label')}>
        <div className={styles.check}>
          <input
            type="checkbox"
            id={replyId}
            name="reply-notices"
            checked={values.replyNotices}
            aria-describedby={replyHintId}
            onChange={(event) => change({ replyNotices: event.target.checked })}
          />
          <label htmlFor={replyId}>{t('screen.settings.reply-notices')}</label>
          <p className={`field-hint ${styles.checkHint}`} id={replyHintId}>
            {t('screen.settings.reply-notices-hint')}
          </p>
        </div>
      </SettingsSection>

      <div className="l-stack">
        <p className="l-cluster">
          <button type="submit">{t('button.save')}</button>
        </p>
        {/* 読み上げに知らせるため、領域は最初から置き、文だけを入れ替える */}
        <p className={styles.status} role="status">
          {status === null ? '' : t(STATUS_KEYS[status])}
        </p>
      </div>
    </form>
  );
}
