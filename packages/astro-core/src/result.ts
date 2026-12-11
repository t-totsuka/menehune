// 計算の失敗の型（design.md「AstroResult と ZonedTime」）。astro-core の関数は例外を投げず、
// 成功か AstroError の判別共用体を返す。API は invalid-input も not-computable も入力の誤り
// （bad_request）として返す (4.5, 9.3)

export type AstroErrorCode = 'invalid-input' | 'not-computable';

export interface AstroError {
  readonly code: AstroErrorCode;
  /** 英語。ログ用で、利用者には見せない */
  readonly detail: string;
}

export type AstroResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: AstroError };

/** 例外の値を、ログに書ける英語の文にする。astronomy-engine は Error でなく文字列を投げる */
function describeThrown(thrown: unknown): string {
  if (typeof thrown === 'string') return thrown;
  if (thrown instanceof Error) return `${thrown.name}: ${thrown.message}`;
  return String(thrown);
}

/**
 * fn を実行し、投げられたものは種類を問わず not-computable に包む (9.3)。
 * ライブラリが計算できない日付（範囲の外など）で投げる文字列の例外を、ここで型にする
 */
export function attempt<T>(fn: () => T): AstroResult<T> {
  try {
    return { ok: true, value: fn() };
  } catch (thrown) {
    return { ok: false, error: { code: 'not-computable', detail: describeThrown(thrown) } };
  }
}
