// 現象をまとめて並べる探索（design.md「EventFinder」）の単体テスト (1.1, 2.1, 3.1, 8.5)。
// 全種類の 1 年の結果が時刻の昇順（同じ時刻は ASTRO_EVENT_KINDS の順）に並ぶこと、種類を絞るとその種類だけに
// なること、窓の前後を 1 日ずつ広げて探すこと、全種類の 1 年が基準の時間（既定 1 秒）未満で終わることを確かめる
import { describe, expect, it } from 'vitest';
import { ASTRO_EVENT_KINDS, type AstroEvent, type AstroEventKind, type UtcWindow } from './contract';
import { compareEvents, findEvents } from './events';
import { findMoonEvents } from './moon';

const DAY_MS = 86_400_000;
const YEAR_2027: UtcWindow = { start: new Date('2027-01-01T00:00:00Z'), end: new Date('2028-01-01T00:00:00Z') };
const ALL_KINDS: ReadonlySet<AstroEventKind> = new Set(ASTRO_EVENT_KINDS);

function events(window: UtcWindow, kinds: ReadonlySet<AstroEventKind>): readonly AstroEvent[] {
  const result = findEvents(window, kinds);
  if (!result.ok) throw new Error(result.error.detail);
  return result.value;
}

function isOrdered(a: AstroEvent, b: AstroEvent): boolean {
  const diff = Date.parse(a.at) - Date.parse(b.at);
  if (diff !== 0) return diff < 0;
  return ASTRO_EVENT_KINDS.indexOf(a.kind) <= ASTRO_EVENT_KINDS.indexOf(b.kind);
}

// 性能の検査（8.5）の切り替え。カバレッジを測る実行（PERF_SKIP=1）では計測が遅くなるので飛ばす。
// 基準は既定で 1 秒（手元で要件の 3 秒に余裕があることを見る）。CI の test:perf は PERF_BUDGET_MS=3000（要件そのもの）
const PERF_SKIP = process.env['PERF_SKIP'] === '1';
const PERF_BUDGET_MS = Number(process.env['PERF_BUDGET_MS'] ?? '1000');

describe('findEvents', () => {
  it('returns every kind for a year, in ascending time order (8.5)', () => {
    const all = events(YEAR_2027, ALL_KINDS);
    expect(new Set(all.map((event) => event.kind))).toEqual(ALL_KINDS);
    for (let i = 1; i < all.length; i += 1) {
      const previous = all[i - 1];
      const current = all[i];
      if (previous === undefined || current === undefined) throw new Error('unreachable');
      expect(isOrdered(previous, current), `${previous.at} ${previous.kind} / ${current.at} ${current.kind}`).toBe(true);
    }
    // 1 年に朔弦望は 49〜50 件ほど（広げた 2 日を含む）
    expect(all.filter((event) => event.kind === 'moon-phase').length).toBeGreaterThanOrEqual(48);
  }, 15_000);

  it.skipIf(PERF_SKIP)('computes every kind for a year within the budget (perf 8.5)', () => {
    // 最初の呼び出しの準備（JIT や計算ライブラリの表）を測る時間から外すため、短い窓で一度温めてから測る。
    // 全体のテストは並列に走り、ほかのワーカーの負荷で 1 回の測定がぶれるので、3 回測って最も短い時間を比べる
    events({ start: YEAR_2027.start, end: new Date(YEAR_2027.start.getTime() + 7 * DAY_MS) }, ALL_KINDS);
    let elapsedMs = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 3; run += 1) {
      const startedAt = performance.now();
      events(YEAR_2027, ALL_KINDS);
      elapsedMs = Math.min(elapsedMs, performance.now() - startedAt);
    }
    expect(elapsedMs).toBeLessThan(PERF_BUDGET_MS);
    // 3 回の測定と温めで、並列の負荷の下では既定の 5 秒に近づくので、時間切れを延ばす
  }, 30_000);

  it('returns only the selected kinds', () => {
    const phases = events(YEAR_2027, new Set<AstroEventKind>(['moon-phase']));
    expect(phases.length).toBeGreaterThan(0);
    expect(phases.every((event) => event.kind === 'moon-phase')).toBe(true);

    const selected = new Set<AstroEventKind>(['planet-station', 'close-approach']);
    const mixed = events(YEAR_2027, selected);
    expect(new Set(mixed.map((event) => event.kind))).toEqual(selected);
  });

  it('returns nothing when no kind is selected', () => {
    expect(events(YEAR_2027, new Set())).toEqual([]);
  });

  it('widens the window by one day on each side', () => {
    // 2027 年 1 月の最初の月相の 12 時間後から窓を始めると、その月相は広げた 1 日に入る
    const january = findMoonEvents({ start: new Date('2027-01-01T00:00:00Z'), end: new Date('2027-02-01T00:00:00Z') }, new Set(['moon-phase']));
    if (!january.ok || january.value[0] === undefined) throw new Error('no moon phase in January 2027');
    const startMs = Date.parse(january.value[0].at) + DAY_MS / 2;
    const window: UtcWindow = { start: new Date(startMs), end: new Date(startMs + 28 * DAY_MS) };
    const widened: UtcWindow = { start: new Date(window.start.getTime() - DAY_MS), end: new Date(window.end.getTime() + DAY_MS) };
    const kinds = new Set<AstroEventKind>(['moon-phase', 'moon-apsis', 'moon-declination']);
    const expected = findMoonEvents(widened, kinds);
    if (!expected.ok) throw new Error(expected.error.detail);

    const found = events(window, kinds);
    expect(found).toEqual(expected.value);
    expect(found.some((event) => Date.parse(event.at) < window.start.getTime())).toBe(true);
    expect(found.every((event) => Date.parse(event.at) >= widened.start.getTime() && Date.parse(event.at) < widened.end.getTime())).toBe(true);
  });

  it('orders events at the same instant by ASTRO_EVENT_KINDS', () => {
    const at = '2027-03-08T09:29:00.000Z';
    const approach: AstroEvent = { kind: 'close-approach', type: 'close-approach', at, bodies: ['moon', 'mars'], separationDeg: 1 };
    const phase: AstroEvent = { kind: 'moon-phase', type: 'new-moon', at, bodies: ['moon'] };
    const earlier: AstroEvent = { kind: 'planet-station', type: 'station-prograde', at: '2027-03-08T09:28:59.999Z', bodies: ['mars'] };
    expect([approach, phase, earlier].sort(compareEvents)).toEqual([earlier, phase, approach]);
  });
});
