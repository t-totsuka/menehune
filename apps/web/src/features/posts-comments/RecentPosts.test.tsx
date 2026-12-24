import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import type { PostSummary } from './client-api';
import { RecentPosts } from './RecentPosts';

/** n 件目の投稿（新しい順） */
function postOf(n: number): PostSummary {
  return {
    id: `0b7e6d3c-1f2a-4b5c-8d9e-${String(n).padStart(12, '0')}`,
    authorName: `会員${n}`,
    targetDate: '2026-11-16',
    excerpt: `本文の冒頭 ${n}`,
    guestVisible: n % 2 === 0,
    createdAt: `2026-11-10T03:${String(59 - n).padStart(2, '0')}:00.000Z`,
    place: null,
  };
}

const TEN = Array.from({ length: 10 }, (_, i) => postOf(i + 1));

describe('RecentPosts (6.1, 6.7, 6.8, 6.9)', () => {
  it('見出し「新しい投稿」の節に、投稿を受け取った順（新しい順）に 1 件ずつ出す (6.1, 6.7)', () => {
    renderWithI18n(<RecentPosts result={{ ok: true, data: TEN }} />);
    const region = screen.getByRole('region', { name: '新しい投稿' });
    expect(within(region).getByRole('heading', { level: 2 }).textContent).toBe('新しい投稿');
    const items = within(within(region).getByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(10);
    expect(items.map((item) => within(item).getByRole('article').textContent)).toEqual(
      TEN.map((post) => expect.stringContaining(post.excerpt)),
    );
    // 一覧の 1 件は PostCard（詳細への導線と公開範囲の文字）
    expect(within(items[0]!).getByRole('link', { name: '会員1 さんの投稿（2026年11月16日(月)）' }).getAttribute('href')).toBe(
      `/posts/${TEN[0]!.id}`,
    );
    expect(within(items[1]!).getByText('公開範囲：ログインしていない人にも公開')).toBeTruthy();
  });

  it('10 件より多く渡されても、10 件までにする (6.1)', () => {
    renderWithI18n(<RecentPosts result={{ ok: true, data: [...TEN, postOf(11), postOf(12)] }} />);
    expect(screen.getAllByRole('article')).toHaveLength(10);
    expect(screen.queryByText('本文の冒頭 11')).toBeNull();
  });

  it('0 件なら、節の中に投稿がないことを出し、一覧は出さない (6.8)', () => {
    renderWithI18n(<RecentPosts result={{ ok: true, data: [] }} />);
    const region = screen.getByRole('region', { name: '新しい投稿' });
    expect(within(region).getByText('まだ投稿はありません。')).toBeTruthy();
    expect(within(region).queryByRole('list')).toBeNull();
    expect(within(region).queryByRole('alert')).toBeNull();
  });

  it('取得に失敗したら、節の中に取得できなかったことを出し、見出しは残す (6.9)', () => {
    renderWithI18n(<RecentPosts result={{ ok: false, messageKey: 'post.error.list-fetch' }} />);
    const region = screen.getByRole('region', { name: '新しい投稿' });
    expect(within(region).getByRole('alert').textContent).toBe(
      '投稿の一覧を取得できませんでした。時間をおいてもう一度お試しください。',
    );
    expect(within(region).queryByRole('list')).toBeNull();
    expect(within(region).queryByText('まだ投稿はありません。')).toBeNull();
  });

  it('英語では英語の見出しと文言にする', () => {
    renderWithI18n(<RecentPosts result={{ ok: true, data: [] }} />, { locale: 'en' });
    expect(screen.getByRole('region', { name: 'New Posts' })).toBeTruthy();
  });
});
