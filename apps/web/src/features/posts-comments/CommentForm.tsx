'use client';
// コメントと返信の入力（design.md の「CommentForm」、7.3、7.4、7.5、7.6、7.14、11.4、14.6）。
// 送る前に共有の規則（checkCommentBody）で確かめ、誤りなら送らずに、欄の直下に誤りを出す。誤りは aria-invalid と
// aria-describedby で欄に結び付け、欄にフォーカスを置いて読み上げでもわかるようにする（060 の SettingsForm と同じ）。
// 送れたら欄を空にし、router.refresh() で画面を読み直してから、新しいコメントの id を onPosted で知らせる
// （呼ぶ側がその位置へ移る）。失敗と回数の上限では、入力を保ったまま、文言を欄の外（role="alert"）に出す
import type { MessageKey } from '@menehune/i18n';
import { checkCommentBody } from '@menehune/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useT } from '../../platform/i18n-client';
import { addComment } from './client-api';
import styles from './CommentForm.module.css';

export interface CommentFormProps {
  /** コメントを付ける投稿の id */
  postId: string;
  /** 返信なら返信先のコメントの id。投稿へのコメントは null */
  parentId: string | null;
  /** 欄のラベル（訳した文字） */
  label: string;
  /** 送れたときに、新しいコメントの id で呼ぶ */
  onPosted: (commentId: string) => void;
  /** 渡すと、キャンセルのボタンを出す（返信の入力欄を閉じる） */
  onCancel?: () => void;
  /** 開いたときに欄にフォーカスを置く（返信の入力欄） */
  autoFocus?: boolean;
}

const BODY_ERROR_KEYS = { empty: 'comment.error.body-empty', 'too-long': 'comment.error.body-too-long' } as const;

export function CommentForm({ postId, parentId, label, onPosted, onCancel, autoFocus = false }: CommentFormProps) {
  const t = useT();
  const id = useId();
  const router = useRouter();
  const [body, setBody] = useState('');
  const [fieldError, setFieldError] = useState<MessageKey | null>(null);
  const [failure, setFailure] = useState<MessageKey | null>(null);
  const sendingRef = useRef(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const bodyId = `${id}-body`;
  const errorId = `${bodyId}-error`;

  useEffect(() => {
    if (autoFocus) bodyRef.current?.focus();
  }, [autoFocus]);

  function showFieldError(key: MessageKey): void {
    setFieldError(key);
    bodyRef.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (sendingRef.current) return;
    setFailure(null);
    const checked = checkCommentBody(body);
    if (!checked.ok) {
      // 誤りなら送らず、入力を保つ (7.4)
      showFieldError(BODY_ERROR_KEYS[checked.reason]);
      return;
    }
    setFieldError(null);
    sendingRef.current = true;
    const result = await addComment(postId, checked.value, parentId);
    sendingRef.current = false;
    if (!result.ok) {
      // 入力はそのまま保つ (7.14, 11.4)
      if (result.kind === 'fields' && result.fields.body !== undefined) showFieldError(result.fields.body);
      else setFailure(result.kind === 'message' ? result.messageKey : 'comment.error.save-failed');
      return;
    }
    setBody('');
    router.refresh();
    onPosted(result.value.id);
  }

  return (
    <form className="l-stack" noValidate onSubmit={(event) => void submit(event)}>
      <div className="field">
        <label htmlFor={bodyId}>{label}</label>
        <textarea
          ref={bodyRef}
          id={bodyId}
          name="body"
          rows={3}
          value={body}
          aria-invalid={fieldError !== null ? true : undefined}
          aria-describedby={fieldError !== null ? errorId : undefined}
          onChange={(event) => setBody(event.target.value)}
        />
        {fieldError !== null && (
          <p className={`field-error ${styles.text}`} id={errorId}>
            {t(fieldError)}
          </p>
        )}
      </div>
      <div className="l-cluster">
        <button type="submit">{t('button.submit')}</button>
        {onCancel !== undefined && (
          <button type="button" data-variant="secondary" onClick={onCancel}>
            {t('button.cancel')}
          </button>
        )}
      </div>
      {failure !== null && (
        <p className={styles.error} role="alert">
          {t(failure)}
        </p>
      )}
    </form>
  );
}
