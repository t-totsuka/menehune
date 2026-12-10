// RootLayout（design.md）。最初の HTML に言語とテーマの属性を付け、その言語の辞書を丸ごと
// クライアントの Provider に渡す (4.4、5.1、8.4)。共通レイアウトの部品は 4.3 以降で足す
import '@menehune/design-tokens/tokens.css';
import '../styles/base.css';
import '../styles/utilities.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { I18nProvider } from '../platform/i18n-client';
import { getMessages, getT } from '../platform/i18n-server';
import { getLocale, getThemePreference, themeAttribute } from '../platform/preferences';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t('site.name') };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [locale, theme, messages] = await Promise.all([getLocale(), getThemePreference(), getMessages()]);
  return (
    <html lang={locale} data-theme={themeAttribute(theme)}>
      <body>
        <I18nProvider locale={locale} messages={messages}>
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
