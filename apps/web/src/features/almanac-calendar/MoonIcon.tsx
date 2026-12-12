// 月齢から描く月の形と相の印（design.md「表示の部品」の MoonIcon）(3.3, 3.4)。
// 形はモック集（mockups/assets/js/components/almanac.js の moonShape、moonLitPath、moonIcon、phaseMark）を写す：
// 暗い円盤に、光る部分（上の端から下の端まで光る側の縁、そこから明暗の境の楕円で上へ戻る）を重ねる。
// 満ちる月は右側が光る（日本から見た形）。月の形は装飾で読み上げない（相の名前と月齢は隣に文字で出す）。
// 相の印は記号（● ◐ ○ ◑）を残し、その上に月の形を重ねる（記号は CSS で透明にする。CSS がないときは記号が見える）
import type { MoonPhaseId } from '@menehune/almanac-core/contract';
import styles from './DayCell.module.css';

/** 平均の朔望月（日） */
const SYNODIC_MONTH = 29.53;

/** 相の記号 */
export const PHASE_SYMBOLS: Readonly<Record<MoonPhaseId, string>> = {
  'new-moon': '●',
  'first-quarter': '◐',
  'full-moon': '○',
  'last-quarter': '◑',
};

/** 相の代表の月齢（凡例のように、日の月齢がない所で使う） */
export const PHASE_AGES: Readonly<Record<MoonPhaseId, number>> = {
  'new-moon': 0,
  'first-quarter': SYNODIC_MONTH / 4,
  'full-moon': SYNODIC_MONTH / 2,
  'last-quarter': (SYNODIC_MONTH * 3) / 4,
};

/** 形の寸法（viewBox の単位）。光る割合が minLit 未満なら暗い円盤だけを描く */
const ICON = { view: 16, c: 8, r: 6.5, minLit: 0.02 } as const;

/** 小数第 2 位までの数の文字（SVG の座標） */
const fmt = (n: number): string => String(Math.round(n * 100) / 100);

/** 月齢の月の形。illumination は光る割合（0〜1）、terminatorRx は明暗の境の楕円の横の半径（半径との比） */
function moonShape(age: number): { waxing: boolean; illumination: number; terminatorRx: number } {
  const angle = (2 * Math.PI * age) / SYNODIC_MONTH;
  return { waxing: age < SYNODIC_MONTH / 2, illumination: (1 - Math.cos(angle)) / 2, terminatorRx: Math.abs(Math.cos(angle)) };
}

/** 光る部分の輪郭。光る側の縁を上から下へ、明暗の境の楕円を下から上へ */
function litPath(age: number): string | null {
  const { c, r, minLit } = ICON;
  const { waxing, illumination, terminatorRx } = moonShape(age);
  if (illumination < minLit) return null;
  const top = `${fmt(c)} ${fmt(c - r)}`;
  const bottom = `${fmt(c)} ${fmt(c + r)}`;
  const crescent = illumination < 0.5;
  const limbSweep = waxing ? 1 : 0;
  const terminatorSweep = waxing === crescent ? 0 : 1;
  return `M ${top} A ${fmt(r)} ${fmt(r)} 0 0 ${limbSweep} ${bottom} A ${fmt(r * terminatorRx)} ${fmt(r)} 0 0 ${terminatorSweep} ${top} Z`;
}

export interface MoonShapeProps {
  /** 月齢（日） */
  readonly age: number;
  /** phase は相の印の記号に重ねる形、inline は文字の隣に置く形（既定） */
  readonly variant?: 'phase' | 'inline';
}

/** 月齢から描く月の形（装飾）(3.4) */
export function MoonShape({ age, variant = 'inline' }: MoonShapeProps) {
  const { view, c, r } = ICON;
  const d = litPath(age);
  return (
    <svg
      className={variant === 'phase' ? styles.phaseIcon : styles.moonIcon}
      viewBox={`0 0 ${view} ${view}`}
      aria-hidden="true"
      focusable="false"
      data-moon-age={String(age)}
    >
      <circle className={styles.moonDisc} cx={c} cy={c} r={r} />
      {d !== null && <path className={styles.moonLit} d={d} />}
    </svg>
  );
}

export interface PhaseMarkProps {
  readonly phase: MoonPhaseId;
  /** 月の形を描く月齢 */
  readonly age: number;
  /** 印ごと読み上げない（相の名前を隣に文字で出すとき） */
  readonly hidden?: boolean;
}

/** 相の印：記号と、その上に重ねる月の形 (3.3) */
export function PhaseMark({ phase, age, hidden = false }: PhaseMarkProps) {
  return (
    <span className={styles.phase} data-phase={phase} aria-hidden={hidden ? 'true' : undefined}>
      <span className={styles.phaseGlyph}>{PHASE_SYMBOLS[phase]}</span>
      <MoonShape age={age} variant="phase" />
    </span>
  );
}
