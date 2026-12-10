import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// サーバの部品は要求の Cookie とヘッダーから言語を決め、メニューは URL から現在の項目を決める
const request = vi.hoisted(() => ({ headers: new Headers(), pathname: '/' }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => request.headers,
}));
vi.mock('next/navigation', () => ({ usePathname: () => request.pathname, useRouter: () => ({ refresh: () => {} }) }));

const { SiteHeader } = await import('./SiteHeader');
const { SiteFooter } = await import('./SiteFooter');
const { renderWithI18n } = await import('../../test/render');

beforeEach(() => {
  request.headers = new Headers();
  request.pathname = '/';
});

async function renderHeader(locale: 'ja' | 'en' = 'ja') {
  if (locale === 'en') request.headers.set('accept-language', 'en');
  return renderWithI18n(await SiteHeader(), { locale });
}

describe('SiteHeader', () => {
  it('最初のフォーカスの移動先は、本文へのスキップリンク (7.3)', async () => {
    const { container } = await renderHeader();
    const first = container.querySelector('a, button, input, select, textarea, [tabindex]');
    expect(first?.textContent).toBe('本文へ移動');
    expect(first?.getAttribute('href')).toBe('#main-content');
  });

  it('ロゴ（トップへ）とメインメニューを、モック集と同じ順で出す (7.1)', async () => {
    await renderHeader();
    const header = screen.getByRole('banner');
    const links = within(header).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);
    expect(links).toEqual([
      ['本文へ移動', '#main-content'],
      ['✦星と暦', '/'], // 印の ✦ は aria-hidden で、リンクの名前は「星と暦」（下の装飾のテスト）
      ['カレンダー', '/calendar'],
      ['天文現象', '/astro-events'],
      ['星図', '/star-chart'],
      ['自分の投稿', '/my-posts'],
      ['ログイン', '/login'], // 未ログインのアカウントの表示 (4.4)
    ]);
    expect(within(header).getByRole('navigation', { name: 'メインメニュー' })).toBeTruthy();
  });

  it('表示の言語の辞書で出す', async () => {
    await renderHeader('en');
    expect(screen.getByRole('link', { name: 'Calendar' }).getAttribute('href')).toBe('/calendar');
  });

  it('今いるページの項目に aria-current="page" を付ける (7.2)', async () => {
    request.pathname = '/calendar';
    await renderHeader();
    const current = screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page');
    expect(current.map((a) => a.textContent)).toEqual(['カレンダー']);
  });

  it('トップでは、どの項目にも aria-current を付けない', async () => {
    await renderHeader();
    expect(document.querySelector('[aria-current]')).toBeNull();
  });

  it('背景の星は、読み上げず、操作できない装飾 (8.8)', async () => {
    const { container } = await renderHeader();
    const svg = container.querySelector('header svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('focusable')).toBe('false');
    expect(svg?.querySelectorAll('circle, path')).toHaveLength(14);
    expect(svg?.querySelector('animate, animateTransform, animateMotion')).toBeNull();
    // ロゴの印も読み上げない
    expect(screen.getByRole('link', { name: '星と暦' }).querySelector('[aria-hidden="true"]')?.textContent).toBe('✦');
  });
});

describe('SiteFooter', () => {
  it('出典表示とプライバシーポリシーへのリンクを、名前付きのナビゲーションに置く (7.8)', async () => {
    render(await SiteFooter());
    const nav = within(screen.getByRole('contentinfo')).getByRole('navigation', { name: 'このサイトについて' });
    expect(within(nav).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['出典・クレジット', '/attribution'],
      ['プライバシーポリシー', '/privacy'],
    ]);
  });
});
