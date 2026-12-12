// 天文現象の種類のアイコン（design.md「EventKindIcon」）(6.2)。種類の名前は必ず隣に文字で書くので、
// アイコンは装飾で読み上げない（aria-hidden）。7 種類はモック集（mockups/assets/js/components/almanac.js の
// EVENT_ICONS）の形を写し、留は同じ描き方（16×16、線は色の区分の色、fill の部分は塗る）の新しい形。
// 色は行の区分（EventItem.module.css の data-tone）で --color-event-moon／--color-event-planet になる
import type { AstroEventKind } from '@menehune/astro-core/contract';
import type { ReactElement } from 'react';
import styles from './EventItem.module.css';

type Part =
  | { readonly tag: 'circle'; readonly cx: number; readonly cy: number; readonly r: number; readonly fill?: true }
  | { readonly tag: 'ellipse'; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number }
  | { readonly tag: 'line'; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number; readonly dashed?: true }
  | { readonly tag: 'path'; readonly d: string; readonly fill?: true };

const ICONS: Readonly<Record<AstroEventKind, readonly Part[]>> = {
  // 月の円盤で、右半分が光る
  'moon-phase': [
    { tag: 'circle', cx: 8, cy: 8, r: 6 },
    { tag: 'path', d: 'M 8 2 A 6 6 0 0 1 8 14 Z', fill: true },
  ],
  // 地球のまわりの楕円の軌道の、近い側にいる月
  'moon-apsis': [
    { tag: 'ellipse', cx: 9, cy: 8, rx: 6, ry: 4 },
    { tag: 'circle', cx: 10.5, cy: 8, r: 1.3, fill: true },
    { tag: 'circle', cx: 3, cy: 8, r: 2, fill: true },
  ],
  // 赤道の線の上の月と、上下の矢印
  'moon-declination': [
    { tag: 'line', x1: 1.5, y1: 12, x2: 14.5, y2: 12 },
    { tag: 'circle', cx: 6, cy: 6, r: 3, fill: true },
    { tag: 'path', d: 'M 12 2.5 L 12 9.5 M 10.5 4 L 12 2.5 L 13.5 4 M 10.5 8 L 12 9.5 L 13.5 8' },
  ],
  // 並んだ 2 つの天体
  'planet-conjunction': [
    { tag: 'circle', cx: 5, cy: 9, r: 3, fill: true },
    { tag: 'circle', cx: 11.5, cy: 6.5, r: 2.5 },
  ],
  // 地球の両側の太陽と惑星
  'planet-opposition': [
    { tag: 'line', x1: 3, y1: 8, x2: 13, y2: 8, dashed: true },
    { tag: 'circle', cx: 2.5, cy: 8, r: 2, fill: true },
    { tag: 'circle', cx: 8, cy: 8, r: 1.5 },
    { tag: 'circle', cx: 13.5, cy: 8, r: 2, fill: true },
  ],
  // 地球から見た太陽と惑星の角度
  'planet-elongation': [
    { tag: 'path', d: 'M 14 13 L 2.5 13 L 11 4' },
    { tag: 'circle', cx: 11.5, cy: 3.5, r: 2, fill: true },
    { tag: 'circle', cx: 14, cy: 13, r: 1.5, fill: true },
  ],
  // 新しい形：進んできた惑星が止まり、向きを変えて戻る矢印。止まる所に惑星を塗りの円で置く
  'planet-station': [
    { tag: 'path', d: 'M 1.5 11.5 L 9 11.5 Q 12.5 11.5 12.5 8 Q 12.5 4.5 9 4.5 L 3 4.5' },
    { tag: 'path', d: 'M 5 2.5 L 3 4.5 L 5 6.5' },
    { tag: 'circle', cx: 12.5, cy: 8, r: 2, fill: true },
  ],
  // ほとんど触れ合う 2 つの天体と、そばを通る小さい天体の向き
  'close-approach': [
    { tag: 'circle', cx: 6, cy: 9.5, r: 4 },
    { tag: 'circle', cx: 12, cy: 4.5, r: 2, fill: true },
    { tag: 'path', d: 'M 13.5 9 Q 13 12 10 13.5' },
  ],
};

function renderPart(part: Part, index: number): ReactElement {
  switch (part.tag) {
    case 'circle':
      return <circle key={index} className={part.fill ? styles.iconFill : undefined} cx={part.cx} cy={part.cy} r={part.r} />;
    case 'ellipse':
      return <ellipse key={index} cx={part.cx} cy={part.cy} rx={part.rx} ry={part.ry} />;
    case 'line':
      return <line key={index} x1={part.x1} y1={part.y1} x2={part.x2} y2={part.y2} strokeDasharray={part.dashed ? '1.5 1.5' : undefined} />;
    case 'path':
      return <path key={index} className={part.fill ? styles.iconFill : undefined} d={part.d} />;
  }
}

export function EventKindIcon({ kind }: { readonly kind: AstroEventKind }) {
  return (
    <svg className={styles.icon} viewBox="0 0 16 16" data-icon={kind} aria-hidden="true" focusable="false">
      {ICONS[kind].map(renderPart)}
    </svg>
  );
}
