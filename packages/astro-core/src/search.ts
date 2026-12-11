// 極値と 0 を横切る点の探索の道具（design.md「SearchKit」）(1.3, 2.4, 3.1, 3.2)。
// 位置の関数を一定の刻みで走査して符号の変わる区間を見つけ、astronomy-engine の Search で絞り込む。
// 刻みは、月の関数で 0.25 日、惑星の関数で 1 日（1 刻みに 0 や極値が 2 つ入らない長さ）を呼ぶ側が渡す
import { AstroTime, Search } from 'astronomy-engine';
import type { UtcWindow } from './contract';

/** astronomy-engine の時刻を受け取り、数を返す位置の関数 */
export type TimeFn = (t: AstroTime) => number;

export interface ZeroCrossing {
  readonly at: AstroTime;
  /** 負から正へ横切るとき true */
  readonly rising: boolean;
}

export interface Extremum {
  readonly at: AstroTime;
  /** 極値の時刻での f の値 */
  readonly value: number;
}

/** 探索の時刻の許容（秒） */
const TOLERANCE_SECONDS = 1;
/** Search の反復の上限。既定の 20 では刻みが長いとき二分法だけで 1 秒に届かないことがあるので広げる */
const ITERATION_LIMIT = 50;
/** 数値微分の半幅（日）。1 分。極値の時刻の偏りは刻みの 2 乗に比例し、1 秒より十分に小さい */
const DERIVATIVE_HALF_WIDTH_DAYS = 1 / 1440;

function assertStep(stepDays: number): void {
  if (!Number.isFinite(stepDays) || stepDays <= 0) {
    throw new RangeError(`stepDays must be a positive finite number: ${String(stepDays)}`);
  }
}

/** [t1, t2] の中で f が上向きに 0 を横切る時刻を求める。呼ぶ側は f(t1) < 0 <= f(t2) を確かめてある */
function searchAscending(f: TimeFn, t1: AstroTime, t2: AstroTime, f1: number, f2: number): AstroTime {
  const found = Search(f, t1, t2, {
    dt_tolerance_seconds: TOLERANCE_SECONDS,
    init_f1: f1,
    init_f2: f2,
    iter_limit: ITERATION_LIMIT,
  });
  // 端の符号が違えば二分法で必ず見つかる。null は f が NaN を返したときだけ
  if (!found) throw new Error(`Search found no zero crossing between ${t1.toString()} and ${t2.toString()}`);
  return found;
}

/**
 * 窓の中で f が 0 を横切る時刻（上向きと下向きの両方）を、時刻の順に返す。
 * Search は上向きの 0 だけを探すので、下向きは f の符号を反転して探す。
 * 窓は start を含み end を含まず、見つかった時刻で窓の外のものは返さない
 */
export function findZeroCrossings(f: TimeFn, window: UtcWindow, stepDays: number): readonly ZeroCrossing[] {
  assertStep(stepDays);
  const startMs = window.start.getTime();
  const endMs = window.end.getTime();
  if (!(startMs < endMs)) return [];

  const end = new AstroTime(window.end);
  const negated: TimeFn = (t) => -f(t);
  const crossings: ZeroCrossing[] = [];

  let a = new AstroTime(window.start);
  let fa = f(a);
  while (a.ut < end.ut) {
    // 最後の区間は窓の終わりで切る（窓の長さが刻みで割り切れないとき）
    const b = a.ut + stepDays < end.ut ? a.AddDays(stepDays) : end;
    const fb = f(b);
    let at: AstroTime | null = null;
    let rising = false;
    if (fa < 0 && fb >= 0) {
      at = searchAscending(f, a, b, fa, fb);
      rising = true;
    } else if (fa > 0 && fb <= 0) {
      at = searchAscending(negated, a, b, -fa, -fb);
    }
    if (at) {
      const ms = at.date.getTime();
      if (ms >= startMs && ms < endMs) crossings.push({ at, rising });
    }
    a = b;
    fa = fb;
  }
  return crossings;
}

/**
 * 窓の中の f の極小（kind='min'）か極大（'max'）を、数値微分（中心差分）の 0 として求める。
 * 極小は微分が負から正へ、極大は正から負へ横切る点。窓の端で単調なだけのものは極値にしない
 */
export function findExtrema(f: TimeFn, window: UtcWindow, stepDays: number, kind: 'min' | 'max'): readonly Extremum[] {
  const h = DERIVATIVE_HALF_WIDTH_DAYS;
  const derivative: TimeFn = (t) => (f(t.AddDays(h)) - f(t.AddDays(-h))) / (2 * h);
  return findZeroCrossings(derivative, window, stepDays)
    .filter((crossing) => crossing.rising === (kind === 'min'))
    .map(({ at }) => ({ at, value: f(at) }));
}
