import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeView } from '../../../platform/member';
import { renderWithI18n } from '../../../test/render';

// 会員の読み取り（GET /api/me）を差し替える
const state = vi.hoisted(() => ({ member: null as MeView | null }));
vi.mock('../../../platform/member', () => ({ getMember: async () => state.member }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
// 地図の設定（サーバの環境変数）と、jsdom で描けない地図を差し替える
const MAP_CONFIG = vi.hoisted(() => ({
  tileUrl: 'https://tiles.example/{z}/{x}/{y}.png',
  attribution: '地理院タイル',
  attributionUrl: 'https://maps.gsi.go.jp/development/ichiran.html',
  maxZoom: 18,
  maxZoomAbroad: 8,
}));
vi.mock('../../../features/post-location-weather/map-config', () => ({ loadMapConfig: () => MAP_CONFIG }));
vi.mock('../../../features/post-location-weather/LeafletMap', () => ({ LeafletMap: () => <div data-testid="map" /> }));
vi.mock('../../../features/post-location-weather/client-api', () => ({ previewLocation: () => new Promise(() => undefined) }));

const { default: NewPostPage, generateMetadata } = await import('./page');

const MEMBER: MeView = {
  displayName: '星見の会員',
  isAdmin: false,
  locale: 'ja',
  settings: { defaultGuestVisible: false, defaultLocationPrecision: 'municipality', replyNotices: true },
};

beforeEach(() => {
  state.member = null;
  // 2026-12-19 10:00 JST（UTC では 01:00）
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-19T01:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

async function renderPage(date?: string | string[]) {
  const searchParams = Promise.resolve(date === undefined ? {} : { date });
  // Server の部品なので、待ってから言語の Provider で包んで描く
  return renderWithI18n(<>{await NewPostPage({ searchParams })}</>);
}

describe('投稿の作成の画面 (1.1, 1.2, 1.3, 1.11, 1.12)', () => {
  it('未ログインなら、入力欄を出さず、案内の 1 行とログインへの導線だけを出す (1.11)', async () => {
    const { container } = await renderPage();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('投稿を作成');
    expect(screen.getByText('投稿を作成・編集するには、ログインしてください。')).toBeTruthy();
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/login?next=%2Fposts%2Fnew']);
    expect(container.querySelectorAll('form, input, textarea, button')).toHaveLength(0);
  });

  it('未ログインで範囲の中の ?date= なら、ログインのあとに同じ日付の作成の画面へ戻す', async () => {
    await renderPage('2027-03-01');
    expect(screen.getByRole('link').getAttribute('href')).toBe(`/login?next=${encodeURIComponent('/posts/new?date=2027-03-01')}`);
  });

  it('会員には、対象日、本文、公開範囲の欄を出し、公開範囲の初期値は既定の公開範囲にする (1.1, 1.2)', async () => {
    state.member = MEMBER;
    await renderPage();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('投稿を作成');
    expect((screen.getByLabelText('対象日') as HTMLInputElement).value).toBe('2026-12-19');
    expect((screen.getByRole('textbox', { name: '本文' }) as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByRole('checkbox', { name: 'ログインしていない人にも公開する' }) as HTMLInputElement).checked).toBe(false);
    // モック用の注記は出さない (1.12)
    expect(document.body.textContent).not.toContain('保存されません');
    expect(document.body.textContent).not.toContain('固定のサンプル');
  });

  it('既定の公開範囲が「公開する」なら、チェックを入れて開く (1.2)', async () => {
    state.member = { ...MEMBER, settings: { ...MEMBER.settings, defaultGuestVisible: true } };
    await renderPage();
    expect((screen.getByRole('checkbox', { name: 'ログインしていない人にも公開する' }) as HTMLInputElement).checked).toBe(true);
  });

  it('範囲の中の ?date= を対象日の初期値にする (1.3)', async () => {
    state.member = MEMBER;
    await renderPage('2027-12-31');
    expect((screen.getByLabelText('対象日') as HTMLInputElement).value).toBe('2027-12-31');
  });

  it.each([['2026-12-18'], ['2028-01-01'], ['2027-02-30'], ['tomorrow'], [['2027-01-01', '2027-01-02']]])(
    '?date=%s は範囲の外か正しくないので、今日にする (1.3)',
    async (date) => {
      state.member = MEMBER;
      await renderPage(date);
      expect((screen.getByLabelText('対象日') as HTMLInputElement).value).toBe('2026-12-19');
    },
  );

  it('今日は日本時間で決める（UTC の 15:00 は翌日）', async () => {
    vi.setSystemTime(new Date('2026-12-19T15:00:00.000Z'));
    state.member = MEMBER;
    await renderPage();
    expect((screen.getByLabelText('対象日') as HTMLInputElement).value).toBe('2026-12-20');
  });

  it('「投稿に位置情報を付ける」はオフで、オンにすると公開精度の初期値は会員の既定の位置の精度 (080 の 1.1、1.2、2.2)', async () => {
    state.member = { ...MEMBER, settings: { ...MEMBER.settings, defaultLocationPrecision: 'prefecture' } };
    await renderPage();
    const box = screen.getByRole('checkbox', { name: '投稿に位置情報を付ける' }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(screen.getByText('位置の公開精度：都道府県')).toBeTruthy();
    expect(screen.getByTestId('map')).toBeTruthy();
  });

  it('ページの題名は、作成の画面の題名', async () => {
    expect(await generateMetadata()).toEqual({ title: '投稿を作成' });
  });
});
