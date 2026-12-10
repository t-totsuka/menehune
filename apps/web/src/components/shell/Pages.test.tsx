import { render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessageKey } from '@menehune/i18n';

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => request.headers,
}));

const { renderWithI18n } = await import('../../test/render');
const { pendingMetadata } = await import('./pending-metadata');

beforeEach(() => {
  request.headers = new Headers();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// 準備中の 8 つの行き先と、見出しにするモック集の画面の題名のキー (7.11)
const PENDING_ROUTES: [string, () => Promise<{ default: ComponentType }>, MessageKey][] = [
  ['/', () => import('../../app/page'), 'screen.top.title'],
  ['/calendar', () => import('../../app/calendar/page'), 'screen.calendar-month.title'],
  ['/astro-events', () => import('../../app/astro-events/page'), 'screen.astro-events.title'],
  ['/star-chart', () => import('../../app/star-chart/page'), 'screen.star-chart.title'],
  ['/my-posts', () => import('../../app/my-posts/page'), 'screen.my-posts.title'],
  ['/settings', () => import('../../app/settings/page'), 'screen.settings.title'],
  ['/login', () => import('../../app/login/page'), 'screen.login.title'],
  ['/admin', () => import('../../app/admin/page'), 'screen.admin.title'],
];

describe('準備中のページ (7.11)', () => {
  it.each(PENDING_ROUTES)('%s は、画面の題名の見出しと準備中の文を出す', async (_path, load, titleKey) => {
    const { default: Page } = await load();
    const { messages } = { messages: (await import('@menehune/i18n')).loadMessages('ja') };
    renderWithI18n(<Page />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(messages[titleKey]);
    expect(screen.getByText('このページは準備中です。公開まで、しばらくお待ちください。')).toBeTruthy();
  });

  it('英語なら英語の辞書で出す', async () => {
    const { default: Page } = await import('../../app/calendar/page');
    renderWithI18n(<Page />, { locale: 'en' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Monthly Calendar');
  });

  it('ページの題名は、要求の言語の画面の題名', async () => {
    expect(await pendingMetadata('screen.calendar-month.title')).toEqual({ title: '月のカレンダー' });
  });
});

describe('見つからないページ (10.1)', () => {
  it('見つからない旨と、トップへのリンクを、表示の言語で出す', async () => {
    request.headers.set('accept-language', 'en');
    const { default: NotFound } = await import('../../app/not-found');
    render(await NotFound());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe("We couldn't find the page you're looking for.");
    expect(screen.getByRole('link', { name: 'Go to the top page' }).getAttribute('href')).toBe('/');
  });
});

describe('描画中のエラーのページ (10.2)', () => {
  it('サーバのエラーの文とトップへのリンクを出し、エラーの詳細は出さない', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { default: ErrorPage } = await import('../../app/error');
    const error = Object.assign(new Error('relation "secret_table" does not exist'), { digest: 'abc123' });
    renderWithI18n(<ErrorPage error={error} retry={() => {}} reset={() => {}} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('サーバでエラーが起きました。時間をおいてもう一度お試しください。');
    expect(screen.getByRole('link', { name: 'トップページへ' }).getAttribute('href')).toBe('/');
    expect(document.body.textContent).not.toContain('secret_table');
    expect(document.body.textContent).not.toContain('abc123');
    // 照合のための digest だけをログに出す
    expect(log.mock.calls.flat().join(' ')).toContain('abc123');
    expect(log.mock.calls.flat().join(' ')).not.toContain('secret_table');
  });
});

describe('最後の手段のエラーのページ (10.2)', () => {
  it('辞書を使わず、日英の固定の文とトップへのリンクを出す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { default: GlobalError } = await import('../../app/global-error');
    // <html> から描く部品なので、HTML の文字列にして確かめる
    const { renderToStaticMarkup } = await import('react-dom/server');
    const html = renderToStaticMarkup(<GlobalError error={new Error('layout broke')} retry={() => {}} reset={() => {}} />);
    expect(html).toContain('<html lang="ja">');
    expect(html).toContain('サーバでエラーが起きました。時間をおいてもう一度お試しください。');
    expect(html).toContain('<p lang="en">Something went wrong on the server. Please try again later.</p>');
    expect(html).toContain('<a href="/">');
    expect(html).not.toContain('layout broke');
  });
});

describe('テスト用に例外を投げるページ', () => {
  it('開発のサーバでは例外を投げる（エラーのページの E2E のため）', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const { default: Throw } = await import('../../app/test-only/throw/page');
    expect(() => Throw()).toThrow('test-only');
  });

  it('本番では見つからないページにする', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const { default: Throw } = await import('../../app/test-only/throw/page');
    expect(() => Throw()).toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  });
});
