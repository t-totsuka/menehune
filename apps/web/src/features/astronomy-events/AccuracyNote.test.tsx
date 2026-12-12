import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { AccuracyNote } from './AccuracyNote';

describe('AccuracyNote (9.2)', () => {
  it('照合で確かめた範囲の外（verified: false）なら注記を出す', () => {
    renderWithI18n(<AccuracyNote accuracy={{ verified: false }} />);
    expect(screen.getByText(/国立天文台の資料で精度を確かめていない年が含まれます/u).tagName).toBe('P');
  });

  it('英語の注記', () => {
    const { container } = renderWithI18n(<AccuracyNote accuracy={{ verified: false }} />, { locale: 'en' });
    expect(container.textContent).not.toBe('');
    expect(container.textContent).not.toMatch(/国立天文台/u);
  });

  it('範囲の中（verified: true）なら何も描かない', () => {
    const { container } = renderWithI18n(<AccuracyNote accuracy={{ verified: true }} />);
    expect(container.innerHTML).toBe('');
  });
});
