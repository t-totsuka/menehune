// id の形の確かめ（ids.ts）
import { describe, expect, it } from 'vitest';
import { isUuid } from './ids';

describe('isUuid', () => {
  it('uuid の形なら true（大文字も通す）', () => {
    expect(isUuid('00000000-0000-4000-8000-000000000000')).toBe(true);
    expect(isUuid('0A1B2C3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D')).toBe(true);
  });

  it('uuid の形でなければ false', () => {
    for (const value of ['', 'not-a-uuid', '00000000-0000-4000-8000-00000000000', '00000000-0000-4000-8000-0000000000000', ' 00000000-0000-4000-8000-000000000000']) {
      expect(isUuid(value)).toBe(false);
    }
  });
});
