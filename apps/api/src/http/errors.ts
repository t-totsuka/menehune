// The common error responses of the API (design.md "ApiErrors", 10.3, 10.4).
// Every error is answered with ApiErrorBody and the status of its code (ERROR_HTTP_STATUS in
// @menehune/shared is the source of truth). An unexpected exception becomes `internal`: its text,
// stack, SQL and connection target go to the log only, never into the response.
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

/** The message shown for an error raised without one (e.g. Hono's own HTTPException). */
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

/** The response body of an error. */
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

/** Answers an ApiError with its status and body. */
export function errorResponse(c: Context, error: ApiError): Response {
  return c.json(errorBody(error.code, error.messageKey, error.extra), ERROR_HTTP_STATUS[error.code]);
}

const codeOfStatus = (status: number): ErrorCode | undefined =>
  (Object.keys(ERROR_HTTP_STATUS) as ErrorCode[]).find((code) => ERROR_HTTP_STATUS[code] === status);

/** For app.onError. */
export function errorHandler(logger: Logger): ErrorHandler {
  return (err, c) => {
    if (err instanceof ApiError) return errorResponse(c, err);
    if (err instanceof HTTPException) {
      const code = codeOfStatus(err.status);
      if (code !== undefined && code !== 'internal') return errorResponse(c, new ApiError(code, DEFAULT_MESSAGE_KEYS[code]));
    }
    logger.error('unhandled error', { method: c.req.method, path: c.req.path, err });
    return errorResponse(c, new ApiError('internal', DEFAULT_MESSAGE_KEYS.internal));
  };
}

/** For app.notFound. */
export const handleNotFound: NotFoundHandler = (c) => errorResponse(c, new ApiError('not_found', DEFAULT_MESSAGE_KEYS.not_found));

interface ValidationResult {
  success: boolean;
  error?: { issues: readonly { path: readonly PropertyKey[] }[] };
}

/**
 * The hook to pass to zValidator: an input that fails validation becomes 400 bad_request with the
 * invalid fields (zValidator('json', schema, validationHook)).
 */
export function validationHook(result: ValidationResult): void {
  if (result.success) return;
  const fields: Record<string, MessageKey> = {};
  for (const issue of result.error?.issues ?? []) fields[issue.path.map(String).join('.') || '_'] = 'error.validation';
  throw new ApiError('bad_request', 'error.validation', { fields });
}
