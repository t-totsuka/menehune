// 公開位置から地図に示すもの（design.md「LeafletMap」の MapSubject）を作る単体テスト (5.4)
import type { PlaceName, PublicLocation } from '@menehune/shared';
import { describe, expect, it } from 'vitest';
import { mapSubjectOf } from './map-subject';

const place: PlaceName = { country: { code: 'JP', ja: '日本', en: 'Japan' }, prefecture: { code: '20', ja: '長野県' }, municipality: '南牧村' };
const point = { latitude: 35.9, longitude: 138.5 };

describe('mapSubjectOf', () => {
  it('「正確な地点」は点、「約 1 km」は円', () => {
    expect(mapSubjectOf({ effective: 'exact', point, place, domestic: true, timeZone: 'Asia/Tokyo' })).toEqual({ kind: 'point', point });
    expect(
      mapSubjectOf({ effective: 'fuzzed-1km', center: point, radiusMeters: 1000, place, domestic: true, timeZone: 'Asia/Tokyo' }),
    ).toEqual({ kind: 'circle', center: point, radiusMeters: 1000 });
  });

  it('市区町村と都道府県は区域の形の窓口、国は国の形の窓口', () => {
    const area = (effective: 'municipality' | 'prefecture', areaCode: string): PublicLocation => ({
      effective,
      areaCode,
      point,
      place,
      domestic: true,
      timeZone: 'Asia/Tokyo',
    });
    expect(mapSubjectOf(area('municipality', '20304'))).toEqual({ kind: 'area', shapeUrl: '/api/geo/areas/municipality/20304' });
    expect(mapSubjectOf(area('prefecture', '20'))).toEqual({ kind: 'area', shapeUrl: '/api/geo/areas/prefecture/20' });
    expect(mapSubjectOf({ effective: 'country', countryCode: 'KR', place, domestic: false })).toEqual({
      kind: 'area',
      shapeUrl: '/api/geo/countries/KR',
    });
  });
});
