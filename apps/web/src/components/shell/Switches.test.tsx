import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';

// Server Action と再描画を差し替える。saveCookie が false なら、応答の Set-Cookie をブラウザが残さない
// 場合を模す。fail が true なら、Server Action の呼び出しが失敗する（通信の失敗など）
const env = vi.hoisted(() => ({ saveCookie: true, fail: false, refresh: vi.fn(), setLocale: vi.fn(), setTheme: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: env.refresh }) }));
vi.mock('../../platform/preference-actions', () => ({
  setLocale: async (locale: string) => {
    env.setLocale(locale);
    if (env.fail) throw new Error('network');
    if (env.saveCookie) document.cookie = `locale=${locale}; path=/`;
    return true;
  },
  setTheme: async (theme: string) => {
    env.setTheme(theme);
    return true;
  },
}));

const { LocaleSwitch } = await import('./LocaleSwitch');
const { ThemeSwitch } = await import('./ThemeSwitch');

function clearCookies() {
  for (const name of document.cookie.split(';').map((c) => c.split('=')[0]?.trim())) {
    if (name) document.cookie = `${name}=; path=/; max-age=0`;
  }
}

beforeEach(() => {
  env.saveCookie = true;
  env.fail = false;
  env.refresh.mockClear();
  env.setLocale.mockClear();
  env.setTheme.mockClear();
  clearCookies();
});

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  vi.restoreAllMocks();
});

describe('LocaleSwitch', () => {
  it('使える言語の一覧から、言語の名前と lang の付いたボタンを作る (5.4)', () => {
    renderWithI18n(<LocaleSwitch />);
    const group = screen.getByRole('group', { name: '言語' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((b) => [b.textContent, b.getAttribute('lang'), b.getAttribute('aria-pressed')])).toEqual([
      ['日本語', 'ja', 'true'],
      ['English', 'en', 'false'],
    ]);
  });

  it('選ぶと保存する。再描画は Server Action の応答が行うので、重ねて refresh しない (4.2)', async () => {
    renderWithI18n(<LocaleSwitch />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'English' })));
    expect(env.setLocale).toHaveBeenCalledWith('en');
    expect(env.refresh).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('ブラウザが Cookie を書けないときは、保存を呼ばず（選んだ言語で描き直さず）、保存できない旨を出す (4.6)', async () => {
    vi.spyOn(navigator, 'cookieEnabled', 'get').mockReturnValue(false);
    renderWithI18n(<LocaleSwitch />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'English' })));
    expect(env.setLocale).not.toHaveBeenCalled();
    expect(env.refresh).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('言語を切り替えるには、ブラウザで Cookie の保存を許可してください。');
  });

  it('応答の Cookie が残らなかったら、ブラウザの Cookie どおりに描き戻し、保存できない旨を出す (4.6)', async () => {
    env.saveCookie = false;
    renderWithI18n(<LocaleSwitch />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'English' })));
    expect(env.setLocale).toHaveBeenCalledWith('en');
    expect(env.refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).toBe('言語を切り替えるには、ブラウザで Cookie の保存を許可してください。');
  });

  it('以前の Cookie が残っていても、選んだ言語が保存されていなければ保存できなかったとみなす', async () => {
    document.cookie = 'locale=ja; path=/';
    env.saveCookie = false;
    renderWithI18n(<LocaleSwitch />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'English' })));
    expect(env.refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).not.toBe('');
  });

  it('保存の呼び出しが失敗しても、エラーにせず保存できない旨を出す', async () => {
    env.fail = true;
    renderWithI18n(<LocaleSwitch />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'English' })));
    expect(env.refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).not.toBe('');
  });

  it('Cookie を書けるかの確かめに使った Cookie を残さない', async () => {
    renderWithI18n(<LocaleSwitch />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'English' })));
    expect(document.cookie).not.toContain('probe');
  });

  it('いまの言語のボタンを押しても、保存も再描画もしない', async () => {
    renderWithI18n(<LocaleSwitch />, { locale: 'en' });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'English' })));
    expect(env.setLocale).not.toHaveBeenCalled();
    expect(env.refresh).not.toHaveBeenCalled();
  });
});

describe('ThemeSwitch', () => {
  it('3 つのボタンを出し、いまのテーマを押された状態にする (8.1)', () => {
    renderWithI18n(<ThemeSwitch initial="system" />);
    const group = screen.getByRole('group', { name: 'テーマ' });
    expect(within(group).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['システム設定に合わせる', 'true'],
      ['ライト', 'false'],
      ['ダーク', 'false'],
    ]);
  });

  it('押すとすぐにテーマの属性を書き換え、保存する (8.3)', async () => {
    renderWithI18n(<ThemeSwitch initial="system" />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'ダーク' })));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(env.setTheme).toHaveBeenCalledWith('dark');
    expect(screen.getByRole('button', { name: 'ダーク' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('ほかの場所でテーマが変わり、サーバから新しい値が届いたら、押された状態をそれに合わせる (8.3)', () => {
    const { rerender } = renderWithI18n(<ThemeSwitch initial="system" />);
    rerender(<ThemeSwitch initial="dark" />);
    expect(screen.getByRole('button', { name: 'ダーク' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'システム設定に合わせる' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('「システム設定に合わせる」では属性を外す (8.2)', async () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    renderWithI18n(<ThemeSwitch initial="dark" />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'システム設定に合わせる' })));
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(env.setTheme).toHaveBeenCalledWith('system');
  });
});
