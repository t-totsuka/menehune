// 区域の判定の結果（design.md「GeoLookup」の Resolution）。
// 公開位置の計算（public-location.ts）と区域の判定（geo-lookup.ts）が同じ型を使うため、型だけをここに置く
import type { LatLon } from '@menehune/shared';

export type Resolution =
  | {
      readonly kind: 'domestic';
      readonly municipality: { readonly code: string; readonly name: string; readonly point: LatLon };
      readonly prefecture: { readonly code: string; readonly name: string; readonly point: LatLon };
      readonly country: { readonly code: 'JP'; readonly ja: string; readonly en: string };
    }
  | { readonly kind: 'abroad'; readonly country: { readonly code: string; readonly ja: string; readonly en: string } }
  | { readonly kind: 'far' };
