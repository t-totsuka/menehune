import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeView } from '../../platform/member';
import { renderWithI18n } from '../../test/render';

// 会員の読み取り（GET /api/me）と、テーマの Cookie を差し替える
const state = vi.hoisted(() => ({ member: null as MeView | null, fail: false, theme: undefined as string | undefined }));
vi.mock('../../platform/member', () => ({
  getMember: async () => {
    if (state.fail) throw new Error('GET /api/me failed with status 500');
    return state.member;
  },
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (name === 'theme' && state.theme !== undefined ? { name, value: state.theme } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('../../platform/preference-actions', () => ({ setLocale: vi.fn(), setTheme: vi.fn() }));

const { default: SettingsPage, generateMetadata } = await import('./page');

const MEMBER: MeView = {
  displayName: '星見の会員',
  isAdmin: false,
  locale: 'ja',
  settings: { defaultGuestVisible: true, defaultLocationPrecision: 'municipality', replyNotices: true },
};

beforeEach(() => {
  state.member = null;
  state.fail = false;
  state.theme = undefined;
});

async function renderPage() {
  // Server の部品なので、待ってから言語の Provider で包んで描く
  return renderWithI18n(<>{await SettingsPage()}</>);
}

describe('「設定」の画面 (5.5, 6.1)', () => {
  it('未ログインなら、入力が 1 つもなく、見出しと理由の 1 行とログインへのリンクだけを描く (5.5)', async () => {
    const { container } = await renderPage();
    expect(screen.getAllByRole('heading').map((h) => [h.tagName, h.textContent])).toEqual([['H1', '設定']]);
    expect(container.querySelectorAll('p')).toHaveLength(1);
    expect(screen.getByText('設定を変えるには、ログインしてください。')).toBeTruthy();
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/login?next=%2Fsettings']);
    expect(container.querySelectorAll('form, input, select, textarea, button, fieldset')).toHaveLength(0);
    expect(document.body.textContent).not.toContain('このモックアップでは');
    expect(document.body.textContent).not.toContain('準備中');
  });

  it('会員なら、5 つの区画を順に描き、テーマのラジオは Cookie のテーマを選ぶ (6.1, 7.3)', async () => {
    state.member = MEMBER;
    state.theme = 'light';
    await renderPage();
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['設定']);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['プロフィール', '表示', '投稿の既定値', 'お知らせ', 'アカウント']);
    expect((screen.getByRole('radio', { name: 'ライト' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText('設定を変えるには、ログインしてください。')).toBeNull();
  });

  it('会員の読み取りに失敗したら、エラーの画面に任せる（例外のまま）', async () => {
    state.fail = true;
    await expect(SettingsPage()).rejects.toThrow('GET /api/me failed');
  });

  it('ページの題名は、要求の言語の画面の題名', async () => {
    expect(await generateMetadata()).toEqual({ title: '設定' });
  });
});
