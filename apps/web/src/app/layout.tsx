// RootLayout（design.md）。最初の HTML に言語とテーマの属性を付け、その言語の辞書を丸ごと
// クライアントの Provider に渡す (4.4、5.1、8.4)。共通レイアウト（ヘッダー、未ログインの帯、本文、フッター）を置き、
// ページはその本文（<main>）の中に描く
import '@menehune/design-tokens/tokens.css';
import '../styles/base.css';
import '../styles/utilities.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { GuestNoticeBand } from '../components/shell/GuestNoticeBand';
import { SiteFooter } from '../components/shell/SiteFooter';
import { SiteHeader } from '../components/shell/SiteHeader';
import { MAIN_CONTENT_ID } from '../components/shell/SkipLink';
import { I18nProvider } from '../platform/i18n-client';
import { getMessages, getT } from '../platform/i18n-server';
import { getLocale, getThemePreference, themeAttribute } from '../platform/preferences';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  // ページは generateMetadata で自分の題名を返し、「{題名} | {サイト名}」になる
  return { title: { default: t('site.name'), template: `%s | ${t('site.name')}` } };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [locale, theme, messages] = await Promise.all([getLocale(), getThemePreference(), getMessages()]);
  return (
    <html lang={locale} data-theme={themeAttribute(theme)}>
      <body>
        <I18nProvider locale={locale} messages={messages}>
          <SiteHeader />
          <GuestNoticeBand />
          {/* スキップリンクの移動先。tabIndex={-1} で、リンクからフォーカスを受け取れる (7.3) */}
          <main id={MAIN_CONTENT_ID} tabIndex={-1} className="l-container l-stack">
            {children}
          </main>
          <SiteFooter />
        </I18nProvider>
      </body>
    </html>
  );
}
