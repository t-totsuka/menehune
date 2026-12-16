// 公開の入口（design.md「StarCatalogPackage」）の単体テスト。入口が契約を書き出すことと、
// 星表の読み込み（loadStarCatalog）が data/ を等級の昇順の星表にし、1 度読めば同じ結果を返すことを確かめる (6.2, 6.3)
import { describe, expect, it } from 'vitest';
import * as contract from './contract';
import * as entry from './index';
import { loadStarCatalog, MAGNITUDE_LIMITS } from './index';

describe('@menehune/star-catalog entry', () => {
  it('re-exports the contract', () => {
    for (const [name, value] of Object.entries(contract)) {
      expect(entry).toHaveProperty(name, value);
    }
  });
});

describe('loadStarCatalog', () => {
  it('loads the 8,404 stars in ascending V magnitude and the 88 constellations (6.3)', async () => {
    const catalog = await loadStarCatalog();
    expect(catalog.stars).toHaveLength(8404);
    expect(catalog.constellations).toHaveLength(88);
    for (let i = 1; i < catalog.stars.length; i += 1) {
      expect((catalog.stars[i - 1]?.vmag ?? NaN) <= (catalog.stars[i]?.vmag ?? NaN), `star ${i}`).toBe(true);
    }
    expect(catalog.stars[0]).toEqual({ hr: 2491, vector: [-0.187454, 0.939218, -0.28763], vmag: -1.46, named: true });
  });

  it('lets each magnitude limit be a slice from the start of the stars (6.2, 6.3)', async () => {
    const { stars } = await loadStarCatalog();
    const counts: Record<string, number> = {};
    for (const limit of MAGNITUDE_LIMITS) {
      const end = stars.findIndex((star) => star.vmag > limit);
      const slice = stars.slice(0, end === -1 ? stars.length : end);
      expect(slice.length, `limit ${limit}`).toBe(stars.filter((star) => star.vmag <= limit).length);
      expect(slice.every((star) => star.vmag <= limit)).toBe(true);
      counts[limit] = slice.length;
    }
    // 6.5 等は星表のすべて（要件 6.2。前処理が V 6.5 より暗い恒星を除いている）
    expect(counts[6.5]).toBe(stars.length);
    // 暗くするほど多く描く
    expect(counts[4]).toBeLessThan(counts[5] ?? 0);
    expect(counts[5]).toBeLessThan(counts[6.5] ?? 0);
  });

  it('returns the same catalog object on the second call', async () => {
    const first = await loadStarCatalog();
    expect(await loadStarCatalog()).toBe(first);
  });
});
