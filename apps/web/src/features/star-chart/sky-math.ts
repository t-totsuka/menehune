// 座標の変換と射影（design.md「SkyMath」）(5.1, 5.4, 6.1)。純粋な関数。
// - 地平座標は astro-core と同じ向き（x が北、y が西、z が天頂）。方位は北が 0、東が 90（時計回り）
// - 射影はモック集の sky.js と同じ、天頂を中心にした立体射影 r = R·tan((90° − alt)/2)。
//   空を見上げた向きで、北が上（−y）、東が左（−x）、南が下、西が右。中心は (0, 0)
// - 点の大きさの式もモック集と同じ（半径 190 の図での大きさ）
import type { EqjToHorMatrix } from '@menehune/astro-core/contract';
import type { UnitVector } from '@menehune/star-catalog';

export interface Horizontal {
  readonly altitudeDeg: number;
  readonly azimuthDeg: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export type Compass8 = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

const DEG = Math.PI / 180;
const COMPASS: readonly Compass8[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];

/** 方位を [0, 360) にそろえる */
function normalizeAzimuth(azimuthDeg: number): number {
  const az = azimuthDeg % 360;
  const normalized = az < 0 ? az + 360 : az;
  return normalized >= 360 ? 0 : normalized + 0;
}

/** J2000 の単位ベクトルを行列で地平座標にし、高度と方位（度）にする。alt = asin(z)、az = atan2(−y, x) */
export function toHorizontal(m: EqjToHorMatrix, [x, y, z]: UnitVector): Horizontal {
  const hx = m[0] * x + m[1] * y + m[2] * z;
  const hy = m[3] * x + m[4] * y + m[5] * z;
  const hz = m[6] * x + m[7] * y + m[8] * z;
  // 丸めたベクトルは長さが 1 をわずかに超えることがあるので、asin の前に [−1, 1] に収める
  const altitudeDeg = Math.asin(Math.max(-1, Math.min(1, hz))) / DEG;
  return { altitudeDeg, azimuthDeg: normalizeAzimuth(Math.atan2(-hy, hx) / DEG) };
}

/** 天頂を中心にした立体射影。r = R·tan((90° − alt)/2)。北が上、東が左 (5.1, 5.4) */
export function project({ altitudeDeg, azimuthDeg }: Horizontal, radius: number): Point {
  const r = radius * Math.tan(((90 - altitudeDeg) / 2) * DEG);
  return { x: -r * Math.sin(azimuthDeg * DEG), y: -r * Math.cos(azimuthDeg * DEG) };
}

/** 恒星の点の半径（半径 190 の図での大きさ）。明るい（等級の小さい）ほど大きい (6.1) */
export function starRadius(vmag: number): number {
  return Math.min(4.6, Math.max(1.2, 4.2 - 0.65 * vmag));
}

/** 8 方位。各方位の中心から ±22.5° を受け持つ（境界はその次の方位） */
export function compass8(azimuthDeg: number): Compass8 {
  return COMPASS[Math.round(normalizeAzimuth(azimuthDeg) / 45) % 8] ?? 'n';
}
