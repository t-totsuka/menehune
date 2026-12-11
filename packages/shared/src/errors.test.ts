import { describe, expect, it } from 'vitest';
import { ERROR_CODES, ERROR_HTTP_STATUS, isApiErrorBody } from './errors';

describe('ErrorCode', () => {
  it('has the eight codes of the design with their HTTP statuses', () => {
    expect(ERROR_HTTP_STATUS).toEqual({
      bad_request: 400,
      unauthorized: 401,
      forbidden: 403,
      not_found: 404,
      conflict: 409,
      rate_limited: 429,
      internal: 500,
      unavailable: 503,
    });
    expect([...ERROR_CODES].sort()).toEqual(Object.keys(ERROR_HTTP_STATUS).sort());
  });
});

describe('isApiErrorBody', () => {
  it.each([
    [{ error: { code: 'not_found', messageKey: 'error.not-found' } }],
    [{ error: { code: 'rate_limited', messageKey: 'error.rate-limited', retryAfterSeconds: 42 } }],
    [{ error: { code: 'bad_request', messageKey: 'error.validation', fields: { body: 'error.required' } } }],
  ])('accepts %j', (body) => {
    expect(isApiErrorBody(body)).toBe(true);
  });

  it.each([
    [null],
    ['error'],
    [{}],
    [{ error: null }],
    [{ error: { code: 'teapot', messageKey: 'error.fetch' } }],
    [{ error: { code: 'internal' } }],
    [{ error: { code: 'internal', messageKey: '' } }],
    [{ error: { code: 'internal', messageKey: 42 } }],
    [{ error: { code: 'rate_limited', messageKey: 'error.rate-limited', retryAfterSeconds: -1 } }],
    [{ error: { code: 'rate_limited', messageKey: 'error.rate-limited', retryAfterSeconds: '10' } }],
    [{ error: { code: 'bad_request', messageKey: 'error.validation', fields: { body: 1 } } }],
    [{ error: { code: 'bad_request', messageKey: 'error.validation', fields: ['error.required'] } }],
  ])('rejects %j', (body) => {
    expect(isApiErrorBody(body)).toBe(false);
  });
});
