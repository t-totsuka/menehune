import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { PostBody } from './PostBody';

describe('PostBody (5.3, 5.4, 7.9)', () => {
  it('<script> などの HTML を、要素にせず文字のまま出す（5.4）', () => {
    const body = '<script>alert(1)</script><b>太字</b><img src=x onerror="alert(2)">';
    const { container } = renderWithI18n(<PostBody body={body} />);
    expect(container.querySelector('script, b, img')).toBeNull();
    expect(container.textContent).toBe(body);
  });

  it('改行を保つ（5.3）', () => {
    const { container } = renderWithI18n(<PostBody body={'1 行目\n\n3 行目'} />);
    const paragraph = container.querySelector('p');
    expect(paragraph?.textContent).toBe('1 行目\n\n3 行目');
    expect(container.querySelector('br')).toBeNull();
  });

  it('URL を外部のサイトへのリンクにし、rel を付ける（5.3）', () => {
    renderWithI18n(<PostBody body="詳しくはhttps://example.com/a?b=1&c=2を見て" />);
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe('https://example.com/a?b=1&c=2');
    expect(link.getAttribute('rel')).toBe('nofollow ugc noopener noreferrer');
    expect(link.getAttribute('target')).toBeNull();
  });

  it('リンクに、見える印と読み上げ用の「外部のサイト」の文字を添える', () => {
    renderWithI18n(<PostBody body="see https://example.com" />);
    const link = screen.getByRole('link');
    // 読み上げでは、URL のあとに「（外部のサイト）」が続く
    expect(link.textContent).toContain('https://example.com');
    expect(screen.getByRole('link', { name: 'https://example.com（外部のサイト）' })).toBe(link);
    const hidden = link.querySelector('.visually-hidden');
    expect(hidden?.textContent).toBe('（外部のサイト）');
    // 見える印は記号で、読み上げでは二重に読ませない
    const marker = link.querySelector('[aria-hidden="true"]');
    expect(marker).not.toBeNull();
    expect(marker?.textContent?.trim()).not.toBe('');
  });

  it('選んでいる言語で読み上げ用の文字を出す', () => {
    renderWithI18n(<PostBody body="https://example.com" />, { locale: 'en' });
    expect(screen.getByRole('link').querySelector('.visually-hidden')?.textContent).toBe('(external site)');
  });

  it('http と https のほかはリンクにしない', () => {
    renderWithI18n(<PostBody body="javascript:alert(1) data:text/html,x ftp://example.com" />);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('URL の中の記号も、リンクの文字として文字のまま出す', () => {
    const { container } = renderWithI18n(<PostBody body={'https://example.com/?q=<b>x</b>'} />);
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getByRole('link').getAttribute('href')).toBe('https://example.com/?q=');
  });

  it('複数の URL と文字を、出てくる順に描く', () => {
    const { container } = renderWithI18n(<PostBody body="a https://x.example b https://y.example c" />);
    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['https://x.example', 'https://y.example']);
    expect(container.querySelector('p')?.firstChild?.textContent).toBe('a ');
  });
});
