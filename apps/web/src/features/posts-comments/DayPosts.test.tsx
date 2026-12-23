import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import type { Loaded, Page } from '../../components/pager/types';
import type { PostSummary } from './client-api';

// 2 ページ目からの読み取り（ブラウザの API の呼び出し）を差し替える
const browser = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('./client-api', () => ({
  loadDayPostsPage: browser.load,
}));

const { DayPosts } = await import('./DayPosts');

const DATE = '2027-03-20';
/** 日本時間の今日（テストでは固定の値を渡す） */
const TODAY = '2027-03-01';

/** n 件目の投稿（新しい順） */
function postOf(n: number, targetDate = DATE): PostSummary {
  return {
    id: `0b7e6d3c-1f2a-4b5c-8d9e-${String(n).padStart(12, '0')}`,
    authorName: `会員${n}`,
    targetDate,
    excerpt: `本文の冒頭 ${n}`,
    guestVisible: n % 2 === 0,
    createdAt: '2027-02-20T03:00:00.000Z',
    place: null,
  };
}

/** total 件の一覧の page ページ目 */
function pageOf(page: number, total: number, targetDate = DATE): Page<PostSummary> {
  const from = (page - 1) * 30 + 1;
  const to = Math.min(total, page * 30);
  const items = from > to ? [] : Array.from({ length: to - from + 1 }, (_, i) => postOf(from + i, targetDate));
  return { items, total, page, pageSize: 30 };
}

const ok = (data: Page<PostSummary>): Loaded<Page<PostSummary>> => ({ ok: true, data });

function renderDay(options: { date?: string; isMember?: boolean; result?: Loaded<Page<PostSummary>>; locale?: 'ja' | 'en' } = {}) {
  const { date = DATE, isMember = true, result = ok(pageOf(1, 3, date)), locale = 'ja' } = options;
  return renderWithI18n(<DayPosts date={date} today={TODAY} isMember={isMember} result={result} />, { locale });
}

const region = () => screen.getByRole('region', { name: '投稿' });
const newPostLink = () => screen.queryByRole('link', { name: '投稿する' });

afterEach(() => {
  browser.load.mockReset();
});

describe('DayPosts (6.2–6.9)', () => {
  it('読み上げ用の見出し「投稿」の区画に、受け取った順（新しい順）に PostCard を出す (6.2, 6.7)', () => {
    renderDay();
    const heading = within(region()).getByRole('heading', { level: 2, name: '投稿' });
    expect(heading.className).toContain('visually-hidden');
    expect(heading.getAttribute('tabindex')).toBe('-1');
    const articles = within(region()).getAllByRole('article');
    expect(articles.map((article) => within(article).getByText(/^本文の冒頭/).textContent)).toEqual([
      '本文の冒頭 1',
      '本文の冒頭 2',
      '本文の冒頭 3',
    ]);
    expect(within(articles[0]!).getByRole('link', { name: '会員1 さんの投稿（2027年3月20日(土)）' }).getAttribute('href')).toBe(
      `/posts/${postOf(1).id}`,
    );
  });

  it('会員で、日付が今日から翌年の 12 月 31 日までなら、その日付を初期値にした「投稿する」を出す (6.5)', () => {
    renderDay();
    expect(newPostLink()?.getAttribute('href')).toBe(`/posts/new?date=${DATE}`);
  });

  it.each([
    ['今日', TODAY],
    ['翌年の 12 月 31 日', '2028-12-31'],
  ])('範囲の端（%s）でも「投稿する」を出す (6.5)', (_name, date) => {
    renderDay({ date });
    expect(newPostLink()?.getAttribute('href')).toBe(`/posts/new?date=${date}`);
  });

  it('未ログインなら「投稿する」を出さず、一覧は出す (6.6)', () => {
    renderDay({ isMember: false });
    expect(newPostLink()).toBeNull();
    expect(within(region()).getAllByRole('article')).toHaveLength(3);
  });

  it('今日より前の日なら、会員でも「投稿する」を出さず、一覧は出す (6.4, 6.6)', () => {
    renderDay({ date: '2027-02-28', result: ok(pageOf(1, 2, '2027-02-28')) });
    expect(newPostLink()).toBeNull();
    expect(within(region()).getAllByRole('article')).toHaveLength(2);
  });

  it('翌々年の 1 月 1 日からは「投稿する」を出さない (6.5)', () => {
    renderDay({ date: '2029-01-01', result: ok(pageOf(1, 0, '2029-01-01')) });
    expect(newPostLink()).toBeNull();
  });

  it('0 件なら、投稿がないことを出し、一覧とページ送りは出さない (6.8)', () => {
    renderDay({ result: ok(pageOf(1, 0)) });
    expect(within(region()).getByText('まだ投稿はありません。')).toBeTruthy();
    expect(within(region()).queryByRole('list')).toBeNull();
    expect(within(region()).queryByRole('navigation')).toBeNull();
    expect(within(region()).queryByRole('alert')).toBeNull();
    // 会員で範囲の中なら、0 件でも「投稿する」は出す
    expect(newPostLink()).not.toBeNull();
  });

  it('取得に失敗したら、区画の中に取得できなかったことを出し、見出しは残す (6.9)', () => {
    renderDay({ result: { ok: false, messageKey: 'post.error.list-fetch' } });
    expect(within(region()).getByRole('alert').textContent).toBe(
      '投稿の一覧を取得できませんでした。時間をおいてもう一度お試しください。',
    );
    expect(within(region()).getByRole('heading', { name: '投稿' })).toBeTruthy();
    expect(within(region()).queryByRole('list')).toBeNull();
    expect(within(region()).queryByText('まだ投稿はありません。')).toBeNull();
  });

  it('30 件ならページ送りを出さない (6.3)', () => {
    renderDay({ result: ok(pageOf(1, 30)) });
    expect(within(region()).getAllByRole('article')).toHaveLength(30);
    expect(within(region()).queryByRole('navigation')).toBeNull();
  });

  it('31 件ならページ送りを出し、2 ページ目はブラウザでその日付の 2 ページ目を読む (6.3)', async () => {
    browser.load.mockResolvedValue(ok(pageOf(2, 31)));
    renderDay({ result: ok(pageOf(1, 31)) });
    const pager = within(region()).getByRole('navigation', { name: '投稿の一覧のページ' });
    expect(within(pager).getByText('1〜30件目 / 全31件')).toBeTruthy();
    expect(within(region()).getAllByRole('article')).toHaveLength(30);

    fireEvent.click(within(pager).getByRole('button', { name: '2 ページ目' }));
    await waitFor(() => expect(within(region()).getAllByRole('article')).toHaveLength(1));
    expect(browser.load).toHaveBeenCalledWith(DATE, 2);
    expect(within(region()).getByText('本文の冒頭 31')).toBeTruthy();
    // ページを変えたら見出しにフォーカスを移す
    expect(document.activeElement).toBe(within(region()).getByRole('heading', { name: '投稿' }));
  });

  it('2 ページ目の読み取りに失敗したら、区画の中に取得できなかったことを出し、いまの一覧は残す (6.9)', async () => {
    browser.load.mockResolvedValue({ ok: false, messageKey: 'post.error.list-fetch' });
    renderDay({ result: ok(pageOf(1, 31)) });
    fireEvent.click(within(region()).getByRole('button', { name: '2 ページ目' }));
    await waitFor(() => expect(within(region()).getByRole('alert')).toBeTruthy());
    expect(within(region()).getByRole('alert').textContent).toBe(
      '投稿の一覧を取得できませんでした。時間をおいてもう一度お試しください。',
    );
    expect(within(region()).getAllByRole('article')).toHaveLength(30);
  });

  it('英語では英語の見出しと導線にする', () => {
    renderDay({ locale: 'en' });
    const english = screen.getByRole('region', { name: 'Posts' });
    expect(within(english).getByRole('heading', { level: 2 }).textContent).toBe('Posts');
    expect(within(english).getByRole('link', { name: 'Write a post' }).getAttribute('href')).toBe(`/posts/new?date=${DATE}`);
  });
});
