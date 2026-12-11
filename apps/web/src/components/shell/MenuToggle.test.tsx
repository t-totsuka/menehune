import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';

const nav = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));

const { MenuToggle } = await import('./MenuToggle');

beforeEach(() => {
  nav.pathname = '/';
});

function ui() {
  return (
    <MenuToggle bar={<a href="/">ロゴ</a>}>
      <a href="/calendar">カレンダー</a>
    </MenuToggle>
  );
}

const button = () => screen.getByRole('button', { name: 'メニュー' });
const menu = () => document.getElementById(button().getAttribute('aria-controls') ?? '');

describe('MenuToggle (7.9)', () => {
  it('ボタンは閉じた状態で始まり、制御するメニューを aria-controls で示す', () => {
    renderWithI18n(ui());
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(menu()).not.toBeNull();
    expect(menu()?.contains(screen.getByRole('link', { name: 'カレンダー' }))).toBe(true);
    expect(menu()?.hasAttribute('data-open')).toBe(false);
    // バーの中身の後ろにボタンを置く（モック集と同じ順）
    expect(screen.getByRole('link', { name: 'ロゴ' }).compareDocumentPosition(button()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('ボタンで開閉する', () => {
    renderWithI18n(ui());
    fireEvent.click(button());
    expect(button().getAttribute('aria-expanded')).toBe('true');
    expect(menu()?.hasAttribute('data-open')).toBe(true);
    fireEvent.click(button());
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(menu()?.hasAttribute('data-open')).toBe(false);
  });

  it('開いているときに Escape で閉じ、フォーカスをボタンに戻す', () => {
    renderWithI18n(ui());
    fireEvent.click(button());
    const link = screen.getByRole('link', { name: 'カレンダー' });
    link.focus();
    fireEvent.keyDown(link, { key: 'Escape' });
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button());
  });

  it('閉じているときの Escape では、フォーカスを動かさない', () => {
    renderWithI18n(ui());
    const link = screen.getByRole('link', { name: 'カレンダー' });
    link.focus();
    fireEvent.keyDown(link, { key: 'Escape' });
    expect(document.activeElement).toBe(link);
  });

  it('別のページに移ったら閉じる', () => {
    const { rerender } = renderWithI18n(ui());
    fireEvent.click(button());
    nav.pathname = '/calendar';
    act(() => rerender(ui()));
    expect(button().getAttribute('aria-expanded')).toBe('false');
  });

  it('英語でもボタンの名前を辞書から出す', () => {
    renderWithI18n(ui(), { locale: 'en' });
    expect(screen.getByRole('button', { name: 'Menu' })).toBeTruthy();
  });
});
