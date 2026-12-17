// 描くものの組み立て（design.md「Scene」）(5.2, 5.3, 6.3–6.7, 7.1, 8.1, 8.2, 9.3, 11.4, 13.1)。純粋で決定的。
// 星表（J2000 の単位ベクトル）に空の様子の行列を掛けて地平座標にし、立体射影で図の座標（中心 (0, 0)、半径 radius）
// にする。地平線の上（高度 0 以上）のものだけを残し、名前を置く。
// - 恒星：限界等級以下（星表は等級の昇順なので先頭から切り出す）で地平線の上のもの
// - 星座線：両端が地平線の上の線分。限界等級によらない（6.7）
// - 天体：地平線の上のもの（空の様子の順）
// - 名前：天体、名前のある恒星（明るい順）、星座（星表の順）の順に置く（9.3）。障害物は方位の文字、天体の印、
//   明るい恒星（モック集と同じ 3.2 等以下）の点。置けなかった名前も visible には残す（9.2、代替テキスト用）
// - 大きさ：点と印はモック集の半径 190 の図の大きさを radius に比例させる。名前の文字の大きさは LABEL_FONT_SIZE の
//   まま（measure も同じ単位で測る）なので、SkyView は radius 190 の座標で描き、図全体を拡大・縮小する
import type { BodyId, EqjToHorMatrix, SkyBody, SkySnapshot } from '@menehune/astro-core/contract';
import type { ConstellationId, MagnitudeLimit, StarCatalog, UnitVector } from '@menehune/star-catalog';
import type { MessageKey } from '@menehune/i18n';
import { placeLabels, type Box, type LabelRequest, type MeasureText, type PlacedLabel } from './label-layout';
import { project, starRadius, toHorizontal, type Point } from './sky-math';

/** モック集の図の半径。点と印の大きさはこの半径での大きさ */
export const REFERENCE_RADIUS = 190;
/** 図の正方形の半分の幅の、半径に対する比（モック集の 440 / 2 / 190） */
export const VIEW_HALF_RATIO = 220 / 190;
/** 方位の文字の、地平線から外への距離（半径 190 の図で） */
const CARDINAL_OFFSET = 16;
/** 方位の文字の大きさ（半径 190 の図で。太字） */
export const CARDINAL_FONT_SIZE = 16;
/** 月と惑星の印の半分の大きさ、太陽の光線の外側の半径（半径 190 の図で） */
export const BODY_MARK = 7;
export const SUN_RAY_OUTER = 12;
/** この等級以下の恒星の点は、名前の障害物にする（モック集の OBSTACLE_MAG） */
const OBSTACLE_MAG = 3.2;

export type Cardinal = 'n' | 'e' | 's' | 'w';

export interface SceneInput {
  readonly catalog: StarCatalog;
  readonly sky: SkySnapshot;
  readonly limit: MagnitudeLimit;
  /** 地平線の円の半径（図の座標） */
  readonly radius: number;
  readonly t: (key: MessageKey) => string;
  readonly measure: MeasureText;
}

export interface SkyScene {
  readonly daytime: boolean;
  /** 地平線の上の、limit 以下の恒星（明るい順）(5.3, 6.3) */
  readonly stars: readonly { readonly x: number; readonly y: number; readonly r: number }[];
  /** 両端が地平線の上の線分 (6.5, 6.7) */
  readonly segments: readonly { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number }[];
  /** 地平線の上の天体 (7.1) */
  readonly bodies: readonly { readonly id: BodyId; readonly x: number; readonly y: number; readonly azimuthDeg: number }[];
  /** 方位の文字（北、東、南、西の順。地平線のすぐ外）(5.2) */
  readonly cardinals: readonly { readonly direction: Cardinal; readonly text: string; readonly x: number; readonly y: number }[];
  /** 天体、恒星（明るい順）、星座の順で配置した名前 (9.3)。id は `body:{id}`、`star:{hr}`、`constellation:{id}` */
  readonly labels: readonly PlacedLabel[];
  /** 代替テキストに使う、地平線の上の全員（置けなかった名前も含む、9.2） */
  readonly visible: {
    readonly bodies: readonly SkyBody[];
    /** 名前のある恒星（明るい順） */
    readonly namedStars: readonly { readonly hr: number; readonly azimuthDeg: number }[];
    readonly constellations: readonly ConstellationId[];
  };
}

const CARDINALS: readonly { readonly direction: Cardinal; readonly azimuthDeg: number }[] = [
  { direction: 'n', azimuthDeg: 0 },
  { direction: 'e', azimuthDeg: 90 },
  { direction: 's', azimuthDeg: 180 },
  { direction: 'w', azimuthDeg: 270 },
];

const pointBox = ({ x, y }: Point, r: number): Box => ({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });

/** 地平線の上なら図の座標と方位、下なら null */
function place(m: EqjToHorMatrix, v: UnitVector, radius: number): (Point & { readonly azimuthDeg: number }) | null {
  const h = toHorizontal(m, v);
  if (h.altitudeDeg < 0) return null;
  return { ...project(h, radius), azimuthDeg: h.azimuthDeg };
}

/** 星表と空の様子から、描くものを組み立てる */
export function buildScene({ catalog, sky, limit, radius, t, measure }: SceneInput): SkyScene {
  const m = sky.eqjToHor;
  const scale = radius / REFERENCE_RADIUS;
  const obstacles: Box[] = [];

  // 恒星：等級の昇順なので、限界等級を超えた所で止める
  const stars: { x: number; y: number; r: number }[] = [];
  const namedStars: { hr: number; azimuthDeg: number; point: Point; r: number }[] = [];
  for (const star of catalog.stars) {
    if (star.vmag > limit) break;
    const p = place(m, star.vector, radius);
    if (p === null) continue;
    const r = starRadius(star.vmag) * scale;
    stars.push({ x: p.x, y: p.y, r });
    if (star.vmag <= OBSTACLE_MAG) obstacles.push(pointBox(p, r));
    if (star.named) namedStars.push({ hr: star.hr, azimuthDeg: p.azimuthDeg, point: p, r });
  }

  const segments: { x1: number; y1: number; x2: number; y2: number }[] = [];
  const constellationAnchors: { id: ConstellationId; point: Point }[] = [];
  for (const constellation of catalog.constellations) {
    for (const [from, to] of constellation.segments) {
      const p = place(m, from, radius);
      const q = p === null ? null : place(m, to, radius);
      if (p !== null && q !== null) segments.push({ x1: p.x, y1: p.y, x2: q.x, y2: q.y });
    }
    // 名前の位置は、地平線の上のもののうち最初のもの（蛇座は 2 つのうち上のもの、両方なら 1 つ目）
    for (const anchor of constellation.labelAnchors) {
      const p = place(m, anchor, radius);
      if (p !== null) {
        constellationAnchors.push({ id: constellation.id, point: p });
        break;
      }
    }
  }

  const visibleBodies = sky.bodies.filter((body) => body.altitudeDeg >= 0);
  const bodies = visibleBodies.map((body) => {
    const p = project(body, radius);
    const markRadius = (body.id === 'sun' ? SUN_RAY_OUTER : BODY_MARK) * scale;
    obstacles.push(pointBox(p, markRadius));
    return { id: body.id, x: p.x, y: p.y, azimuthDeg: body.azimuthDeg, markRadius };
  });

  const cardinals = CARDINALS.map(({ direction, azimuthDeg }) => {
    const p = project({ altitudeDeg: 0, azimuthDeg }, radius + CARDINAL_OFFSET * scale);
    const text = t(`sky.direction.${direction}`);
    // 方位の文字は太字の 16。天体の名前（14 の太字）の幅から見積もる
    const halfWidth = (measure(text, 'body') * CARDINAL_FONT_SIZE) / 14 / 2;
    const halfHeight = CARDINAL_FONT_SIZE * 0.75;
    obstacles.push({ x0: p.x - halfWidth, y0: p.y - halfHeight, x1: p.x + halfWidth, y1: p.y + halfHeight });
    return { direction, text, x: p.x, y: p.y };
  });

  const requests: LabelRequest[] = [
    ...bodies.map((b): LabelRequest => ({ id: `body:${b.id}`, text: t(`astro.body.${b.id}`), anchor: b, anchorRadius: b.markRadius, kind: 'body' })),
    ...namedStars.map((s): LabelRequest => ({ id: `star:${s.hr}`, text: t(`star.hr${s.hr}` as MessageKey), anchor: s.point, anchorRadius: s.r, kind: 'star' })),
    ...constellationAnchors.map((c): LabelRequest => ({ id: `constellation:${c.id}`, text: t(`constellation.${c.id}` as MessageKey), anchor: c.point, anchorRadius: 0, kind: 'constellation' })),
  ];
  const half = radius * VIEW_HALF_RATIO;
  const labels = placeLabels(requests, obstacles, { x0: -half, y0: -half, x1: half, y1: half }, measure);

  return {
    daytime: sky.daytime,
    stars,
    segments,
    bodies: bodies.map(({ id, x, y, azimuthDeg }) => ({ id, x, y, azimuthDeg })),
    cardinals,
    labels,
    visible: {
      bodies: visibleBodies,
      namedStars: namedStars.map(({ hr, azimuthDeg }) => ({ hr, azimuthDeg })),
      constellations: constellationAnchors.map((c) => c.id),
    },
  };
}
