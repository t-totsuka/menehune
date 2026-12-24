// 精度の選択（design.md「PrecisionPicker」と 080 の「LocationField / PrecisionField」）の部品のテスト (2.1, 13.3)。
// 080 の位置の欄が、入口（index.ts）から使い、誤りを aria-describedby と aria-invalid で結び付ける
import { fireEvent, screen } from '@testing-library/react';
import { LOCATION_PRECISIONS } from '@menehune/shared';
import { describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { PrecisionPicker } from './index';

describe('PrecisionPicker (2.1, 13.3)', () => {
  it('5 段階のラジオを順に出し、選んだ段階を onChange に渡す (2.1)', () => {
    const onChange = vi.fn();
    renderWithI18n(<PrecisionPicker value="prefecture" onChange={onChange} />);
    const radios = screen.getAllByRole('radio');
    expect(radios.map((radio) => (radio as HTMLInputElement).value)).toEqual([...LOCATION_PRECISIONS]);
    expect(screen.getByRole('radio', { checked: true }).getAttribute('value')).toBe('prefecture');
    fireEvent.click(radios[0] as HTMLElement);
    expect(onChange).toHaveBeenCalledWith(LOCATION_PRECISIONS[0]);
  });

  it('誤りがなければ、fieldset に aria-invalid も aria-describedby も付けない（060 の設定の画面と同じ）', () => {
    renderWithI18n(<PrecisionPicker value="prefecture" onChange={() => {}} />);
    const group = screen.getByRole('group');
    expect(group.hasAttribute('aria-invalid')).toBe(false);
    expect(group.hasAttribute('aria-describedby')).toBe(false);
  });

  it('誤りがあると、fieldset に aria-invalid="true" と、渡された誤りの id への aria-describedby を付ける (13.3)', () => {
    renderWithI18n(
      <>
        <PrecisionPicker value="exact" onChange={() => {}} invalid describedBy="location-precision-error" />
        <p id="location-precision-error">位置の公開精度を選んでください</p>
      </>,
    );
    const group = screen.getByRole('group');
    expect(group.getAttribute('aria-invalid')).toBe('true');
    expect(group.getAttribute('aria-describedby')).toBe('location-precision-error');
    expect(screen.getByRole('group', { description: '位置の公開精度を選んでください' })).toBe(group);
  });

  it('ラジオごとの説明の結び付けは、誤りがあっても変えない (2.1)', () => {
    renderWithI18n(<PrecisionPicker value="exact" onChange={() => {}} invalid describedBy="err" />);
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio.getAttribute('aria-describedby')).toMatch(/-description$/);
    }
  });
});
