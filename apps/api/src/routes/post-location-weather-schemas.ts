// 位置の入力のスキーマ（design.md「PostsCommentsRoute」の locationInputSchema、「Data Contracts & Integration」）。
// 地点の確かめの窓口（post-location-weather.ts）と、投稿の作成と編集の窓口（posts-comments.ts）が使う。
// ここでは形だけを確かめる：緯度経度は有限の数で小数 6 桁まで、精度は 5 つのどれか。
// 範囲（緯度 -90〜90、経度 -180〜180）と陸からの距離は、位置のサービスが out-of-range、far-from-land にする（1.13、1.14）
import { LOCATION_PRECISIONS } from '@menehune/shared';
import { z } from 'zod';

/** 入力の緯度経度の小数の桁数の上限 */
export const LOCATION_INPUT_DECIMALS = 6;

/**
 * 小数 digits 桁までの値か。10^digits 倍して整数に丸め、割り戻した値が元の値と同じなら通す
 * （小数 digits 桁までの 10 進の値は、どちらも同じ最も近い倍精度の値になる）
 */
export function hasAtMostDecimals(value: number, digits: number): boolean {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor === value;
}

const coordinate = z
  .number()
  .finite()
  .refine((value) => hasAtMostDecimals(value, LOCATION_INPUT_DECIMALS));

/** 位置の入力（LocationInput）。POST /api/locations/preview の本文と、投稿の本文の location */
export const locationInputSchema = z.object({
  latitude: coordinate,
  longitude: coordinate,
  precision: z.enum(LOCATION_PRECISIONS),
});
