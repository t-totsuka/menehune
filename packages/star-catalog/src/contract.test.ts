// 星表の契約（design.md「StarCatalogPackage」）の単体テスト。限界等級の一覧と既定値、名前を付ける
// 恒星の基準と一覧（辞書のキー `star.hr{hr}` の正本）を確かめる
import { describe, expect, it } from 'vitest';
import { DEFAULT_MAGNITUDE_LIMIT, MAGNITUDE_LIMITS, NAMED_STAR_HRS, NAMED_STAR_VMAG_BELOW, POLARIS_HR } from './contract';

describe('star-catalog contract', () => {
  it('offers the limits 4, 5 and 6.5 and defaults to 5 (6.2)', () => {
    expect(MAGNITUDE_LIMITS).toEqual([4, 5, 6.5]);
    expect(DEFAULT_MAGNITUDE_LIMIT).toBe(5);
    expect(MAGNITUDE_LIMITS).toContain(DEFAULT_MAGNITUDE_LIMIT);
  });

  it('names stars brighter than V 1.5 and Polaris (6.4)', () => {
    expect(NAMED_STAR_VMAG_BELOW).toBe(1.5);
    expect(POLARIS_HR).toBe(424);
  });

  it('lists the 23 named stars without duplicates, including Polaris (6.4)', () => {
    expect(NAMED_STAR_HRS).toHaveLength(23);
    expect(new Set(NAMED_STAR_HRS).size).toBe(23);
    expect(NAMED_STAR_HRS).toContain(POLARIS_HR);
    // シリウス、ケンタウルス座 α の A と B（別に数える）
    expect(NAMED_STAR_HRS).toEqual(expect.arrayContaining([2491, 5459, 5460]));
    for (const hr of NAMED_STAR_HRS) {
      expect(Number.isInteger(hr) && hr >= 1 && hr <= 9110).toBe(true);
    }
  });

  it('freezes the constants so callers cannot change them', () => {
    expect(Object.isFrozen(MAGNITUDE_LIMITS)).toBe(true);
    expect(Object.isFrozen(NAMED_STAR_HRS)).toBe(true);
  });
});
