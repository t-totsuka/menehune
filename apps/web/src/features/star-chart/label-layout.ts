// 名前の置き場所（design.md「LabelLayout」）(9.1, 9.2, 9.3, 11.4)。モック集の sky.js の LabelLayout を移した、
// 決定的（乱数を使わない）な貪欲法。純粋な関数。
// - 名前は要求の順（天体、明るい順の恒星、星座の順。並べるのは呼ぶ側）に、候補の位置を優先順に試し、
//   障害物（方位の文字、天体の印、明るい恒星の点）とすでに置いた名前のどれとも重ならない最初の位置に置く
// - 天体と恒星の名前は点のまわりの候補（右下、左下、右上、左上、右、左、下、上、四隅。近い輪から遠い輪へ）、
//   星座の名前は位置を中心にした格子の候補（近い順）
// - 横にはみ出す候補は内側へずらし、縦にはみ出す候補は使わない。どこにも置けない名前は返さない（9.2）
// - 文字の幅は measure で外から受ける（SkyView は Canvas の measureText、テストは固定の幅）

export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export type LabelKind = 'body' | 'star' | 'constellation';

export interface LabelRequest {
  readonly id: string;
  readonly text: string;
  readonly anchor: { readonly x: number; readonly y: number };
  /** 点や印の半径（星座は 0） */
  readonly anchorRadius: number;
  readonly kind: LabelKind;
}

/** 置いた名前。(x, y) は文字の始まりのベースライン（SVG の text-anchor="start"） */
export interface PlacedLabel {
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly kind: LabelKind;
}

export type MeasureText = (text: string, kind: LabelKind) => number;

/** 名前の文字の大きさ（モック集と同じ。半径 190 の図での大きさ）。星座の名前は恒星より小さい（6.6） */
export const LABEL_FONT_SIZE: Readonly<Record<LabelKind, number>> = Object.freeze({ body: 14, star: 12, constellation: 11 });
/** 文字の行の箱の、ベースラインから上と下の高さ（文字の大きさに対する比） */
const ASCENT = 1.1;
const DESCENT = 0.4;
/** 箱どうしの間に空ける幅 */
const CLEARANCE = 1.5;

const lineHeight = (kind: LabelKind): number => (ASCENT + DESCENT) * LABEL_FONT_SIZE[kind];

function intersects(a: Box, b: Box): boolean {
  return a.x0 < b.x1 + CLEARANCE && b.x0 < a.x1 + CLEARANCE && a.y0 < b.y1 + CLEARANCE && b.y0 < a.y1 + CLEARANCE;
}

/** 点のまわりの候補の箱（優先順）。どの候補も点そのものを覆わない */
function pointCandidates(x: number, y: number, r: number, w: number, h: number): Box[] {
  const corners: [number, number][] = [];
  for (const gap of [CLEARANCE + 1, CLEARANCE + 7, CLEARANCE + 17]) {
    corners.push(
      [x + r + gap, y + r * 0.3],
      [x - r - gap - w, y + r * 0.3],
      [x + r + gap, y - r * 0.3 - h],
      [x - r - gap - w, y - r * 0.3 - h],
      [x + r + gap, y - h / 2],
      [x - r - gap - w, y - h / 2],
      [x - w / 2, y + r + gap],
      [x - w / 2, y - r - gap - h],
      [x + r, y + r + gap],
      [x - r - w, y + r + gap],
      [x + r, y - r - gap - h],
      [x - r - w, y - r - gap - h],
    );
  }
  return corners.map(([bx, by]) => ({ x0: bx, y0: by, x1: bx + w, y1: by + h }));
}

/** 星座の名前の候補：位置を中心に、上下 3 行と左右 1 つ分の格子でずらす（近い順。同じ距離は格子の順） */
function areaCandidates(x: number, y: number, w: number, h: number): Box[] {
  const shifts: [number, number][] = [];
  for (const dy of [0, -1, 1, -2, 2, -3, 3]) {
    for (const dx of [0, -0.5, 0.5, -1, 1]) shifts.push([dx * w, dy * h]);
  }
  shifts.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
  return shifts.map(([dx, dy]) => ({ x0: x + dx - w / 2, y0: y + dy - h / 2, x1: x + dx + w / 2, y1: y + dy + h / 2 }));
}

/** 置いた名前の箱（テストと描画の確かめに使う） */
export function labelBox(label: PlacedLabel, measure: MeasureText): Box {
  const size = LABEL_FONT_SIZE[label.kind];
  return { x0: label.x, y0: label.y - ASCENT * size, x1: label.x + measure(label.text, label.kind), y1: label.y + DESCENT * size };
}

/**
 * 優先順（requests の順）に候補位置を試し、何とも重ならない最初の位置に置く。置けないものは返さない (9.1, 9.2)。
 * 同じ入力には同じ結果を返す（11.4）
 */
export function placeLabels(requests: readonly LabelRequest[], obstacles: readonly Box[], bounds: Box, measure: MeasureText): readonly PlacedLabel[] {
  const taken: Box[] = [...obstacles];
  const placed: PlacedLabel[] = [];
  for (const request of requests) {
    const w = measure(request.text, request.kind);
    const h = lineHeight(request.kind);
    const { x, y } = request.anchor;
    const candidates = request.kind === 'constellation' ? areaCandidates(x, y, w, h) : pointCandidates(x, y, request.anchorRadius, w, h);
    for (const candidate of candidates) {
      // 横にはみ出す候補は内側へずらす
      const dx = candidate.x0 < bounds.x0 ? bounds.x0 - candidate.x0 : Math.min(0, bounds.x1 - candidate.x1);
      const box = { x0: candidate.x0 + dx, y0: candidate.y0, x1: candidate.x1 + dx, y1: candidate.y1 };
      if (box.y0 < bounds.y0 || box.y1 > bounds.y1 || box.x0 < bounds.x0 || box.x1 > bounds.x1) continue;
      if (taken.some((t) => intersects(box, t))) continue;
      taken.push(box);
      placed.push({ id: request.id, text: request.text, x: box.x0, y: box.y0 + ASCENT * LABEL_FONT_SIZE[request.kind], kind: request.kind });
      break;
    }
  }
  return placed;
}
