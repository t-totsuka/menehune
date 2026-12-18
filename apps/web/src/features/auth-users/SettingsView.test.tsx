import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeView } from '../../platform/member';
import { renderWithI18n } from '../../test/render';

// 言語とテーマの保存（Server Action）と再描画を差し替える。言語の Cookie は、保存できたものとしてブラウザに書く
const env = vi.hoisted(() => ({ refresh: vi.fn(), setLocale: vi.fn(), setTheme: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: env.refresh }) }));
vi.mock('../../platform/preference-actions', () => ({
  setLocale: async (locale: string) => {
    env.setLocale(locale);
    document.cookie = `locale=${locale}; path=/`;
    return true;
  },
  setTheme: async (theme: string) => {
    env.setTheme(theme);
    return true;
  },
}));

// 会員の言語の保存（PUT /api/me/locale）は、ブラウザ用の API のクライアントが fetch で送る
const api = vi.hoisted(() => ({ status: 204 }));
const fetchMock = vi.fn(async () => new Response(null, { status: api.status }));

const { SettingsView } = await import('./SettingsView');

const MEMBER: MeView = {
  displayName: '星見の会員',
  isAdmin: false,
  locale: 'ja',
  settings: { defaultGuestVisible: true, defaultLocationPrecision: 'municipality', replyNotices: true },
};

function clearCookies() {
  for (const name of document.cookie.split(';').map((c) => c.split('=')[0]?.trim())) {
    if (name) document.cookie = `${name}=; path=/; max-age=0`;
  }
}

beforeEach(() => {
  env.refresh.mockClear();
  env.setLocale.mockClear();
  env.setTheme.mockClear();
  clearCookies();
  api.status = 204;
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  vi.unstubAllGlobals();
});

function sectionHeadings(): (string | null)[] {
  return screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
}

describe('SettingsView (6.1, 6.11, 6.12)', () => {
  it('見出しは 1 つの h1 で、プロフィール、表示、投稿の既定値、お知らせ、アカウントの区画をこの順に描く (6.1)', () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['設定']);
    expect(sectionHeadings()).toEqual(['プロフィール', '表示', '投稿の既定値', 'お知らせ', 'アカウント']);
    // 区画は、見出しを名前にした region として並ぶ
    expect(screen.getAllByRole('region').map((region) => within(region).getByRole('heading', { level: 2 }).textContent)).toEqual([
      'プロフィール',
      '表示',
      '投稿の既定値',
      'お知らせ',
      'アカウント',
    ]);
    expect(screen.getByRole('region', { name: 'アカウント' })).toBeTruthy();
  });

  it('モック集の注記を描かない (6.11)', () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    expect(document.body.textContent).not.toContain('このモックアップでは');
  });

  it('英語なら英語の辞書で描く (6.12)', () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />, { locale: 'en' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Settings');
    expect(sectionHeadings()).toEqual(['Profile', 'Display', 'Defaults for new posts', 'Notifications', 'Account']);
  });
});

describe('AppearanceSettings (7.1, 7.2, 7.3)', () => {
  it('表示の区画に、言語とテーマのラジオのグループを fieldset と legend で描き、いまの値を選ぶ (7.3)', () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="dark" />);
    const section = screen.getByRole('region', { name: '表示' });
    const lang = within(section).getByRole('group', { name: 'UI の言語' });
    expect(lang.tagName).toBe('FIELDSET');
    expect(within(lang).getAllByRole('radio').map((r) => [(r as HTMLInputElement).value, (r as HTMLInputElement).checked])).toEqual([
      ['ja', true],
      ['en', false],
    ]);
    expect(within(lang).getByLabelText('English').getAttribute('value')).toBe('en');
    expect(within(lang).getByText('English').getAttribute('lang')).toBe('en');
    const theme = within(section).getByRole('group', { name: 'テーマ' });
    expect(theme.tagName).toBe('FIELDSET');
    expect(within(theme).getAllByRole('radio').map((r) => [(r as HTMLInputElement).value, (r as HTMLInputElement).checked])).toEqual([
      ['system', false],
      ['light', false],
      ['dark', true],
    ]);
    expect(within(theme).getByLabelText('システム設定に合わせる')).toBeTruthy();
    expect(within(section).getByText('言語とテーマは、選ぶとすぐに切り替わります（ヘッダーの切替と同じです）。')).toBeTruthy();
  });

  it('言語のラジオを選ぶと、保存のボタンを待たずに言語の選択を呼び、会員の設定にも保存する (7.1)', async () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    await act(async () => fireEvent.click(screen.getByRole('radio', { name: 'English' })));
    expect(env.setLocale).toHaveBeenCalledWith('en');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.lastCall as unknown as [RequestInfo | URL, RequestInit | undefined];
    const request = new Request(input, init);
    expect(request.method).toBe('PUT');
    expect(new URL(request.url).pathname).toBe('/api/me/locale');
    expect(await request.json()).toEqual({ locale: 'en' });
  });

  it('会員の設定に言語を保存できなければ、ほかの端末に反映できなかったことを出す (7.7)', async () => {
    api.status = 500;
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    await act(async () => fireEvent.click(screen.getByRole('radio', { name: 'English' })));
    const section = screen.getByRole('region', { name: '表示' });
    expect(within(section).getByRole('status').textContent).toBe(
      'この端末の言語は切り替えましたが、会員の設定に保存できなかったため、ほかの端末には反映できませんでした。',
    );
  });

  it('テーマのラジオを選ぶと、すぐにテーマを切り替えてその端末に保存する。会員の設定には保存しない (7.2)', async () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    await act(async () => fireEvent.click(screen.getByRole('radio', { name: 'ダーク' })));
    expect(env.setTheme).toHaveBeenCalledWith('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect((screen.getByRole('radio', { name: 'ダーク' }) as HTMLInputElement).checked).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
