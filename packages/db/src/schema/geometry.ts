// PostGIS の点と多角形の列（SRID 4326）（design.md「LocationSchema」）。
// Drizzle の組み込みの geometry() は点だけで型も決めきれないため、customType で列の型を正確に書く。
// 点は TS では LatLon にし、書くときは SQL の ST_SetSRID(ST_MakePoint(経度, 緯度), 4326) にする。
// 読むときは PostGIS が返す EWKB（16 進）から経度と緯度を取り出す（ST_X、ST_Y と同じ値）。
// 区域の形（MultiPolygon）は取り込みの SQL でだけ書き、窓口は ST_AsGeoJSON で読むので、TS では EWKB の 16 進の文字列のまま扱う
import type { LatLon } from '@menehune/shared';
import { customType } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/** 緯度経度の座標系（WGS 84） */
export const SRID = 4326;

/** EWKB の型の値に SRID があることを示す印 */
const EWKB_SRID_FLAG = 0x20000000;
const WKB_POINT = 1;

/** PostGIS の点の EWKB（16 進）を緯度経度にする */
export function parsePointEwkb(hex: string): LatLon {
  const bytes = Buffer.from(hex, 'hex');
  const littleEndian = bytes.readUInt8(0) === 1;
  const readUInt32 = (offset: number) => (littleEndian ? bytes.readUInt32LE(offset) : bytes.readUInt32BE(offset));
  const readDouble = (offset: number) => (littleEndian ? bytes.readDoubleLE(offset) : bytes.readDoubleBE(offset));
  const type = readUInt32(1);
  if ((type & 0xff) !== WKB_POINT) throw new Error('geometry is not a point');
  const offset = type & EWKB_SRID_FLAG ? 9 : 5;
  return { longitude: readDouble(offset), latitude: readDouble(offset + 8) };
}

/** geometry(Point,4326) の列。値は緯度経度 */
export const point = customType<{ data: LatLon; driverData: string }>({
  dataType: () => `geometry(Point,${SRID})`,
  toDriver: (value) => sql`ST_SetSRID(ST_MakePoint(${value.longitude}, ${value.latitude}), ${sql.raw(String(SRID))})`,
  fromDriver: (value) => parsePointEwkb(value),
});

/** geometry(MultiPolygon,4326) の列。値は EWKB の 16 進の文字列（GeoJSON は ST_AsGeoJSON で読む） */
export const multiPolygon = customType<{ data: string; driverData: string }>({
  dataType: () => `geometry(MultiPolygon,${SRID})`,
});
