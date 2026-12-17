import { describe, expect, it } from 'vitest';
import { preferenceCookieOptions } from './preference-cookie';

const YEAR = 60 * 60 * 24 * 365;

describe('preferenceCookieOptions', () => {
  it('1 年、Path=/、SameSite=Lax、HttpOnly なし (4.3、7.4)', () => {
    expect(preferenceCookieOptions(new Headers())).toEqual({ path: '/', maxAge: YEAR, sameSite: 'lax', httpOnly: false, secure: false });
  });

  it('HTTPS で届いた要求なら Secure を付ける', () => {
    expect(preferenceCookieOptions(new Headers({ 'x-forwarded-proto': 'https' })).secure).toBe(true);
    expect(preferenceCookieOptions(new Headers({ 'x-forwarded-proto': 'http' })).secure).toBe(false);
  });
});
