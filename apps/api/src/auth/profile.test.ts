// 会員の作成のときの値（2.1、2.2、6.2、7.5）
import { describe, expect, it } from 'vitest';
import { initialDisplayName, localeOfRequest, mapGoogleProfile, prepareNewUser } from './profile';

const UUID = '3f2b8c1e-4d5a-4b6c-9e7f-0a1b2c3d4e5f';
const randomId = (): string => UUID;
const SUB = '109876543210987654321';
const PLACEHOLDER_EMAIL = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@member\.invalid$/;

const headersOf = (init: Record<string, string>): Headers => new Headers(init);

describe('localeOfRequest', () => {
  it('uses the locale cookie first', () => {
    expect(localeOfRequest(headersOf({ cookie: 'theme=dark; locale=en', 'accept-language': 'ja' }))).toBe('en');
    expect(localeOfRequest(headersOf({ cookie: 'locale=ja', 'accept-language': 'en-US,en;q=0.9' }))).toBe('ja');
  });

  it('falls back to Accept-Language when the cookie is missing or not a supported locale', () => {
    expect(localeOfRequest(headersOf({ 'accept-language': 'fr-FR, en-US;q=0.8, ja;q=0.5' }))).toBe('en');
    expect(localeOfRequest(headersOf({ cookie: 'locale=fr', 'accept-language': 'en' }))).toBe('en');
  });

  it('falls back to the default (ja) without cookie and Accept-Language', () => {
    expect(localeOfRequest(headersOf({}))).toBe('ja');
    expect(localeOfRequest(headersOf({ 'accept-language': 'fr' }))).toBe('ja');
    expect(localeOfRequest(undefined)).toBe('ja');
  });
});

describe('initialDisplayName', () => {
  it('keeps a Google name of up to 30 characters, trimmed', () => {
    expect(initialDisplayName('  Taro Yamada ', 'ja')).toBe('Taro Yamada');
    expect(initialDisplayName('あ'.repeat(30), 'en')).toBe('あ'.repeat(30));
  });

  it('cuts a 31-character name to its first 30 characters (code points)', () => {
    expect(initialDisplayName('a'.repeat(31), 'ja')).toBe('a'.repeat(30));
    expect(initialDisplayName('😀'.repeat(31), 'ja')).toBe('😀'.repeat(30));
  });

  it('uses the default name of the locale when there is no name', () => {
    expect(initialDisplayName(undefined, 'ja')).toBe('ユーザ');
    expect(initialDisplayName(undefined, 'en')).toBe('User');
    expect(initialDisplayName('   ', 'ja')).toBe('ユーザ');
    expect(initialDisplayName('', 'en')).toBe('User');
  });
});

describe('mapGoogleProfile', () => {
  it('returns a random placeholder email without the sub, no image and an unverified email', () => {
    const mapped = mapGoogleProfile({ sub: SUB, name: 'Taro' }, () => crypto.randomUUID());
    expect(mapped.email).toMatch(PLACEHOLDER_EMAIL);
    expect(mapped.email).not.toContain(SUB);
    expect(mapped).toEqual({ email: mapped.email, image: null, emailVerified: false });
  });

  it('uses the injected random id', () => {
    expect(mapGoogleProfile({ sub: SUB }, randomId)).toEqual({ email: `${UUID}@member.invalid`, image: null, emailVerified: false });
  });
});

describe('prepareNewUser', () => {
  it('replaces a real-looking email and image with the placeholder email, null and false', () => {
    const input = {
      name: 'Taro Yamada',
      email: 'taro@example.com',
      image: 'https://lh3.googleusercontent.com/a/photo.jpg',
      emailVerified: true,
    };
    const data = prepareNewUser(input, headersOf({ cookie: 'locale=en' }), randomId);
    expect(data).toEqual({ name: 'Taro Yamada', email: `${UUID}@member.invalid`, image: null, emailVerified: false, locale: 'en' });
  });

  it('never puts the sub into the placeholder email', () => {
    const input = { name: 'Taro', email: `${SUB}@example.com` };
    const data = prepareNewUser(input, undefined, () => crypto.randomUUID());
    expect(data.email).toMatch(PLACEHOLDER_EMAIL);
    expect(data.email).not.toContain(SUB);
    expect(data.email).not.toContain('example.com');
  });

  it('cuts the name to 30 characters and decides the locale from the request', () => {
    const data = prepareNewUser({ name: 'b'.repeat(31) }, headersOf({ 'accept-language': 'en-GB' }), randomId);
    expect(data.name).toBe('b'.repeat(30));
    expect(data.locale).toBe('en');
  });

  it('uses the default name of the decided locale when there is no name', () => {
    expect(prepareNewUser({ name: null }, headersOf({ cookie: 'locale=en' }), randomId).name).toBe('User');
    expect(prepareNewUser({}, undefined, randomId)).toMatchObject({ name: 'ユーザ', locale: 'ja' });
  });
});
