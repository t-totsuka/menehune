// 描くものの組み立て（design.md「Scene」）の単体テスト (5.3, 6.3, 6.4, 6.5, 6.7, 7.1, 8.1, 8.2, 9.3, 11.4, 13.1)
import type { SkySnapshot } from '@menehune/astro-core/contract';
import { loadStarCatalog, type StarCatalog } from '@menehune/star-catalog';
import { describe, expect, it } from 'vitest';
import { buildScene, type SceneInput } from './scene';

const R = 190;
const t = (key: string) => key;
const measure = (text: string) => text.length * 6;

/** 単位行列：地平座標 = 赤道座標（x が北、y が西、z が天頂） */
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1] as const;

const norm = (x: number, y: number, z: number): [number, number, number] => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};

const CATALOG: StarCatalog = {
  stars: [
    { hr: 1, vector: [0, 0, 1], vmag: -1, named: true }, // 天頂
    { hr: 2, vector: [0, 0, -1], vmag: 0, named: true }, // 地平線の下
    { hr: 4, vector: norm(0.6, 0, 0.8), vmag: 1, named: true }, // 北の空
    { hr: 5, vector: norm(0, -0.8, 0.6), vmag: 3.9, named: false }, // 東の空
    { hr: 3, vector: norm(-1, 0, 0.1), vmag: 4.5, named: false }, // 南の低い空
  ],
  constellations: [
    { id: 'aaa', segments: [[[0, 0, 1], norm(0.6, 0, 0.8)]], labelAnchors: [norm(0.3, 0.3, 0.9)] },
    {
      id: 'bbb',
      segments: [[[0, 0, 1], [0, 0, -1]]],
      labelAnchors: [
        [0, 0, -1],
        norm(0, 0.6, 0.8),
      ],
    },
    { id: 'ccc', segments: [[norm(1, 0, -0.1), [0, 0, -1]]], labelAnchors: [[0, 0, -1]] },
  ],
};

const SKY: SkySnapshot = {
  at: '2026-11-16T11:00:00Z',
  bodies: [
    { id: 'sun', altitudeDeg: -10, azimuthDeg: 270 },
    { id: 'moon', altitudeDeg: 30, azimuthDeg: 90 },
    { id: 'mercury', altitudeDeg: -5, azimuthDeg: 250 },
    { id: 'venus', altitudeDeg: 0, azimuthDeg: 240 },
    { id: 'mars', altitudeDeg: 50, azimuthDeg: 180 },
    { id: 'jupiter', altitudeDeg: -1, azimuthDeg: 30 },
    { id: 'saturn', altitudeDeg: -20, azimuthDeg: 40 },
    { id: 'uranus', altitudeDeg: -30, azimuthDeg: 50 },
    { id: 'neptune', altitudeDeg: -40, azimuthDeg: 60 },
  ],
  eqjToHor: IDENTITY,
  daytime: false,
};

const input = (overrides: Partial<SceneInput> = {}): SceneInput => ({ catalog: CATALOG, sky: SKY, limit: 5, radius: R, t, measure, ...overrides });

/** 東京都庁の 2026-11-16 20:00（日本時間、夜）と 12:00（昼）の computeSky の値 */
const TOKYO_NIGHT: SkySnapshot = {
  at: '2026-11-16T11:00:00Z',
  bodies: [
    { id: 'sun', altitudeDeg: -41.8081758901487, azimuthDeg: 276.3256763806876 },
    { id: 'moon', altitudeDeg: 20.71378292959608, azimuthDeg: 226.04947992844527 },
    { id: 'mercury', altitudeDeg: -50.74236197621539, azimuthDeg: 299.9865963781595 },
    { id: 'venus', altitudeDeg: -58.17902087877843, azimuthDeg: 318.8849511913051 },
    { id: 'mars', altitudeDeg: -31.54842932133667, azimuthDeg: 36.16443474303814 },
    { id: 'jupiter', altitudeDeg: -32.26576028766415, azimuthDeg: 37.29868553613316 },
    { id: 'saturn', altitudeDeg: 54.33517537481521, azimuthDeg: 165.16871051856356 },
    { id: 'uranus', altitudeDeg: 34.4095593404616, azimuthDeg: 87.80467772949078 },
    { id: 'neptune', altitudeDeg: 53.69471325124962, azimuthDeg: 176.63266782726822 },
  ],
  eqjToHor: [
    -0.5812548837195883, 0.0012292472827084091, 0.8137206210384776, -0.002068566764975065, -0.9999978599678702, 0.00003303359524493855, 0.8137189202566611,
    -0.0016640344940920507, 0.5812561825955367,
  ],
  daytime: false,
};

// 性能の検査（13.1）の切り替え。カバレッジを測る実行（PERF_SKIP=1）では計測が遅くなるので飛ばす
const PERF_SKIP = process.env['PERF_SKIP'] === '1';
/** 組み立ての予算（design.md「Performance & Scalability」。要件 13.1 の 1 秒の内訳なので、共通の PERF_BUDGET_MS を使わない） */
const BUILD_BUDGET_MS = 300;

describe('buildScene', () => {
  it('draws only the stars above the horizon and as bright as the limit (5.3, 6.3)', () => {
    expect(buildScene(input({ limit: 4 })).stars).toHaveLength(3);
    expect(buildScene(input({ limit: 5 })).stars).toHaveLength(4);
    expect(buildScene(input({ limit: 6.5 })).stars).toHaveLength(4);
    // 天頂の恒星は中心、明るいほど大きい
    const [zenith, north] = buildScene(input()).stars;
    expect(zenith).toMatchObject({ x: expect.closeTo(0, 10), y: expect.closeTo(0, 10) });
    expect(zenith!.r).toBeGreaterThan(north!.r);
    expect(north!.y).toBeLessThan(0);
  });

  it('draws only the lines with both ends above the horizon, at every limit (6.5, 6.7)', () => {
    for (const limit of [4, 5, 6.5] as const) {
      const { segments } = buildScene(input({ limit }));
      expect(segments).toHaveLength(1);
      expect(segments[0]).toMatchObject({ x1: expect.closeTo(0, 10), y1: expect.closeTo(0, 10) });
    }
  });

  it('draws the sun, the moon and the planets above the horizon, with their azimuth (7.1)', () => {
    const { bodies } = buildScene(input());
    expect(bodies.map((b) => b.id)).toEqual(['moon', 'venus', 'mars']);
    const moon = bodies[0]!;
    // 東は左
    expect(moon.x).toBeLessThan(0);
    expect(moon.azimuthDeg).toBe(90);
  });

  it('keeps the daytime flag of the sky (8.1, 8.2)', () => {
    expect(buildScene(input()).daytime).toBe(false);
    expect(buildScene(input({ sky: { ...SKY, daytime: true } })).daytime).toBe(true);
    // 昼間も恒星と線を隠さない
    expect(buildScene(input({ sky: { ...SKY, daytime: true } })).stars).toHaveLength(4);
  });

  it('places the names in order: bodies, named stars by brightness, constellations (6.4, 9.3)', () => {
    const { labels } = buildScene(input());
    expect(labels.map((l) => l.id)).toEqual(['body:moon', 'body:venus', 'body:mars', 'star:1', 'star:4', 'constellation:aaa', 'constellation:bbb']);
    expect(labels.map((l) => l.text)).toEqual([
      'astro.body.moon',
      'astro.body.venus',
      'astro.body.mars',
      'star.hr1',
      'star.hr4',
      'constellation.aaa',
      'constellation.bbb',
    ]);
  });

  it('lists what is above the horizon for the alt text, including names that could not be placed (9.2)', () => {
    const crowded = buildScene(input({ measure: () => 10_000 }));
    expect(crowded.labels).toEqual([]);
    expect(crowded.visible).toEqual({
      bodies: [SKY.bodies[1], SKY.bodies[3], SKY.bodies[4]],
      namedStars: [
        { hr: 1, azimuthDeg: expect.any(Number) },
        { hr: 4, azimuthDeg: expect.closeTo(0, 6) },
      ],
      constellations: ['aaa', 'bbb'],
    });
  });

  it('puts the four cardinal letters just outside the horizon (5.2)', () => {
    const { cardinals } = buildScene(input());
    expect(cardinals.map((c) => [c.direction, c.text])).toEqual([
      ['n', 'sky.direction.n'],
      ['e', 'sky.direction.e'],
      ['s', 'sky.direction.s'],
      ['w', 'sky.direction.w'],
    ]);
    const north = cardinals[0]!;
    expect(north.x).toBeCloseTo(0, 10);
    expect(north.y).toBeLessThan(-R);
    expect(cardinals[1]!.x).toBeLessThan(-R);
  });

  it('returns the same scene for the same input (11.4)', async () => {
    const catalog = await loadStarCatalog();
    const real = { catalog, sky: TOKYO_NIGHT, limit: 6.5 as const };
    expect(buildScene(input(real))).toEqual(buildScene(input(real)));
  });

  it('draws the real sky of Tokyo: fewer stars at a brighter limit, the same lines, the moon, Saturn, Uranus and Neptune above the horizon', async () => {
    const catalog = await loadStarCatalog();
    const at = (limit: 4 | 5 | 6.5) => buildScene(input({ catalog, sky: TOKYO_NIGHT, limit }));
    const [four, five, all] = [at(4), at(5), at(6.5)];
    expect(four.stars.length).toBeLessThan(five.stars.length);
    expect(five.stars.length).toBeLessThan(all.stars.length);
    // 地平線の上は星表のおよそ半分
    expect(all.stars.length).toBeGreaterThan(catalog.stars.length * 0.3);
    expect(all.stars.length).toBeLessThan(catalog.stars.length * 0.7);
    expect(four.segments).toEqual(all.segments);
    expect(all.bodies.map((b) => b.id)).toEqual(['moon', 'saturn', 'uranus', 'neptune']);
    expect(all.visible.constellations.length).toBeGreaterThan(20);
  });

  it.skipIf(PERF_SKIP)('builds the scene of every star of the catalog within the budget (perf 13.1)', async () => {
    const catalog = await loadStarCatalog();
    const real = input({ catalog, sky: TOKYO_NIGHT, limit: 6.5 });
    buildScene(real);
    let elapsed = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 3; run += 1) {
      const started = performance.now();
      buildScene(real);
      elapsed = Math.min(elapsed, performance.now() - started);
    }
    expect(elapsed).toBeLessThan(BUILD_BUDGET_MS);
  });
});
