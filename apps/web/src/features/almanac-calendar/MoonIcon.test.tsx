import { MOON_PHASE_IDS } from '@menehune/almanac-core/contract';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MoonShape, PhaseMark } from './MoonIcon';

const litPath = (age: number): string | null => {
  const { container } = render(<MoonShape age={age} />);
  return container.querySelector('path')?.getAttribute('d') ?? null;
};

describe('MoonShape（月齢から描く月の形）(3.3, 3.4)', () => {
  it('装飾の SVG で、読み上げずフォーカスもしない', () => {
    const { container } = render(<MoonShape age={7.4} />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('focusable')).toBe('false');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 16 16');
    expect(svg?.getAttribute('data-moon-age')).toBe('7.4');
    expect(svg?.querySelector('circle')).not.toBeNull();
  });

  it('新月のころは光る部分を描かず、ほかの月齢は光る部分を描く', () => {
    expect(litPath(0)).toBeNull();
    expect(litPath(29.4)).toBeNull();
    for (const age of [3, 7.4, 14.8, 22, 27]) expect(litPath(age), String(age)).not.toBeNull();
  });

  it('満ちる月は右側、欠ける月は左側の縁を通る（日本から見た形）', () => {
    // 縁の弧の sweep（上から下へ）：右回りが 1
    expect(litPath(3)).toMatch(/^M 8 1\.5 A 6\.5 6\.5 0 0 1 8 14\.5 /);
    expect(litPath(26)).toMatch(/^M 8 1\.5 A 6\.5 6\.5 0 0 0 8 14\.5 /);
    // 月齢が違えば形が違う
    expect(new Set([3, 7.4, 11, 14.8, 18, 22, 26].map(litPath)).size).toBe(7);
  });
});

describe('PhaseMark（相の印）(3.3)', () => {
  it.each(MOON_PHASE_IDS.map((phase, i) => [phase, ['●', '◐', '○', '◑'][i]] as const))('%s は記号 %s と、その相の月の形', (phase, glyph) => {
    const { container } = render(<PhaseMark phase={phase} age={10} />);
    const mark = container.firstElementChild as HTMLElement;
    expect(mark.getAttribute('data-phase')).toBe(phase);
    expect(mark.textContent).toBe(glyph);
    expect(mark.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(mark.hasAttribute('aria-hidden')).toBe(false);
  });

  it('hidden を渡すと印ごと読み上げない（名前を文字で隣に出すとき）', () => {
    const { container } = render(<PhaseMark phase="full-moon" age={14.8} hidden />);
    expect((container.firstElementChild as HTMLElement).getAttribute('aria-hidden')).toBe('true');
  });
});
