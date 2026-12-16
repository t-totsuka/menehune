// 座標の変換と射影（design.md「SkyMath」）の単体テスト (5.1, 5.4, 6.1)
import type { EqjToHorMatrix } from '@menehune/astro-core/contract';
import { describe, expect, it } from 'vitest';
import { compass8, project, starRadius, toHorizontal } from './sky-math';

const IDENTITY: EqjToHorMatrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const R = 190;

describe('toHorizontal', () => {
  it('reads the altitude from z and the azimuth clockwise from north (x north, y west, z zenith)', () => {
    expect(toHorizontal(IDENTITY, [0, 0, 1]).altitudeDeg).toBeCloseTo(90, 10);
    const north = toHorizontal(IDENTITY, [1, 0, 0]);
    expect(north.altitudeDeg).toBeCloseTo(0, 10);
    expect(north.azimuthDeg).toBeCloseTo(0, 10);
    // 西は y が正。東は y が負で、方位は 90
    expect(toHorizontal(IDENTITY, [0, -1, 0]).azimuthDeg).toBeCloseTo(90, 10);
    expect(toHorizontal(IDENTITY, [0, 1, 0]).azimuthDeg).toBeCloseTo(270, 10);
    expect(toHorizontal(IDENTITY, [-1, 0, 0]).azimuthDeg).toBeCloseTo(180, 10);
    const below = toHorizontal(IDENTITY, [Math.SQRT1_2, 0, -Math.SQRT1_2]);
    expect(below.altitudeDeg).toBeCloseTo(-45, 10);
  });

  it('applies the row-major matrix: hor[i] = Σ m[i*3+j]·eqj[j]', () => {
    // 赤道座標の z（天の北極）を地平座標の x（北の地平線）に回す行列
    const m: EqjToHorMatrix = [0, 0, 1, 0, 1, 0, -1, 0, 0];
    const h = toHorizontal(m, [0, 0, 1]);
    expect(h.altitudeDeg).toBeCloseTo(0, 10);
    expect(h.azimuthDeg).toBeCloseTo(0, 10);
  });

  it('keeps the azimuth in [0, 360) and tolerates a rounded vector slightly longer than 1', () => {
    const h = toHorizontal(IDENTITY, [0.0000001, 0, 1.000001]);
    expect(h.altitudeDeg).toBe(90);
    for (const v of [
      [1, -1e-12, 0],
      [1, 1e-12, 0],
    ] as const) {
      const az = toHorizontal(IDENTITY, v).azimuthDeg;
      expect(az).toBeGreaterThanOrEqual(0);
      expect(az).toBeLessThan(360);
    }
  });
});

describe('project', () => {
  it('puts the zenith at the centre and the horizon on the circle of the radius (5.1)', () => {
    const zenith = project({ altitudeDeg: 90, azimuthDeg: 123 }, R);
    expect(zenith.x).toBeCloseTo(0, 10);
    expect(zenith.y).toBeCloseTo(0, 10);
    for (const azimuthDeg of [0, 45, 200, 359]) {
      const p = project({ altitudeDeg: 0, azimuthDeg }, R);
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(R, 10);
    }
  });

  it('puts north at the top, east on the left, south at the bottom and west on the right (5.1)', () => {
    const at = (azimuthDeg: number) => project({ altitudeDeg: 0, azimuthDeg }, R);
    expect(at(0).x).toBeCloseTo(0, 10);
    expect(at(0).y).toBeCloseTo(-R, 10);
    expect(at(90).x).toBeCloseTo(-R, 10);
    expect(at(90).y).toBeCloseTo(0, 10);
    expect(at(180).y).toBeCloseTo(R, 10);
    expect(at(270).x).toBeCloseTo(R, 10);
  });

  it('uses the stereographic radius R·tan((90° − alt)/2): equal zenith angles at equal distances (5.4)', () => {
    const p = project({ altitudeDeg: 45, azimuthDeg: 0 }, R);
    expect(-p.y).toBeCloseTo(R * Math.tan((22.5 * Math.PI) / 180), 10);
    const q = project({ altitudeDeg: 45, azimuthDeg: 137 }, R);
    expect(Math.hypot(q.x, q.y)).toBeCloseTo(-p.y, 10);
  });
});

describe('starRadius', () => {
  it('draws brighter stars larger, within the mockup bounds 1.2 to 4.6 (6.1)', () => {
    expect(starRadius(-1.46)).toBe(4.6);
    expect(starRadius(0)).toBeCloseTo(4.2, 10);
    expect(starRadius(2)).toBeCloseTo(2.9, 10);
    expect(starRadius(6.5)).toBe(1.2);
    for (let vmag = -1; vmag < 6.5; vmag += 0.5) expect(starRadius(vmag)).toBeGreaterThanOrEqual(starRadius(vmag + 0.5));
  });
});

describe('compass8', () => {
  it.each([
    [0, 'n'],
    [22.49, 'n'],
    [22.5, 'ne'],
    [67.49, 'ne'],
    [67.5, 'e'],
    [135, 'se'],
    [180, 's'],
    [225, 'sw'],
    [270, 'w'],
    [315, 'nw'],
    [337.49, 'nw'],
    [337.5, 'n'],
    [359.99, 'n'],
    [-10, 'n'],
    [370, 'n'],
  ] as const)('maps %s° to %s', (azimuth, expected) => {
    expect(compass8(azimuth)).toBe(expected);
  });
});
