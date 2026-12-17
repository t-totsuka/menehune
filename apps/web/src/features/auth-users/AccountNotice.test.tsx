import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// 退会の知らせ（10.7）。?account=withdrawn のときだけ「退会しました」を role="status" で出す
const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(nav.search) }));

const { AccountNotice } = await import('./AccountNotice');
const { WITHDRAWN_PATH } = await import('./AccountActions');
const { renderWithI18n } = await import('../../test/render');

afterEach(() => {
  nav.search = '';
});

describe('AccountNotice', () => {
  it('退会のあとの URL（WITHDRAWN_PATH）なら、退会しましたを読み上げ付きで出す (10.7)', () => {
    nav.search = new URL(WITHDRAWN_PATH, 'http://localhost').search;
    renderWithI18n(<AccountNotice />);
    expect(screen.getByRole('status').textContent).toBe('退会しました。ご利用ありがとうございました。');
  });

  it('英語でも、その言語の文で出す (10.7)', () => {
    nav.search = '?account=withdrawn';
    renderWithI18n(<AccountNotice />, { locale: 'en' });
    expect(screen.getByRole('status').textContent).toBe('Your account has been deleted. Thank you for using the site.');
  });

  it.each(['', '?account=other', '?withdrawn=account', '?account='])('%s では何も描かない', (search) => {
    nav.search = search;
    const { container } = renderWithI18n(<AccountNotice />);
    expect(screen.queryByRole('status')).toBeNull();
    expect(container.innerHTML).toBe('');
  });
});
