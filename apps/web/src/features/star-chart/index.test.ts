// 星図の機能の入口（080 の design.md「PlaceAndSky」の starChartHref）の単体テスト (8.2)。
// 080 の「この場所の星図を見る」の URL が、050 の条件の読み取り（parseConditions）でそのまま読めることを確かめる
import { describe, expect, it } from 'vitest';
import { parseConditions } from './conditions';
import * as entry from './index';

const { starChartHref } = entry;
const NOW = new Date('2026-11-16T11:00:30Z');

function parseHref(href: string) {
  const url = new URL(href, 'https://example.test');
  return { pathname: url.pathname, params: url.searchParams, parsed: parseConditions(url.searchParams, NOW) };
}

describe('入口（index.ts）', () => {
  it('starChartHref だけを書き出す', () => {
    expect(Object.keys(entry)).toEqual(['starChartHref']);
  });
});

describe('starChartHref (8.2)', () => {
  it('/star-chart に、日本時間の日時、緯度、経度、名前、既定の限界等級を付ける', () => {
    const href = starChartHref({ at: '2026-11-16T17:45', latitude: 35.9472, longitude: 138.4769, name: '長野県 南牧村' });
    const { pathname, params } = parseHref(href);
    expect(pathname).toBe('/star-chart');
    expect(Object.fromEntries(params)).toEqual({ at: '2026-11-16T17:45', lat: '35.9472', lon: '138.4769', mag: '5', name: '長野県 南牧村' });
  });

  it('050 の条件の読み取りで、誤りなく同じ日時、地点、名前に戻る', () => {
    const href = starChartHref({ at: '2027-01-10T21:00', latitude: -33.8688, longitude: 151.2093, name: 'Sydney, New South Wales' });
    expect(parseHref(href).parsed).toEqual({
      conditions: { at: '2027-01-10T21:00', latitude: -33.8688, longitude: 151.2093, place: { kind: 'named', name: 'Sydney, New South Wales' }, limit: 5 },
      invalid: [],
    });
  });

  it('緯度経度は小数 4 桁に丸めて書く', () => {
    const { params } = parseHref(starChartHref({ at: '2026-11-16T20:00', latitude: 35.68954321, longitude: 139.69171234, name: '東京都 新宿区' }));
    expect(params.get('lat')).toBe('35.6895');
    expect(params.get('lon')).toBe('139.6917');
  });

  it('名前は 40 文字（サロゲートペアは 1 文字）までにし、050 の読み取りで誤りにならない', () => {
    const name = '𩸽'.repeat(45);
    const { params, parsed } = parseHref(starChartHref({ at: '2026-11-16T20:00', latitude: 35, longitude: 139, name }));
    expect(params.get('name')).toBe('𩸽'.repeat(40));
    expect(parsed.invalid).toEqual([]);
  });

  it('名前が空なら name を付けず、緯度経度だけの地点にする', () => {
    const { params, parsed } = parseHref(starChartHref({ at: '2026-11-16T20:00', latitude: 35, longitude: 139, name: '' }));
    expect(params.has('name')).toBe(false);
    expect(parsed).toEqual({ conditions: { at: '2026-11-16T20:00', latitude: 35, longitude: 139, place: { kind: 'coordinates' }, limit: 5 }, invalid: [] });
  });
});
