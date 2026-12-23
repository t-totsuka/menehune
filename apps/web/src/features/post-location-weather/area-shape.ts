// 区域の形の取得（design.md「LeafletMap」、「LocationRoute」の GET /api/geo/areas/:kind/:code と /api/geo/countries/:code）(5.4)。
// 地図の部品（ブラウザ）から呼ぶ。形の経路はまだ API のアプリの型（AppType）にないので、型付きのクライアントではなく
// fetch で同じ origin の /api（Next.js の rewrites が API に転送する）へ送る。API のコードは読まず、形は下の構造の型で受ける
/** GeoJSON の MultiPolygon（座標は [経度, 緯度]。API の geo-lookup.ts の GeoJsonMultiPolygon と同じ形） */
export interface GeoJsonMultiPolygon {
  readonly type: 'MultiPolygon';
  readonly coordinates: number[][][][];
}

function geometryOf(body: unknown): GeoJsonMultiPolygon | null {
  if (typeof body !== 'object' || body === null || !('geometry' in body)) return null;
  const { geometry } = body;
  if (typeof geometry !== 'object' || geometry === null) return null;
  if (!('type' in geometry) || geometry.type !== 'MultiPolygon') return null;
  if (!('coordinates' in geometry) || !Array.isArray(geometry.coordinates)) return null;
  return { type: 'MultiPolygon', coordinates: geometry.coordinates as number[][][][] };
}

/**
 * 区域か国の形を読む（url は MapSubject の shapeUrl）。404、形の違い、通信の失敗、取り消しは null にし、例外にしない。
 * 呼ぶ側は null なら地図の代わりに説明文を出す (5.6)
 */
export async function fetchAreaShape(url: string, signal: AbortSignal): Promise<GeoJsonMultiPolygon | null> {
  try {
    const res = await fetch(new URL(url, globalThis.location.origin), { credentials: 'same-origin', signal });
    if (!res.ok) return null;
    return geometryOf(await res.json());
  } catch {
    return null;
  }
}
