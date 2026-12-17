// 恒星と星座の配列を作り、並べ、丸める純粋な関数（design.md「StarCatalogPackage」の Batch、要件 6.1、6.4、6.5、12.1〜12.3）。
// - 恒星：BSC5 の位置のある行のうち、V 等級が最も暗い限界等級（6.5）以下のものを J2000 の単位ベクトルにし
//   （6.5 等が「星表のすべて」になるよう、それより暗い 692 個を除く。要件 6.2）、V 等級の昇順（同じ等級は HR の昇順）に並べ、
//   V 等級 1.5 より明るい恒星と北極星に名前の印を付ける。data/stars.json は [hr, x, y, z, vmag, named] の配列
// - 星座：d3-celestial の MultiLineString の頂点を単位ベクトルの線分（2 点）にし、IAU の略号の小文字の ID で
//   88 星座にまとめる（蛇座は Caput と Cauda の 2 件を 1 つにし、名前の位置を 2 つ持つ）。ID の順に並べる
// - 数値は小数 6 桁に丸める。同じ sources/ から同じバイト列を作る（並び、丸め、キーの順を固定）
// d3-celestial の座標は [赤経（度、−180〜180）, 赤緯（度）]。constellations.json の名前（ja など）は読まない
import { MAGNITUDE_LIMITS, NAMED_STAR_VMAG_BELOW, POLARIS_HR, type UnitVector } from '../src/contract.ts';
import { parseBsc, type BscRecord } from './parse-bsc.ts';

/** data/stars.json の 1 行：[HR, x, y, z, V 等級, 名前の印（1 なら名前を付ける）] */
export type StarRow = readonly [hr: number, x: number, y: number, z: number, vmag: number, named: 0 | 1];

/** data/constellations.json の 1 件 */
export interface ConstellationRecord {
  readonly id: string;
  readonly segments: readonly (readonly [UnitVector, UnitVector])[];
  readonly labelAnchors: readonly UnitVector[];
}

/** 元のデータ（sources/ の中身） */
export interface CatalogSources {
  /** ybsc5.gz を展開した文字列 */
  readonly bscText: string;
  /** constellations.lines.json を JSON として読んだ値 */
  readonly constellationLines: unknown;
  /** constellations.json を JSON として読んだ値 */
  readonly constellationNames: unknown;
}

/** data/ に書く 2 つのファイルの中身 */
export interface CatalogFiles {
  readonly stars: string;
  readonly constellations: string;
}

const DEG = Math.PI / 180;
/** 星表に入れる最も暗い V 等級。最も暗い限界等級（6.5）で、6.5 等を選ぶと星表のすべてを描く（要件 6.2） */
const FAINTEST_VMAG = Math.max(...MAGNITUDE_LIMITS);

/** 小数 6 桁に丸める（1e-6 rad ≒ 0.2″）。−0 は 0 にする */
function round6(value: number): number {
  const rounded = Number(value.toFixed(6));
  return rounded === 0 ? 0 : rounded;
}

/** J2000 の赤経と赤緯（度）を、丸めた単位ベクトルにする（x は春分点、z は天の北極） */
export function raDecToVector(raDeg: number, decDeg: number): UnitVector {
  const ra = raDeg * DEG;
  const dec = decDeg * DEG;
  return [round6(Math.cos(dec) * Math.cos(ra)), round6(Math.cos(dec) * Math.sin(ra)), round6(Math.sin(dec))];
}

function recordToVector({ ra, dec }: BscRecord): UnitVector {
  const raDeg = (ra.hours + ra.minutes / 60 + ra.seconds / 3600) * 15;
  const decDeg = dec.sign * (dec.degrees + dec.minutes / 60 + dec.seconds / 3600);
  return raDecToVector(raDeg, decDeg);
}

/** V 等級 6.5 以下の恒星を data/stars.json の行にし、V 等級の昇順（同じ等級は HR の昇順）に並べる (6.2, 6.4, 6.5) */
export function buildStarRows(records: readonly BscRecord[]): StarRow[] {
  return records
    .filter((record) => record.vmag <= FAINTEST_VMAG)
    .sort((a, b) => a.vmag - b.vmag || a.hr - b.hr)
    .map((record) => {
      const [x, y, z] = recordToVector(record);
      const named = record.vmag < NAMED_STAR_VMAG_BELOW || record.hr === POLARIS_HR ? 1 : 0;
      return [record.hr, x, y, z, record.vmag, named] as const;
    });
}

interface SourceFeature {
  readonly id: string;
  readonly coordinates: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** GeoJSON の FeatureCollection を読み、各 Feature の ID と座標を返す。形が違えば理由を付けて例外にする */
function readFeatures(json: unknown, file: string, geometryType: string): SourceFeature[] {
  if (!isRecord(json) || json.type !== 'FeatureCollection' || !Array.isArray(json.features)) {
    throw new Error(`${file}: expected a FeatureCollection with a features array`);
  }
  return json.features.map((item: unknown, index) => {
    const id = isRecord(item) && typeof item.id === 'string' ? item.id : '?';
    const geometry = isRecord(item) ? item.geometry : undefined;
    if (!/^[A-Za-z]{3}$/.test(id) || !isRecord(geometry) || geometry.type !== geometryType) {
      throw new Error(`${file}: feature ${index} (${id}) must have a 3-letter IAU id and a ${geometryType} geometry`);
    }
    return { id, coordinates: geometry.coordinates };
  });
}

/** [赤経, 赤緯]（度）の点を単位ベクトルにする */
function pointToVector(point: unknown, where: string): UnitVector {
  if (!Array.isArray(point) || point.length !== 2 || !point.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    throw new Error(`${where}: coordinates must be [ra, dec] numbers`);
  }
  return raDecToVector(point[0] as number, point[1] as number);
}

/** MultiLineString の各線を、隣り合う頂点を結ぶ 2 点の線分にする */
function lineSegments(coordinates: unknown, where: string): [UnitVector, UnitVector][] {
  if (!Array.isArray(coordinates)) throw new Error(`${where}: coordinates must be an array of lines`);
  const segments: [UnitVector, UnitVector][] = [];
  for (const line of coordinates as unknown[]) {
    if (!Array.isArray(line) || line.length < 2) throw new Error(`${where}: each line must have at least 2 points`);
    const vertices = line.map((point) => pointToVector(point, where));
    for (let i = 1; i < vertices.length; i += 1) segments.push([vertices[i - 1] as UnitVector, vertices[i] as UnitVector]);
  }
  return segments;
}

/**
 * d3-celestial の星座線と名前の位置から、星座の配列を作る (6.5, 12.2)。
 * 同じ ID の Feature（蛇座の 2 件）は、線分と名前の位置をファイルの順につなげて 1 つにする。ID の順に並べる
 */
export function buildConstellationRecords(linesJson: unknown, namesJson: unknown): ConstellationRecord[] {
  const LINES = 'constellations.lines.json';
  const NAMES = 'constellations.json';
  const segmentsById = new Map<string, [UnitVector, UnitVector][]>();
  readFeatures(linesJson, LINES, 'MultiLineString').forEach(({ id, coordinates }, index) => {
    const key = id.toLowerCase();
    const segments = lineSegments(coordinates, `${LINES}: feature ${index} (${id})`);
    segmentsById.set(key, [...(segmentsById.get(key) ?? []), ...segments]);
  });
  const anchorsById = new Map<string, UnitVector[]>();
  readFeatures(namesJson, NAMES, 'Point').forEach(({ id, coordinates }, index) => {
    const key = id.toLowerCase();
    anchorsById.set(key, [...(anchorsById.get(key) ?? []), pointToVector(coordinates, `${NAMES}: feature ${index} (${id})`)]);
  });
  for (const id of anchorsById.keys()) {
    if (!segmentsById.has(id)) throw new Error(`${NAMES}: ${id} has a label but no lines in ${LINES}`);
  }
  return [...segmentsById.keys()].sort().map((id) => {
    const labelAnchors = anchorsById.get(id);
    if (labelAnchors === undefined) throw new Error(`${NAMES}: ${id} has lines but no label point`);
    return { id, segments: segmentsById.get(id) ?? [], labelAnchors };
  });
}

/** 1 行に 1 件の JSON の配列にする（差分を読みやすくし、行の数を件数にそろえる） */
function jsonLines(items: readonly unknown[]): string {
  return `[\n${items.map((item) => JSON.stringify(item)).join(',\n')}\n]\n`;
}

/** 元のデータから data/ の 2 つのファイルの中身を作る (12.1–12.3) */
export function buildCatalogFiles(sources: CatalogSources): CatalogFiles {
  return {
    stars: jsonLines(buildStarRows(parseBsc(sources.bscText))),
    constellations: jsonLines(buildConstellationRecords(sources.constellationLines, sources.constellationNames)),
  };
}
