import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { LoginRequiredNotice } from './index';

describe('LoginRequiredNotice (5.5, 5.6)', () => {
  it('画面の見出し、理由の 1 行、戻り先付きのログインへのリンクだけを描く', () => {
    const { container } = renderWithI18n(
      <LoginRequiredNotice titleKey="screen.settings.title" reasonKey="screen.settings.login-required" returnTo="/settings" />,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('設定');
    const paragraphs = container.querySelectorAll('p');
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0]?.textContent).toBe('設定を変えるには、ログインしてください。');
    const link = screen.getByRole('link');
    expect(link.textContent).toBe('ログインする');
    expect(link.getAttribute('href')).toBe('/login?next=%2Fsettings');
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('入力や操作を描かない（5.5）', () => {
    const { container } = renderWithI18n(
      <LoginRequiredNotice titleKey="screen.settings.title" reasonKey="screen.settings.login-required" returnTo="/settings" />,
    );
    expect(container.querySelectorAll('form, input, select, textarea, button')).toHaveLength(0);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('戻り先のクエリも next に含める（5.6）', () => {
    renderWithI18n(
      <LoginRequiredNotice titleKey="screen.my-posts.title" reasonKey="screen.my-posts.login-required" returnTo="/me/posts?page=2" />,
    );
    expect(screen.getByRole('link').getAttribute('href')).toBe(`/login?${new URLSearchParams({ next: '/me/posts?page=2' }).toString()}`);
  });

  it('安全でない戻り先は next に入れず、/login へのリンクにする', () => {
    renderWithI18n(
      <LoginRequiredNotice titleKey="screen.settings.title" reasonKey="screen.settings.login-required" returnTo="//evil.example" />,
    );
    expect(screen.getByRole('link').getAttribute('href')).toBe('/login');
  });

  it('選んでいる言語で描く', () => {
    renderWithI18n(
      <LoginRequiredNotice titleKey="screen.settings.title" reasonKey="screen.settings.login-required" returnTo="/settings" />,
      { locale: 'en' },
    );
    expect(screen.getByRole('link').textContent).toBe('Log in');
    expect(screen.getByRole('heading', { level: 1 }).textContent).not.toMatch(/[ぁ-ん]/u);
  });
});
