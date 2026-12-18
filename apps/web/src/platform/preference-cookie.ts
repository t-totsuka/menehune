// 言語とテーマの Cookie の属性（design.md の「PreferenceStore」「LoginCompleteRoute」、4.3、7.4、8.3）。
// Server Action（preference-actions.ts）とログインの完了の Route Handler が同じ属性で書くよう、ここにまとめる。
// 1 年、Path=/、SameSite=Lax。保存できたかをクライアントが document.cookie で確かめるので HttpOnly に
// しない（個人の情報は含まない）。HTTPS で届いた要求では Secure を付ける
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export type PreferenceCookieOptions = {
  readonly path: '/';
  readonly maxAge: number;
  readonly sameSite: 'lax';
  readonly httpOnly: false;
  readonly secure: boolean;
};

/** 受けた要求のヘッダー（next/headers の headers() でも、Route Handler の request.headers でもよい）から属性を作る */
export function preferenceCookieOptions(requestHeaders: Pick<Headers, 'get'>): PreferenceCookieOptions {
  const secure = requestHeaders.get('x-forwarded-proto') === 'https';
  return { path: '/', maxAge: ONE_YEAR_SECONDS, sameSite: 'lax', httpOnly: false, secure };
}
