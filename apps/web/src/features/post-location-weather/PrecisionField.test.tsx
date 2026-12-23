// 公開精度の折りたたみ（design.md「LocationField / PrecisionField」の PrecisionField）の部品のテスト (2.1, 2.3, 2.4, 2.5, 13.3)
import type { LocationPrecision } from '@menehune/shared';
import { fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { PrecisionField, type PrecisionFieldProps } from './PrecisionField';

function Harness(props: Omit<PrecisionFieldProps, 'value' | 'onChange'> & { readonly initial: LocationPrecision }) {
  const { initial, ...rest } = props;
  const [value, setValue] = useState<LocationPrecision>(initial);
  return <PrecisionField {...rest} value={value} onChange={setValue} />;
}

const detailsOf = (container: HTMLElement): HTMLDetailsElement => {
  const details = container.querySelector('details');
  if (details === null) throw new Error('details not found');
  return details;
};

describe('PrecisionField', () => {
  it('閉じた折りたたみにし、見出しに「位置の公開精度：{選んだ段階}」を出す (2.3)', () => {
    const { container } = renderWithI18n(<Harness initial="municipality" error={null} idPrefix="p" />);
    expect(detailsOf(container).open).toBe(false);
    expect(container.querySelector('summary')?.textContent).toBe('位置の公開精度：市区町村');
  });

  it('5 つの段階をそれぞれの説明つきで選べ、選ぶと見出しも変わる (2.1, 2.3)', () => {
    const { container } = renderWithI18n(<Harness initial="municipality" error={null} idPrefix="p" />);
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    const exact = screen.getByRole('radio', { name: '正確な地点' });
    expect(exact.getAttribute('aria-describedby')).toBeTruthy();
    fireEvent.click(exact);
    expect(container.querySelector('summary')?.textContent).toBe('位置の公開精度：正確な地点');
  });

  it('英語でも見出しに選んだ段階を出す (13.1)', () => {
    const { container } = renderWithI18n(<Harness initial="prefecture" error={null} idPrefix="p" />, { locale: 'en' });
    expect(container.querySelector('summary')?.textContent).toBe('Location Precision: Prefecture');
  });

  it('誤りがあれば開き、誤りを選択の近くに出して aria-describedby と aria-invalid で結び付ける (2.4, 13.3)', () => {
    const onChange = vi.fn();
    const { container, rerender } = renderWithI18n(<PrecisionField value="municipality" onChange={onChange} error={null} idPrefix="p" />);
    const group = screen.getByRole('group', { name: '位置の公開精度' });
    expect(group.getAttribute('aria-invalid')).toBeNull();
    expect(group.getAttribute('aria-describedby')).toBeNull();

    rerender(<PrecisionField value="municipality" onChange={onChange} error="location.error.precision-invalid" idPrefix="p" />);
    expect(detailsOf(container).open).toBe(true);
    const message = screen.getByText('位置の公開精度を選んでください。');
    expect(message.id).not.toBe('');
    expect(group.getAttribute('aria-invalid')).toBe('true');
    expect(group.getAttribute('aria-describedby')?.split(' ')).toContain(message.id);
    // 誤りは折りたたみの中（選択の近く）に出す
    expect(detailsOf(container).contains(message)).toBe(true);
  });

  it('初めから誤りがあれば、開いた状態で出す (2.4)', () => {
    const { container } = renderWithI18n(<Harness initial="country" error="location.error.precision-invalid" idPrefix="p" />);
    expect(detailsOf(container).open).toBe(true);
  });

  it('注記（国外）を渡すと、選択の近くに出して選択に結び付ける (2.5)', () => {
    renderWithI18n(<Harness initial="municipality" error={null} idPrefix="p" note="国外の注記" />);
    const note = screen.getByText('国外の注記');
    const group = screen.getByRole('group', { name: '位置の公開精度' });
    expect(group.getAttribute('aria-describedby')?.split(' ')).toContain(note.id);
    // 折りたたみを閉じていても見える
    expect(note.closest('details')).toBeNull();
  });
});
