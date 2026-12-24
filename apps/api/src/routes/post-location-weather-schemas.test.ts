// 位置の入力のスキーマ（design.md「PostsCommentsRoute」の locationInputSchema、「Data Contracts & Integration」）の単体テスト。
// 緯度経度は有限の数で小数 6 桁まで、精度は 5 つのどれか。範囲（±90、±180）はここでは見ず、位置のサービスが
// out-of-range にする（1.13）
import { LOCATION_PRECISIONS } from '@menehune/shared';
import { describe, expect, it } from 'vitest';
import { hasAtMostDecimals, locationInputSchema } from './post-location-weather-schemas';

const VALID = { latitude: 35.681236, longitude: 139.767125, precision: 'municipality' };

describe('locationInputSchema', () => {
  it('小数 6 桁までの緯度経度と、5 つの精度のどれかを通す', () => {
    for (const precision of LOCATION_PRECISIONS) {
      expect(locationInputSchema.safeParse({ ...VALID, precision })).toEqual({ success: true, data: { ...VALID, precision } });
    }
    expect(locationInputSchema.safeParse({ latitude: 0, longitude: -180, precision: 'exact' }).success).toBe(true);
    expect(locationInputSchema.safeParse({ latitude: -89.999999, longitude: 179.999999, precision: 'exact' }).success).toBe(true);
  });

  it('範囲の外の値はスキーマでは拒まない（位置のサービスが out-of-range にする）', () => {
    expect(locationInputSchema.safeParse({ ...VALID, latitude: 90.5, longitude: -181 }).success).toBe(true);
  });

  it.each([
    ['緯度が小数 7 桁', { latitude: 35.6812361 }],
    ['経度が小数 7 桁', { longitude: 139.7671251 }],
    ['とても小さい値（1e-7）', { latitude: 1e-7 }],
    ['緯度が文字列', { latitude: '35.68' }],
    ['経度がない', { longitude: undefined }],
    ['緯度が null', { latitude: null }],
    ['精度が一覧にない', { precision: 'city' }],
    ['精度がない', { precision: undefined }],
  ])('%s なら拒む', (_label, patch) => {
    expect(locationInputSchema.safeParse({ ...VALID, ...patch }).success).toBe(false);
  });

  it('有限でない数（NaN、Infinity）を拒む', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(locationInputSchema.safeParse({ ...VALID, latitude: value }).success).toBe(false);
      expect(locationInputSchema.safeParse({ ...VALID, longitude: value }).success).toBe(false);
    }
  });
});

describe('hasAtMostDecimals', () => {
  it('整数と、指定の桁までの小数を通す', () => {
    for (const value of [0, -0, 90, -180, 0.1, 0.123456, -35.000001, 139.767125, 1e-6]) expect(hasAtMostDecimals(value, 6)).toBe(true);
  });

  it('指定の桁を超える小数を拒む', () => {
    for (const value of [0.1234567, -35.0000001, 1e-7, 139.76712501]) expect(hasAtMostDecimals(value, 6)).toBe(false);
  });
});
