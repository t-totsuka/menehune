// 言語の選択の共通の振る舞い（design.md の「ChoiceHooks」、7.1、7.3、7.6、7.7）。ヘッダーの言語の切り替えと
// 設定の画面が同じフックを使い、同じ値（サーバが描いた言語）を出す。
// 選ぶと Server Action で Cookie に保存する。Next.js は、Cookie を書いた Server Action の応答で、いまのページを
// URL を変えずに描き直す。保存できないときは、選んだ言語の表示を残さず、保存できない旨（not-saved）を出す:
//   - ブラウザが Cookie を書けない：Server Action を呼ばない（選んだ言語で描き直されない）
//   - 応答の Cookie が残らなかった・呼び出しが失敗した：Cookie どおりの言語に描き戻す
// Cookie に保存できたら、会員なら会員の設定にも保存する（7.1）。失敗しても画面の言語は保ち、ほかの端末に
// 反映できなかった旨（not-synced）を出す（7.7）。未ログインなら API を呼ばない（7.6）
import type { Locale } from '@menehune/i18n';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { getBrowserApiClient } from './api-client';
import { useLocale } from './i18n-client';
import { setLocale } from './preference-actions';
import { LOCALE_COOKIE } from './preference-values';

export type LocaleNotice = 'not-saved' | 'not-synced' | null;

const PROBE_COOKIE = `${LOCALE_COOKIE}-probe`;

/** ブラウザが Cookie を書けるか。試しに書いて、すぐに消す */
function canWriteCookies(): boolean {
  if (!navigator.cookieEnabled) return false;
  document.cookie = `${PROBE_COOKIE}=1; path=/; SameSite=Lax`;
  const written = document.cookie.split(';').some((pair) => pair.trim() === `${PROBE_COOKIE}=1`);
  document.cookie = `${PROBE_COOKIE}=; path=/; max-age=0`;
  return written;
}

/** ブラウザに、選んだ言語の Cookie が残ったか（以前の Cookie が残っていても、違う値なら残っていない） */
function isLocaleSaved(locale: Locale): boolean {
  return document.cookie.split(';').some((pair) => pair.trim() === `${LOCALE_COOKIE}=${locale}`);
}

/** 会員の設定に言語を保存する（PUT /api/me/locale）。同じ origin なので、セッションの Cookie は既定で付く */
async function saveMemberLocale(locale: Locale): Promise<boolean> {
  try {
    const response = await getBrowserApiClient().api.me.locale.$put({ json: { locale } });
    return response.ok;
  } catch {
    // 通信の失敗も、保存できなかったときと同じに扱う（エラーの画面にしない）
    return false;
  }
}

export function useLocaleChoice({ isMember }: { isMember: boolean }): {
  current: Locale;
  choose(locale: Locale): Promise<void>;
  notice: LocaleNotice;
} {
  const current = useLocale();
  const router = useRouter();
  const [notice, setNotice] = useState<LocaleNotice>(null);

  async function choose(locale: Locale) {
    if (locale === current) return;
    if (!canWriteCookies()) {
      setNotice('not-saved');
      return;
    }
    let accepted = false;
    try {
      accepted = await setLocale(locale);
    } catch {
      // 通信の失敗などは、保存できなかったときと同じに扱う（エラーの画面にしない）
    }
    if (!accepted || !isLocaleSaved(locale)) {
      setNotice('not-saved');
      // 応答で選んだ言語に描き直されていても、ブラウザの Cookie どおり（保存前の言語）に描き戻す
      router.refresh();
      return;
    }
    // ページは Server Action の応答で、選んだ言語に描き直されている。未ログインなら API を呼ばない（7.6）
    if (!isMember) {
      setNotice(null);
      return;
    }
    setNotice((await saveMemberLocale(locale)) ? null : 'not-synced');
  }

  return { current, choose, notice };
}
