// ヘッダーの背景の星（8.8）。モック集の HEADER_STARS の座標を移した。読み上げず（aria-hidden）、
// 操作できず（pointer-events: none）、動かない。色は --color-decor-star
import styles from './Starfield.module.css';

type Star = readonly [x: number, y: number, size: number, shape: 'dot' | 'spark'];

/** [横 %、縦 %、大きさ、形]。文字の後ろに来にくいよう、ヘッダーの上下の端に寄せてある */
const HEADER_STARS: readonly Star[] = [
  [3, 16, 1, 'dot'], [9, 84, 0.8, 'dot'], [16, 12, 1, 'spark'], [24, 88, 1.1, 'dot'],
  [31, 14, 0.8, 'dot'], [38, 86, 0.9, 'spark'], [46, 10, 1.2, 'dot'], [53, 90, 0.8, 'dot'],
  [61, 15, 1, 'spark'], [68, 85, 1, 'dot'], [75, 11, 0.9, 'dot'], [82, 88, 1, 'spark'],
  [89, 14, 1.1, 'dot'], [96, 84, 0.8, 'dot'],
];

/** 4 つの角の星。中心から size * 3 まで伸びる */
function sparkPath(size: number): string {
  const a = size * 3;
  const b = Math.round(size * 70) / 100;
  return `M0 -${a} L${b} -${b} L${a} 0 L${b} ${b} L0 ${a} L-${b} ${b} L-${a} 0 L-${b} -${b} Z`;
}

export function Starfield() {
  return (
    <svg className={styles.starfield} aria-hidden="true" focusable="false">
      {HEADER_STARS.map(([x, y, size, shape]) =>
        shape === 'dot' ? (
          <circle key={`${x}-${y}`} className={styles.star} cx={`${x}%`} cy={`${y}%`} r={size} />
        ) : (
          <svg key={`${x}-${y}`} x={`${x}%`} y={`${y}%`} overflow="visible">
            <path className={styles.star} d={sparkPath(size)} />
          </svg>
        ),
      )}
    </svg>
  );
}
