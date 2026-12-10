// API のエラーの応答から、画面に出す文言のキーを決める（design.md の「ApiErrorMapping」、10.5、11.2）
import { DEFAULT_LOCALE, loadMessages, type MessageKey } from '@menehune/i18n';
import { isApiErrorBody } from '@menehune/shared';

/** データを取得できなかった旨。共通の形でない応答と、辞書にないキーはこれにする */
const FALLBACK: MessageKey = 'error.fetch';

// MessageKey は基準の言語（ja）の辞書のキーから作るので、その辞書にあるかで確かめる
const baseMessages = loadMessages(DEFAULT_LOCALE);

function isMessageKey(key: string): key is MessageKey {
  return Object.hasOwn(baseMessages, key);
}

/**
 * 共通の形（ApiErrorBody）で辞書にあるキーならそのキー、それ以外は 'error.fetch'。
 * 回数の超過は、応答のキーによらず「時間をおいて」の 'error.rate-limited' (11.2)
 */
export function apiErrorMessageKey(body: unknown): MessageKey {
  if (!isApiErrorBody(body)) return FALLBACK;
  if (body.error.code === 'rate_limited') return 'error.rate-limited';
  return isMessageKey(body.error.messageKey) ? body.error.messageKey : FALLBACK;
}

/** エラーの応答の本文を読んでキーを決める。JSON として読めない本文は 'error.fetch' */
export async function readApiErrorMessageKey(res: Response): Promise<MessageKey> {
  try {
    return apiErrorMessageKey(await res.json());
  } catch {
    return FALLBACK;
  }
}
