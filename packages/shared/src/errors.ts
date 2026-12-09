// The common error shape of every API response (design.md "ErrorContract", requirement 10.3).
// The web app and the API both depend on it; it has no dependency of its own.

/** HTTP status of each error code. The API answers with this status; the web app may rely on it. */
export const ERROR_HTTP_STATUS = {
  bad_request: 400, // invalid input
  unauthorized: 401, // login required (used by auth-users)
  forbidden: 403, // no permission
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  internal: 500,
  unavailable: 503, // e.g. the DB cannot be reached
} as const satisfies Readonly<Record<string, number>>;

export type ErrorCode = keyof typeof ERROR_HTTP_STATUS;

export const ERROR_CODES: readonly ErrorCode[] = Object.freeze(Object.keys(ERROR_HTTP_STATUS) as ErrorCode[]);

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    /**
     * Key of the user-facing message in @menehune/i18n. A plain string here because this package
     * does not depend on i18n; the API narrows it to MessageKey where it builds the body.
     */
    messageKey: string;
    /** Only for rate_limited: seconds until the next request is accepted. */
    retryAfterSeconds?: number;
    /** Only for bad_request: message key per invalid field. */
    fields?: Readonly<Record<string, string>>;
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const isErrorCode = (v: unknown): v is ErrorCode => typeof v === 'string' && Object.hasOwn(ERROR_HTTP_STATUS, v);

/** True when `value` has the common error shape (for example, a parsed API response body). */
export function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (!isRecord(value) || !isRecord(value['error'])) return false;
  const { code, messageKey, retryAfterSeconds, fields } = value['error'];
  if (!isErrorCode(code)) return false;
  if (typeof messageKey !== 'string' || messageKey === '') return false;
  if (retryAfterSeconds !== undefined && !(typeof retryAfterSeconds === 'number' && Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0)) return false;
  if (fields !== undefined && !(isRecord(fields) && Object.values(fields).every((k) => typeof k === 'string'))) return false;
  return true;
}
