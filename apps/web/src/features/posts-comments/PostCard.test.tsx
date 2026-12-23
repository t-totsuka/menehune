import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import type { PostSummary } from './client-api';
import { PostCard } from './PostCard';

const MINAMIMAKI = {
  country: { code: 'JP', ja: '日本', en: 'Japan' },
  prefecture: { code: '20', ja: '長野県' },
  municipality: '南牧村',
} as const;

const POST: PostSummary = {
  id: '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f',
  authorName: '星見の会員',
  targetDate: '2026-11-16',
  excerpt: '今夜はしし座流星群を見に行きます',
  guestVisible: true,
  createdAt: '2026-11-10T03:00:00.000Z',
  place: null,
};

describe('PostCard (6.7)', () => {
  it('投稿者の表示名、対象日、本文の冒頭、公開範囲の文字を出す', () => {
    renderWithI18n(<PostCard post={POST} />);
    const card = screen.getByRole('article');
    expect(within(card).getByText('投稿者：星見の会員')).toBeTruthy();
    expect(within(card).getByText('対象日')).toBeTruthy();
    const time = card.querySelector('time');
    expect(time?.getAttribute('datetime')).toBe('2026-11-16');
    expect(time?.textContent).toBe('2026年11月16日(月)');
    expect(within(card).getByText('今夜はしし座流星群を見に行きます')).toBeTruthy();
    expect(within(card).getByText('公開範囲：ログインしていない人にも公開')).toBeTruthy();
  });

  it('ログインしたユーザだけに公開する投稿は、その公開範囲の文字を出す', () => {
    renderWithI18n(<PostCard post={{ ...POST, guestVisible: false }} />);
    expect(screen.getByText('公開範囲：ログインしたユーザのみ')).toBeTruthy();
    expect(screen.queryByText('公開範囲：ログインしていない人にも公開')).toBeNull();
  });

  it('詳細の画面への導線を置く。名前に投稿者と対象日を含め、同じ日の投稿どうしでも区別できる', () => {
    renderWithI18n(<PostCard post={POST} />);
    const link = screen.getByRole('link', { name: '星見の会員 さんの投稿（2026年11月16日(月)）' });
    expect(link.getAttribute('href')).toBe('/posts/0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f');
    // 見えている文字（日付）は名前に含まれる
    expect(link.textContent).toBe('2026年11月16日(月)');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('記事の名前は導線と同じにする', () => {
    renderWithI18n(<PostCard post={POST} />);
    expect(screen.getByRole('article', { name: '星見の会員 さんの投稿（2026年11月16日(月)）' })).toBeTruthy();
  });

  it('本文の冒頭は HTML にせず文字のまま出す', () => {
    const { container } = renderWithI18n(<PostCard post={{ ...POST, excerpt: '<b>太字</b><script>x()</script>' }} />);
    expect(container.querySelector('b, script')).toBeNull();
    expect(screen.getByText('<b>太字</b><script>x()</script>')).toBeTruthy();
  });

  it('英語では英語の文言と日付にする', () => {
    renderWithI18n(<PostCard post={POST} />, { locale: 'en' });
    expect(screen.getByText('By 星見の会員')).toBeTruthy();
    expect(screen.getByText('Visibility: also shown to people who are not logged in')).toBeTruthy();
    expect(screen.getByRole('link', { name: "星見の会員's post (Mon, Nov 16, 2026)" })).toBeTruthy();
  });

  it('位置のある投稿は、地名を 1 行で出す (9.1)', () => {
    renderWithI18n(<PostCard post={{ ...POST, place: MINAMIMAKI }} />);
    expect(within(screen.getByRole('article')).getByText('長野県 南牧村')).toBeTruthy();
  });

  it('英語では、都道府県名を英語に、市区町村名を日本語の表記のままにする (9.1)', () => {
    renderWithI18n(<PostCard post={{ ...POST, place: MINAMIMAKI }} />, { locale: 'en' });
    expect(screen.getByText('南牧村, Nagano')).toBeTruthy();
  });

  it('位置のない投稿には、地名の行を出さない (9.2)', () => {
    renderWithI18n(<PostCard post={POST} />);
    expect(screen.getByRole('article').querySelectorAll('p')).toHaveLength(4);
  });
});
