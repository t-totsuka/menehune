// 会員の作成のときの値を決める純粋な関数（design.md「AuthService」の profile.ts）(2.1、2.2、6.2、7.5)。
// Better Auth の構成（better-auth.ts）が mapProfileToUser と user.create.before から呼ぶ
import { createTranslator, loadMessages, negotiateLocale, type Locale } from '@menehune/i18n';
import { truncateDisplayName } from '@menehune/shared';
import { parse } from 'hono/utils/cookie';

/** 言語の Cookie の名前。Web の LOCALE_COOKIE（apps/web/src/platform/preference-values.ts）と同じ値 */
const LOCALE_COOKIE = 'locale';

/** 仮のメールのドメイン。.invalid は届かないことが決まっている（RFC 2606） */
const PLACEHOLDER_EMAIL_DOMAIN = 'member.invalid';

/** Google の ID トークンの内容のうち、読むもの */
export interface GoogleProfile {
  sub: string;
  name?: string;
}

export interface MappedProfile {
  email: string;
  image: null;
  emailVerified: false;
}

export interface NewUserData {
  name: string;
  email: string;
  image: null;
  emailVerified: false;
  locale: Locale;
}

/** 無作為の仮のメール。Google の識別子もメールも含めない（2.1、2.2） */
function placeholderEmail(randomId: () => string): string {
  return `${randomId()}@${PLACEHOLDER_EMAIL_DOMAIN}`;
}

/**
 * Better Auth のコールバックの `email_not_found` を避けるためだけの写像。保存する値を決めるのは prepareNewUser で、
 * ここが呼ばれない経路（テスト専用のログイン、版の変更）でも結果は同じになる
 */
export function mapGoogleProfile(_profile: GoogleProfile, randomId: () => string): MappedProfile {
  return { email: placeholderEmail(randomId), image: null, emailVerified: false };
}

/** 要求の Cookie と Accept-Language から言語を決める（Web の getLocale と同じ規則）(7.5) */
export function localeOfRequest(headers: Headers | undefined): Locale {
  const cookieHeader = headers?.get('cookie');
  const cookie = cookieHeader ? parse(cookieHeader, LOCALE_COOKIE)[LOCALE_COOKIE] : undefined;
  return negotiateLocale({ cookie, acceptLanguage: headers?.get('accept-language') ?? null });
}

/** Google の名前を先頭から 30 文字に。なければ、その言語の既定の名前（辞書の member.default-name）(6.2) */
export function initialDisplayName(googleName: string | undefined, locale: Locale): string {
  const truncated = googleName === undefined ? null : truncateDisplayName(googleName);
  return truncated ?? createTranslator(loadMessages(locale))('member.default-name');
}

/** user.create.before の中身。入力の email、image、emailVerified を捨てて、仮のメール、null、false に必ず置き換え、表示名と言語を決める */
export function prepareNewUser(input: { name?: string | null }, headers: Headers | undefined, randomId: () => string): NewUserData {
  const locale = localeOfRequest(headers);
  return {
    name: initialDisplayName(input.name ?? undefined, locale),
    email: placeholderEmail(randomId),
    image: null,
    emailVerified: false,
    locale,
  };
}
