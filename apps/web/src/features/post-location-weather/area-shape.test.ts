// 区域の形の取得（design.md「LeafletMap」、「LocationRoute」の GET /api/geo/...）の単体テスト (5.4)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchAreaShape, type GeoJsonMultiPolygon } from './area-shape';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('location', new URL('http://localhost:3000/posts/1'));
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

const geometry: GeoJsonMultiPolygon = {
  type: 'MultiPolygon',
  coordinates: [
    [
      [
        [138.4, 35.9],
        [138.6, 35.9],
        [138.6, 36.0],
        [138.4, 35.9],
      ],
    ],
  ],
};

describe('fetchAreaShape', () => {
  it('同じ origin の窓口から形を読み、MultiPolygon を返す', async () => {
    fetchMock.mockResolvedValue(Response.json({ code: '20304', kind: 'municipality', geometry }));
    const signal = new AbortController().signal;
    await expect(fetchAreaShape('/api/geo/areas/municipality/20304', signal)).resolves.toEqual(geometry);
    const [input, init] = fetchMock.mock.lastCall as unknown as [URL, RequestInit];
    expect(String(input)).toBe('http://localhost:3000/api/geo/areas/municipality/20304');
    expect(init.signal).toBe(signal);
  });

  it('404、形の違い、通信の失敗、取り消しは null', async () => {
    const signal = new AbortController().signal;
    fetchMock.mockResolvedValueOnce(Response.json({ error: { code: 'not_found', messageKey: 'error.not-found' } }, { status: 404 }));
    await expect(fetchAreaShape('/api/geo/countries/XX', signal)).resolves.toBeNull();
    fetchMock.mockResolvedValueOnce(Response.json({ geometry: { type: 'Polygon', coordinates: [] } }));
    await expect(fetchAreaShape('/api/geo/countries/KR', signal)).resolves.toBeNull();
    fetchMock.mockResolvedValueOnce(new Response('not json'));
    await expect(fetchAreaShape('/api/geo/countries/KR', signal)).resolves.toBeNull();
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    await expect(fetchAreaShape('/api/geo/countries/KR', signal)).resolves.toBeNull();
  });
});
