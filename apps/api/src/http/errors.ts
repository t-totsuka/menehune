// API の共通のエラーの応答（design.md の「ApiErrors」、10.3、10.4）。
// どのエラーも ApiErrorBody と、そのコードの状態コードで答える（正本は @menehune/shared の
// ERROR_HTTP_STATUS）。想定外の例外は `internal` にし、その文、スタック、SQL、接続先はログにだけ出して、
// 応答には入れない
import type { MessageKey } from '@menehune/i18n';
import { ERROR_HTTP_STATUS, type ApiErrorBody, type ErrorCode } from '@menehune/shared';
import type { Context, ErrorHandler, NotFoundHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Logger } from './logger';

export interface ApiErrorExtra {
  retryAfterSeconds?: number;
  fields?: Readonly<Record<string, MessageKey>>;
}

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly messageKey: MessageKey;
  readonly extra: ApiErrorExtra | undefined;

  constructor(code: ErrorCode, messageKey: MessageKey, extra?: ApiErrorExtra) {
    super(`${code}: ${messageKey}`);
    this.name = 'ApiError';
    this.code = code;
    this.messageKey = messageKey;
    this.extra = extra;
  }
}

/** 文言のキーを持たないエラー（Hono 自身の HTTPException など）に出す文言 */
const DEFAULT_MESSAGE_KEYS: Readonly<Record<ErrorCode, MessageKey>> = {
  bad_request: 'error.validation',
  unauthorized: 'error.login-required',
  forbidden: 'error.no-permission',
  not_found: 'error.not-found',
  conflict: 'error.fetch',
  rate_limited: 'error.rate-limited',
  internal: 'error.server',
  unavailable: 'error.fetch',
};

/** エラーの応答の本文 */
export function errorBody(code: ErrorCode, messageKey: MessageKey, extra?: ApiErrorExtra): ApiErrorBody {
  return {
    error: {
      code,
      messageKey,
      ...(extra?.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: extra.retryAfterSeconds }),
      ...(extra?.fields === undefined ? {} : { fields: extra.fields }),
    },
  };
}

/** ApiError を、その状態コードと本文で答える */
export function errorResponse(c: Context, error: ApiError): Response {
  return c.json(errorBody(error.code, error.messageKey, error.extra), ERROR_HTTP_STATUS[error.code]);
}

const codeOfStatus = (status: number): ErrorCode | undefined =>
  (Object.keys(ERROR_HTTP_STATUS) as ErrorCode[]).find((code) => ERROR_HTTP_STATUS[code] === status);

/** app.onError に渡す */
export function errorHandler(logger: Logger): ErrorHandler {
  return (err, c) => {
    if (err instanceof ApiError) return errorResponse(c, err);
    if (err instanceof HTTPException) {
      // 表にない 4xx（Hono の bodyLimit の 413 など）は、送り手の誤りとして 400 bad_request にする。
      // 想定外のエラーではないので記録しない。表にない 5xx は、下の internal にする
      const code = codeOfStatus(err.status) ?? (err.status >= 400 && err.status < 500 ? 'bad_request' : undefined);
      if (code !== undefined && code !== 'internal') return errorResponse(c, new ApiError(code, DEFAULT_MESSAGE_KEYS[code]));
    }
    logger.error('unhandled error', { method: c.req.method, path: c.req.path, err });
    return errorResponse(c, new ApiError('internal', DEFAULT_MESSAGE_KEYS.internal));
  };
}

/** app.notFound に渡す */
export const handleNotFound: NotFoundHandler = (c) => errorResponse(c, new ApiError('not_found', DEFAULT_MESSAGE_KEYS.not_found));

interface ValidationResult {
  success: boolean;
  error?: { issues: readonly { path: readonly PropertyKey[] }[] };
}

/**
 * zValidator に渡す hook。検査に通らない入力を、誤った欄を付けた 400 bad_request にする
 * （zValidator('json', schema, validationHook)）
 */
export function validationHook(result: ValidationResult): void {
  if (result.success) return;
  const fields: Record<string, MessageKey> = {};
  for (const issue of result.error?.issues ?? []) fields[issue.path.map(String).join('.') || '_'] = 'error.validation';
  throw new ApiError('bad_request', 'error.validation', { fields });
}
