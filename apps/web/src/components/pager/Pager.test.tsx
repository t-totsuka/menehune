import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { Pager } from './Pager';

const nav = () => screen.getByRole('navigation', { name: '投稿の一覧のページ' });

describe('Pager (6.3, 9.3)', () => {
  it('件数がページの件数以下なら何も描かない', () => {
    const { container } = renderWithI18n(<Pager page={1} total={30} pageSize={30} onChange={() => {}} label="投稿の一覧のページ" />);
    expect(container.innerHTML).toBe('');
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('0 件でも何も描かない', () => {
    const { container } = renderWithI18n(<Pager page={1} total={0} pageSize={30} onChange={() => {}} label="投稿の一覧のページ" />);
    expect(container.innerHTML).toBe('');
  });

  it('名前の付いた navigation に、範囲の文字、前へ、すべてのページ番号、次へを出す', () => {
    renderWithI18n(<Pager page={2} total={75} pageSize={30} onChange={() => {}} label="投稿の一覧のページ" />);
    expect(within(nav()).getByText('31〜60件目 / 全75件')).toBeTruthy();
    const buttons = within(nav()).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['‹前へ', '1', '2', '3', '次へ›']);
    expect(within(nav()).getByRole('button', { name: '2 ページ目' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav()).getByRole('button', { name: '1 ページ目' }).hasAttribute('aria-current')).toBe(false);
    expect(within(nav()).getByRole('list')).toBeTruthy();
  });

  it('最後のページの範囲は、全体の件数で止める', () => {
    renderWithI18n(<Pager page={3} total={75} pageSize={30} onChange={() => {}} label="投稿の一覧のページ" />);
    expect(within(nav()).getByText('61〜75件目 / 全75件')).toBeTruthy();
  });

  it('最初のページでは「前へ」、最後のページでは「次へ」を押せない', () => {
    const { rerender } = renderWithI18n(<Pager page={1} total={75} pageSize={30} onChange={() => {}} label="投稿の一覧のページ" />);
    expect(screen.getByRole('button', { name: '前へ' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: '次へ' }).hasAttribute('disabled')).toBe(false);
    rerender(<Pager page={3} total={75} pageSize={30} onChange={() => {}} label="投稿の一覧のページ" />);
    expect(screen.getByRole('button', { name: '前へ' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('button', { name: '次へ' }).hasAttribute('disabled')).toBe(true);
  });

  it('前へ、次へ、ページ番号で onChange を呼ぶ。いまのページを押しても呼ばない', () => {
    const onChange = vi.fn();
    renderWithI18n(<Pager page={2} total={75} pageSize={30} onChange={onChange} label="投稿の一覧のページ" />);
    fireEvent.click(screen.getByRole('button', { name: '前へ' }));
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    fireEvent.click(screen.getByRole('button', { name: '3 ページ目' }));
    fireEvent.click(screen.getByRole('button', { name: '2 ページ目' }));
    expect(onChange.mock.calls).toEqual([[1], [3], [3]]);
  });

  it('英語の辞書でも文言を出す', () => {
    renderWithI18n(<Pager page={1} total={31} pageSize={30} onChange={() => {}} label="Pages of the post list" />, { locale: 'en' });
    expect(screen.getByRole('navigation', { name: 'Pages of the post list' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next' })).toBeTruthy();
  });
});
