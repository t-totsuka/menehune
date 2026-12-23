import type { PlaceName } from '@menehune/shared';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { PlaceLine } from './PlaceLine';

const JAPAN = { code: 'JP', ja: '日本', en: 'Japan' } as const;
const MINAMIMAKI: PlaceName = { country: JAPAN, prefecture: { code: '20', ja: '長野県' }, municipality: '南牧村' };
const NAGANO: PlaceName = { country: JAPAN, prefecture: { code: '20', ja: '長野県' }, municipality: null };
const FRANCE_ONLY: PlaceName = { country: { code: 'FR', ja: 'フランス', en: 'France' }, prefecture: null, municipality: null };

describe('PlaceLine (9.1, 9.2, 9.3)', () => {
  it('地名があれば 1 行（1 つの段落）で出す。日本語は「都道府県 市区町村」 (9.1, 9.3)', () => {
    const { container } = renderWithI18n(<PlaceLine place={MINAMIMAKI} />);
    expect(container.children).toHaveLength(1);
    const line = container.firstElementChild;
    expect(line?.tagName).toBe('P');
    expect(line?.textContent).toBe('長野県 南牧村');
  });

  it('英語は「市区町村, 都道府県の英語名」', () => {
    const { container } = renderWithI18n(<PlaceLine place={MINAMIMAKI} />, { locale: 'en' });
    expect(container.textContent).toBe('南牧村, Nagano');
  });

  it('都道府県だけ、国だけの地名もその名前で出す', () => {
    const { container, unmount } = renderWithI18n(<PlaceLine place={NAGANO} />);
    expect(container.textContent).toBe('長野県');
    unmount();
    const en = renderWithI18n(<PlaceLine place={FRANCE_ONLY} />, { locale: 'en' });
    expect(en.container.textContent).toBe('France');
  });

  it('地名がなければ何も描かない (9.2)', () => {
    const { container } = renderWithI18n(<PlaceLine place={null} />);
    expect(container.innerHTML).toBe('');
  });
});
