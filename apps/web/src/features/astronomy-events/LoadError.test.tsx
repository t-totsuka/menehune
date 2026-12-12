import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { LoadError } from './LoadError';

describe('LoadError (11.1)', () => {
  it('渡された文言のキーの文を、読み上げられる警告（role="alert"）として出す', () => {
    renderWithI18n(<LoadError messageKey="error.fetch" />);
    const alert = screen.getByRole('alert');
    expect(alert.tagName).toBe('P');
    expect(alert.textContent).toBe('データを取得できませんでした。時間をおいてもう一度お試しください。');
  });

  it('選んでいる言語で出す（利用回数の制限の文言）', () => {
    renderWithI18n(<LoadError messageKey="error.rate-limited" />, { locale: 'en' });
    expect(screen.getByRole('alert').textContent).toMatch(/\w/u);
    expect(screen.getByRole('alert').textContent).not.toMatch(/[ぁ-ん]/u);
  });
});
