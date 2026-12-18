// 星表を組み立てる前処理（design.md「StarCatalogPackage」の Batch）の単体テスト (6.1, 6.4, 6.5, 12.1–12.4)。
// sources/ と data/ を読むだけで、ネットワークに出ない (12.4)
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAGNITUDE_LIMITS, NAMED_STAR_HRS, NAMED_STAR_VMAG_BELOW, POLARIS_HR } from '../src/contract';
import { readCatalogSources } from './build-catalog';
import {
  buildCatalogFiles,
  buildConstellationRecords,
  buildStarRows,
  raDecToVector,
  type ConstellationRecord,
  type StarRow,
} from './catalog-builder';
import type { BscRecord } from './parse-bsc';

const DATA_DIR = new URL('../data/', import.meta.url);
const sources = readCatalogSources();
const built = buildCatalogFiles(sources);
const stars = JSON.parse(built.stars) as StarRow[];
const constellations = JSON.parse(built.constellations) as ConstellationRecord[];

function length([x, y, z]: readonly number[]): number {
  return Math.hypot(x ?? NaN, y ?? NaN, z ?? NaN);
}

function record(hr: number, vmag: number, raHours = 0, decDegrees = 0): BscRecord {
  return { hr, ra: { hours: raHours, minutes: 0, seconds: 0 }, dec: { sign: 1, degrees: decDegrees, minutes: 0, seconds: 0 }, vmag };
}

function feature(id: string, type: string, coordinates: unknown): unknown {
  return { type: 'Feature', id, properties: {}, geometry: { type, coordinates } };
}

function collection(...features: unknown[]): unknown {
  return { type: 'FeatureCollection', features };
}

describe('raDecToVector', () => {
  it('points x to the vernal equinox, y to RA 90° and z to the north celestial pole (6.1)', () => {
    expect(raDecToVector(0, 0)).toEqual([1, 0, 0]);
    expect(raDecToVector(90, 0)).toEqual([0, 1, 0]);
    expect(raDecToVector(-90, 0)).toEqual([0, -1, 0]);
    expect(raDecToVector(123, 90)).toEqual([0, 0, 1]);
    expect(raDecToVector(0, -90)).toEqual([0, 0, -1]);
  });

  it('rounds each component to 6 decimal places and never writes -0', () => {
    const [x, y, z] = raDecToVector(45, 30);
    expect(x).toBe(0.612372);
    expect(y).toBe(0.612372);
    expect(z).toBe(0.5);
    expect(Object.is(raDecToVector(180, 0)[1], -0)).toBe(false);
  });
});

describe('buildStarRows', () => {
  it('sorts by V magnitude, then by HR, and marks stars brighter than V 1.5 and Polaris (6.4, 6.5)', () => {
    const rows = buildStarRows([record(30, 2), record(10, 1.5), record(424, 1.97), record(20, 1.49), record(5, 2)]);
    expect(rows.map(([hr]) => hr)).toEqual([20, 10, 424, 5, 30]);
    expect(rows.map((row) => row[5])).toEqual([1, 0, 1, 0, 0]);
  });

  it('drops stars fainter than the faintest magnitude limit 6.5, so 6.5 is the whole catalog (6.2)', () => {
    const rows = buildStarRows([record(1, 6.5), record(2, 6.51), record(3, 7.96), record(4, 6.49)]);
    expect(rows.map(([hr]) => hr)).toEqual([4, 1]);
  });

  it('writes [hr, x, y, z, vmag, named] with the J2000 unit vector', () => {
    expect(buildStarRows([record(7, 3.25, 6, 0)])).toEqual([[7, 0, 1, 0, 3.25, 0]]);
  });
});

describe('buildConstellationRecords', () => {
  const lines = collection(
    feature('Ori', 'MultiLineString', [
      [
        [0, 0],
        [90, 0],
        [90, 90],
      ],
      [
        [-90, 0],
        [0, 0],
      ],
    ]),
    feature('Ser', 'MultiLineString', [
      [
        [0, 0],
        [90, 0],
      ],
    ]),
    feature('Ser', 'MultiLineString', [
      [
        [180, 0],
        [0, -90],
      ],
    ]),
    feature('And', 'MultiLineString', [
      [
        [0, 0],
        [0, 90],
      ],
    ]),
  );
  const names = collection(feature('Ori', 'Point', [90, 0]), feature('Ser', 'Point', [0, 0]), feature('Ser', 'Point', [-90, 0]), feature('And', 'Point', [0, 90]));

  it('turns each line into 2-point segments, merges the two parts of Serpens, and sorts by the lowercase IAU id (6.5, 12.2)', () => {
    expect(buildConstellationRecords(lines, names)).toEqual([
      { id: 'and', segments: [[[1, 0, 0], [0, 0, 1]]], labelAnchors: [[0, 0, 1]] },
      {
        id: 'ori',
        segments: [
          [[1, 0, 0], [0, 1, 0]],
          [[0, 1, 0], [0, 0, 1]],
          [[0, -1, 0], [1, 0, 0]],
        ],
        labelAnchors: [[0, 1, 0]],
      },
      {
        id: 'ser',
        segments: [
          [[1, 0, 0], [0, 1, 0]],
          [[-1, 0, 0], [0, 0, -1]],
        ],
        labelAnchors: [
          [1, 0, 0],
          [0, -1, 0],
        ],
      },
    ]);
  });

  it('stops with the reason when the sources have an unexpected shape', () => {
    expect(() => buildConstellationRecords({ type: 'Feature' }, names)).toThrow(/constellations\.lines\.json: .*FeatureCollection/);
    expect(() => buildConstellationRecords(collection(feature('Ori', 'Point', [0, 0])), names)).toThrow(/constellations\.lines\.json: feature 0 \(Ori\).*MultiLineString/);
    expect(() => buildConstellationRecords(collection(feature('Ori', 'MultiLineString', [[[0, 0], [0, 'x']]])), names)).toThrow(/feature 0 \(Ori\).*coordinates/);
    expect(() => buildConstellationRecords(lines, collection(feature('Ori', 'Point', [0, 0])))).toThrow(/and.*label/);
    expect(() => buildConstellationRecords(collection(feature('Ori', 'MultiLineString', [[[0, 0]]])), collection(feature('Ori', 'Point', [0, 0])))).toThrow(
      /feature 0 \(Ori\).*2 points/,
    );
  });
});

describe('star catalog built from sources/', () => {
  it('has the 8,404 stars of BSC5 with a position and V 6.5 or brighter, in ascending V magnitude (6.1, 6.2, 6.5, 12.1)', () => {
    // BSC5 の位置のある 9,096 個のうち、V 6.5 より暗い 692 個（最も暗いもので 7.96）を除く
    expect(stars).toHaveLength(8404);
    expect(Math.max(...stars.map((row) => row[4]))).toBeLessThanOrEqual(Math.max(...MAGNITUDE_LIMITS));
    for (let i = 1; i < stars.length; i += 1) {
      const [hrA, , , , vA] = stars[i - 1] as StarRow;
      const [hrB, , , , vB] = stars[i] as StarRow;
      expect(vA < vB || (vA === vB && hrA < hrB), `row ${i}`).toBe(true);
    }
  });

  it('puts Sirius first with its J2000 position and V −1.46 (12.1)', () => {
    const sirius = stars[0] as StarRow;
    const ra = (6 + 45 / 60 + 8.9 / 3600) * 15;
    const dec = -(16 + 42 / 60 + 58 / 3600);
    expect(sirius[0]).toBe(2491);
    expect(sirius.slice(1, 4)).toEqual(raDecToVector(ra, dec));
    expect(sirius[4]).toBe(-1.46);
  });

  it('names exactly the 23 stars of the contract: V brighter than 1.5 and Polaris (6.4)', () => {
    const named = stars.filter((row) => row[5] === 1).map(([hr]) => hr);
    expect(new Set(named)).toEqual(new Set(NAMED_STAR_HRS));
    expect(named).toContain(POLARIS_HR);
    for (const [hr, , , , vmag, flag] of stars) {
      expect(flag, `HR ${hr}`).toBe(vmag < NAMED_STAR_VMAG_BELOW || hr === POLARIS_HR ? 1 : 0);
    }
  });

  it('has the 88 constellations with unique lowercase IAU ids and two label anchors for Serpens only (6.5, 12.2)', () => {
    expect(constellations).toHaveLength(88);
    const ids = constellations.map((c) => c.id);
    expect(new Set(ids).size).toBe(88);
    expect(ids.every((id) => /^[a-z]{3}$/.test(id))).toBe(true);
    expect(ids).toEqual([...ids].sort());
    for (const c of constellations) {
      expect(c.segments.length, c.id).toBeGreaterThan(0);
      expect(c.labelAnchors, c.id).toHaveLength(c.id === 'ser' ? 2 : 1);
    }
  });

  it('writes every vector with length 1 (6.1)', () => {
    for (const [hr, x, y, z] of stars) expect(Math.abs(length([x, y, z]) - 1), `HR ${hr}`).toBeLessThan(1e-5);
    for (const c of constellations) {
      for (const v of [...c.segments.flat(), ...c.labelAnchors]) expect(Math.abs(length(v) - 1), c.id).toBeLessThan(1e-5);
    }
  });

  it('matches the committed data/ byte for byte, so the data is never edited by hand (12.3)', () => {
    expect(readFileSync(new URL('stars.json', DATA_DIR), 'utf8')).toBe(built.stars);
    expect(readFileSync(new URL('constellations.json', DATA_DIR), 'utf8')).toBe(built.constellations);
  });
});
