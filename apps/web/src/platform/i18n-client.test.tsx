import { loadMessages } from '@menehune/i18n';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../test/render';
import { I18nProvider, useFormatDate, useLocale, useT } from './i18n-client';

function Sample() {
  const t = useT();
  const formatDate = useFormatDate();
  return (
    <section lang={useLocale()}>
      <h1>{t('site.name')}</h1>
      <p>{t('header.signed-in-as', { name: 'Hoku' })}</p>
      <time>{formatDate('2026-11-16T09:42:00Z', 'datetime')}</time>
    </section>
  );
}

describe('I18nProvider', () => {
  it('その言語の辞書から文言を引き、日付を日本時間で書式にする (5.1)', () => {
    renderWithI18n(<Sample />, { locale: 'ja' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('星と暦');
    expect(screen.getByText('Hoku さん')).toBeTruthy();
    expect(screen.getByText('2026年11月16日(月) 18:42')).toBeTruthy();
  });

  it('英語の辞書を渡せば英語で出す', () => {
    renderWithI18n(<Sample />, { locale: 'en' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(loadMessages('en')['site.name']);
    expect(screen.getByText('Mon, Nov 16, 2026, 18:42')).toBeTruthy();
    expect(document.querySelector('section')?.getAttribute('lang')).toBe('en');
  });

  it('既定の補助は日本語で包む', () => {
    renderWithI18n(<Sample />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('星と暦');
  });

  it('Provider の外で使うと、原因の分かる例外を投げる', () => {
    const originalError = console.error;
    console.error = () => {};
    try {
      expect(() => render(<Sample />)).toThrow('I18nProvider');
    } finally {
      console.error = originalError;
    }
  });

  it('Provider に渡した辞書をそのまま使う', () => {
    const messages = { ...loadMessages('ja'), 'site.name': '差し替え' };
    render(
      <I18nProvider locale="ja" messages={messages}>
        <Sample />
      </I18nProvider>,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('差し替え');
  });
});
