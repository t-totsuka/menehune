import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { VisibilityIcon } from './VisibilityIcon';

describe('VisibilityIcon (9.6)', () => {
  it('ログインしていない人にも公開する投稿は、地球のアイコンに読み上げ用の名前と、マウスを載せたときの説明を付ける', () => {
    renderWithI18n(<VisibilityIcon guestVisible />);
    const icon = screen.getByRole('img', { name: '公開範囲：ログインしていない人にも公開' });
    expect(icon.getAttribute('title')).toBe('公開範囲：ログインしていない人にも公開');
    expect(icon.getAttribute('data-visibility')).toBe('guests');
    expect(icon.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('ログインしたユーザだけに公開する投稿は、錠前のアイコンにする', () => {
    renderWithI18n(<VisibilityIcon guestVisible={false} />);
    const icon = screen.getByRole('img', { name: '公開範囲：ログインしたユーザのみ' });
    expect(icon.getAttribute('title')).toBe('公開範囲：ログインしたユーザのみ');
    expect(icon.getAttribute('data-visibility')).toBe('members');
  });

  it('2 つのアイコンは形が違う（色だけで区別しない）', () => {
    const { container: guests } = renderWithI18n(<VisibilityIcon guestVisible />);
    const { container: members } = renderWithI18n(<VisibilityIcon guestVisible={false} />);
    expect(guests.querySelector('svg')?.innerHTML).not.toBe(members.querySelector('svg')?.innerHTML);
  });

  it('フォーカスしない', () => {
    const { container } = renderWithI18n(<VisibilityIcon guestVisible />);
    const icon = screen.getByRole('img');
    expect(icon.hasAttribute('tabindex')).toBe(false);
    expect(container.querySelector('svg')?.getAttribute('focusable')).toBe('false');
    expect(container.querySelector('a, button, [tabindex]')).toBeNull();
  });

  it('英語では英語の名前にする', () => {
    renderWithI18n(<VisibilityIcon guestVisible={false} />, { locale: 'en' });
    expect(screen.getByRole('img', { name: 'Visibility: logged-in users only' })).toBeTruthy();
  });

  it('凡例のための飾りの形では、名前を付けず読み上げない', () => {
    const { container } = renderWithI18n(<VisibilityIcon guestVisible decorative />);
    expect(screen.queryByRole('img')).toBeNull();
    const wrapper = container.firstElementChild;
    expect(wrapper?.getAttribute('aria-hidden')).toBe('true');
    expect(wrapper?.hasAttribute('title')).toBe(false);
    expect(wrapper?.getAttribute('data-visibility')).toBe('guests');
  });
});
