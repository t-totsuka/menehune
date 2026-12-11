// 部品の単体テストの補助。言語の Provider で包んで描画する（4.4、4.8 などが使う）
import { loadMessages, type Locale, type Messages } from '@menehune/i18n';
import { render, type RenderOptions, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { I18nProvider } from '../platform/i18n-client';

export interface I18nRenderOptions extends Omit<RenderOptions, 'wrapper'> {
  /** 既定は ja */
  locale?: Locale;
  /** 既定はその言語の辞書 */
  messages?: Messages;
}

export function renderWithI18n(ui: ReactElement, { locale = 'ja', messages, ...options }: I18nRenderOptions = {}): RenderResult {
  const dictionary = messages ?? loadMessages(locale);
  return render(ui, {
    ...options,
    wrapper: ({ children }) => (
      <I18nProvider locale={locale} messages={dictionary}>
        {children}
      </I18nProvider>
    ),
  });
}
