// 地図に示すもの（design.md「LeafletMap」の MapSubject）と、公開位置からの組み立て (5.4)。
// サーバの部品（PlaceAndSky）からも呼ぶので、'use client' にせず、ブラウザだけのもの（Leaflet）を読み込まない
import type { LatLon, PublicLocation } from '@menehune/shared';

export type MapSubject =
  | { readonly kind: 'point'; readonly point: LatLon }
  | { readonly kind: 'circle'; readonly center: LatLon; readonly radiusMeters: number }
  /** /api/geo/areas/... か /api/geo/countries/... */
  | { readonly kind: 'area'; readonly shapeUrl: string };

/** 公開位置の精度に合わせて、点、円、区域（国）の形の窓口のどれかにする */
export function mapSubjectOf(location: PublicLocation): MapSubject {
  switch (location.effective) {
    case 'exact':
      return { kind: 'point', point: location.point };
    case 'fuzzed-1km':
      return { kind: 'circle', center: location.center, radiusMeters: location.radiusMeters };
    case 'municipality':
    case 'prefecture':
      return { kind: 'area', shapeUrl: `/api/geo/areas/${location.effective}/${encodeURIComponent(location.areaCode)}` };
    case 'country':
      return { kind: 'area', shapeUrl: `/api/geo/countries/${encodeURIComponent(location.countryCode)}` };
  }
}
