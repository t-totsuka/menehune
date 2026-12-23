import { describe, expect, it } from 'vitest';
import { loadMapConfig } from './map-config';

const BASE = { API_INTERNAL_URL: 'http://api:8787' };

describe('loadMapConfig (11.4)', () => {
  it('既定は地理院タイルの標準地図', () => {
    expect(loadMapConfig(BASE)).toEqual({
      tileUrl: 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',
      attribution: '地理院タイル',
      attributionUrl: 'https://maps.gsi.go.jp/development/ichiran.html',
      maxZoom: 18,
      maxZoomAbroad: 8,
    });
  });

  it('Web の環境変数 MAP_* から作る', () => {
    expect(
      loadMapConfig({
        ...BASE,
        MAP_TILE_URL: 'https://tiles.example.test/{z}/{x}/{y}.png',
        MAP_TILE_ATTRIBUTION: 'Example Tiles',
        MAP_TILE_ATTRIBUTION_URL: 'https://tiles.example.test/about',
        MAP_MAX_ZOOM: '17',
        MAP_MAX_ZOOM_ABROAD: '6',
      }),
    ).toEqual({
      tileUrl: 'https://tiles.example.test/{z}/{x}/{y}.png',
      attribution: 'Example Tiles',
      attributionUrl: 'https://tiles.example.test/about',
      maxZoom: 17,
      maxZoomAbroad: 6,
    });
  });
});
