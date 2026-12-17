// ログインの完了（design.md の「LoginCompleteRoute」、1.5、5.6、7.4）。Better Auth は Google からの戻りの
// あと、callbackURL の /login/complete?next={戻り先} へ移す。ここで会員を読み、端末の言語の Cookie を
// 会員の言語に合わせてから、検査した戻り先（なければトップ）へ 303 で移す
import { isLocale } from '@menehune/i18n';
import { NextResponse, type NextRequest } from 'next/server';
import { getMember, type MeView } from '../../../platform/member';
import { preferenceCookieOptions } from '../../../platform/preference-cookie';
import { LOCALE_COOKIE } from '../../../platform/preference-values';
import { safeReturnPath } from '../../../platform/return-to';

/** 会員でないとき（セッションの Cookie がない、終わった）にログインの画面へ戻す先（1.7 の失敗の表示） */
const SESSION_MISSING_PATH = '/login?error=session_missing';

/**
 * Location は相対パスにする。Web はプロキシの後ろで動き、request.url の origin は利用者から見た origin と
 * 限らないため（ブラウザは相対の Location を受けた URL を基準に解く）
 */
function seeOther(location: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { location } });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const returnTo = safeReturnPath(request.nextUrl.searchParams.get('next')) ?? '/';
  let member: MeView | null;
  try {
    member = await getMember();
  } catch {
    // ログイン自体は済んでいるので、言語を合わせずに戻り先へ移す
    return seeOther(returnTo);
  }
  if (member === null) return seeOther(SESSION_MISSING_PATH);
  const response = seeOther(returnTo);
  if (isLocale(member.locale)) {
    response.cookies.set(LOCALE_COOKIE, member.locale, preferenceCookieOptions(request.headers));
  }
  return response;
}
