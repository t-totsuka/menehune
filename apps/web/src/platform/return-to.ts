// 戻り先の検査（design.md の「ReturnTo」、1.5、5.6）。ログインのあとに戻す先を、同じ origin の相対パスに
// 限る（open redirect を防ぐ）。ログインの画面とその下（/login/complete など）へは戻さない（行き来が続くため）
const LOGIN_PATH = '/login';
// URL の解釈の基準にだけ使う。検査のあとで origin が変わっていないかを確かめる
const BASE_ORIGIN = 'http://return-to.invalid';
// 制御文字（C0 と DEL）。タブと改行は URL の解釈で消えるので、「/\t/evil」が「//evil」になるのを防ぐ
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

/**
 * 「/」で始まり「//」「/\」で始まらない、制御文字を含まない、/login と /login/ の下でないパスだけを返す。
 * 返すのは正規化してパーセントエンコードした形（ASCII だけ）。Location ヘッダーにそのまま入れられる
 */
export function safeReturnPath(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('/')) return null;
  if (raw.startsWith('//') || raw.startsWith('/\\')) return null;
  if (CONTROL_CHARACTERS.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw, BASE_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== BASE_ORIGIN) return null;
  // 「/./login」や「/a/../login」も、正規化したパスで比べて拒む
  if (url.pathname === LOGIN_PATH || url.pathname.startsWith(`${LOGIN_PATH}/`)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** ログインの画面への URL。戻り先が安全なら `next` に入れる（5.6） */
export function loginHref(returnTo: string | null): string {
  const next = safeReturnPath(returnTo);
  return next === null ? LOGIN_PATH : `${LOGIN_PATH}?${new URLSearchParams({ next }).toString()}`;
}
