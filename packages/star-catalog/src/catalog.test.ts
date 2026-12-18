// 星表のデータを型に組み立てる関数（design.md「StarCatalogPackage」の Service Interface）の単体テスト (6.2, 6.3)。
// 形の違うデータを例外にすることを確かめる（呼び出し側が 14.1 の警告にする）
import { describe, expect, it } from 'vitest';
import { assembleStarCatalog } from './catalog';

const STARS = [
  [2491, -0.187454, 0.939218, -0.28763, -1.46, 1],
  [7, 1, 0, 0, 3.25, 0],
];
const CONSTELLATIONS = [
  {
    id: 'ser',
    segments: [
      [
        [1, 0, 0],
        [0, 1, 0],
      ],
    ],
    labelAnchors: [
      [1, 0, 0],
      [0, 0, 1],
    ],
  },
];

describe('assembleStarCatalog', () => {
  it('turns the data rows into catalog stars and constellations', () => {
    expect(assembleStarCatalog(STARS, CONSTELLATIONS)).toEqual({
      stars: [
        { hr: 2491, vector: [-0.187454, 0.939218, -0.28763], vmag: -1.46, named: true },
        { hr: 7, vector: [1, 0, 0], vmag: 3.25, named: false },
      ],
      constellations: [
        {
          id: 'ser',
          segments: [
            [
              [1, 0, 0],
              [0, 1, 0],
            ],
          ],
          labelAnchors: [
            [1, 0, 0],
            [0, 0, 1],
          ],
        },
      ],
    });
  });

  it.each([
    ['stars is not an array', { stars: {}, constellations: CONSTELLATIONS }, /stars\.json/],
    ['a star row is short', { stars: [[1, 1, 0, 0, 3]], constellations: CONSTELLATIONS }, /stars\.json: row 0/],
    ['a star value is not a number', { stars: [[1, 1, 0, 'z', 3, 0]], constellations: CONSTELLATIONS }, /stars\.json: row 0/],
    ['named is not 0 or 1', { stars: [[1, 1, 0, 0, 3, 2]], constellations: CONSTELLATIONS }, /stars\.json: row 0/],
    ['stars are not in ascending magnitude', { stars: [STARS[1], STARS[0]], constellations: CONSTELLATIONS }, /stars\.json: row 1.*magnitude/],
    ['constellations is not an array', { stars: STARS, constellations: null }, /constellations\.json/],
    ['a constellation has no id', { stars: STARS, constellations: [{ ...CONSTELLATIONS[0], id: 1 }] }, /constellations\.json: item 0/],
    ['a segment has 3 points', { stars: STARS, constellations: [{ ...CONSTELLATIONS[0], segments: [[[1, 0, 0], [0, 1, 0], [0, 0, 1]]] }] }, /constellations\.json: item 0/],
    ['a vector has 2 components', { stars: STARS, constellations: [{ ...CONSTELLATIONS[0], labelAnchors: [[1, 0]] }] }, /constellations\.json: item 0/],
    ['an id is repeated', { stars: STARS, constellations: [CONSTELLATIONS[0], CONSTELLATIONS[0]] }, /constellations\.json: item 1.*ser/],
  ])('throws when %s', (_, { stars, constellations }, message) => {
    expect(() => assembleStarCatalog(stars, constellations)).toThrow(message);
  });
});
