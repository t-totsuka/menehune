import { ASTRO_EVENT_KINDS } from '@menehune/astro-core/contract';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EventKindIcon } from './EventKindIcon';

describe('EventKindIcon', () => {
  it('8 種類すべてに、読み上げない装飾の SVG がある', () => {
    expect(ASTRO_EVENT_KINDS).toHaveLength(8);
    const drawings = new Set<string>();
    for (const kind of ASTRO_EVENT_KINDS) {
      const { container, unmount } = render(<EventKindIcon kind={kind} />);
      const svg = container.querySelector('svg');
      expect(svg?.getAttribute('aria-hidden'), kind).toBe('true');
      expect(svg?.getAttribute('focusable'), kind).toBe('false');
      expect(svg?.getAttribute('data-icon'), kind).toBe(kind);
      expect(svg?.getAttribute('viewBox'), kind).toBe('0 0 16 16');
      expect(svg?.children.length ?? 0, kind).toBeGreaterThan(0);
      drawings.add(svg?.innerHTML ?? '');
      unmount();
    }
    // 種類ごとに違う形（留も新しい形を持つ）
    expect(drawings.size).toBe(8);
  });

  it('モック集の形を写す（衝：太陽と惑星が地球の両側）', () => {
    const { container } = render(<EventKindIcon kind="planet-opposition" />);
    expect(container.querySelectorAll('circle')).toHaveLength(3);
    expect(container.querySelector('line')?.getAttribute('stroke-dasharray')).toBe('1.5 1.5');
  });
});
