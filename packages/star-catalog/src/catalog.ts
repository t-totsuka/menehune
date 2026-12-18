// 星表のデータ（data/*.json）を契約の型（StarCatalog）に組み立てる（design.md「StarCatalogPackage」、要件 6.2、6.3）。
// データは前処理（scripts/build-catalog.ts）が書くが、Web の束に入って読まれるので、形を確かめてから使う。
// 形が違うときは例外にする（呼び出し側が 14.1 の警告にする）
import type { CatalogConstellation, CatalogStar, StarCatalog, UnitVector } from './contract';

const STARS = 'stars.json';
const CONSTELLATIONS = 'constellations.json';

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toVector(value: unknown): UnitVector | null {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(isFiniteNumber)) return null;
  const [x, y, z] = value as [number, number, number];
  return [x, y, z];
}

function toStar(row: unknown, index: number): CatalogStar {
  if (!Array.isArray(row) || row.length !== 6 || !row.every(isFiniteNumber) || (row[5] !== 0 && row[5] !== 1)) {
    throw new Error(`${STARS}: row ${index} must be [hr, x, y, z, vmag, named (0 or 1)]`);
  }
  const [hr, x, y, z, vmag, named] = row as [number, number, number, number, number, 0 | 1];
  return { hr, vector: [x, y, z], vmag, named: named === 1 };
}

function toSegment(value: unknown): readonly [UnitVector, UnitVector] | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const from = toVector(value[0]);
  const to = toVector(value[1]);
  return from === null || to === null ? null : [from, to];
}

function toConstellation(item: unknown, index: number): CatalogConstellation {
  const fail = (reason: string): never => {
    throw new Error(`${CONSTELLATIONS}: item ${index} ${reason}`);
  };
  if (!isRecord(item) || typeof item.id !== 'string' || item.id === '') return fail('must have a string id');
  const { id } = item;
  if (!Array.isArray(item.segments) || !Array.isArray(item.labelAnchors) || item.labelAnchors.length === 0) {
    return fail(`(${id}) must have segments and labelAnchors arrays`);
  }
  const segments = item.segments.map((value: unknown) => toSegment(value) ?? fail(`(${id}) has a segment that is not 2 vectors [x, y, z]`));
  const labelAnchors = item.labelAnchors.map((value: unknown) => toVector(value) ?? fail(`(${id}) has a label anchor that is not a vector [x, y, z]`));
  return { id, segments, labelAnchors };
}

/**
 * data/stars.json と data/constellations.json の値を星表にする。恒星が等級の昇順でない、星座の ID が重なる、
 * 値の形が違うときは、ファイルの名前と位置を付けて例外にする
 */
export function assembleStarCatalog(starsJson: unknown, constellationsJson: unknown): StarCatalog {
  if (!Array.isArray(starsJson)) throw new Error(`${STARS}: must be an array of rows`);
  const stars = starsJson.map(toStar);
  stars.forEach((star, index) => {
    const previous = stars[index - 1];
    if (previous !== undefined && previous.vmag > star.vmag) {
      throw new Error(`${STARS}: row ${index} is brighter than the row before; stars must be in ascending magnitude`);
    }
  });
  if (!Array.isArray(constellationsJson)) throw new Error(`${CONSTELLATIONS}: must be an array of constellations`);
  const constellations = constellationsJson.map(toConstellation);
  const seen = new Set<string>();
  constellations.forEach(({ id }, index) => {
    if (seen.has(id)) throw new Error(`${CONSTELLATIONS}: item ${index} repeats the id ${id}`);
    seen.add(id);
  });
  return { stars, constellations };
}
