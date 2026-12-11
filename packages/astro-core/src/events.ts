// 現象をまとめて並べる探索（design.md「EventFinder」）(1.1–1.3, 2.1–2.5, 3.1–3.3, 8.1, 8.5)。
// 期間の窓と種類から月・惑星・接近の探索を呼び、時刻の昇順（同じ時刻は ASTRO_EVENT_KINDS の順）に並べる。
// 窓の前後を 1 日ずつ広げて探し、広げた窓の中の現象をそのまま返す。窓の端の扱い（日本時間の日付で切るなど）は、
// 分に丸めたあとに API が決める
import { findCloseApproaches } from './approaches';
import { ASTRO_EVENT_KINDS, type AstroEvent, type AstroEventKind, type UtcWindow } from './contract';
import { findMoonEvents } from './moon';
import { findPlanetEvents } from './planets';
import type { AstroResult } from './result';

/** 窓の前後を広げる長さ（日） */
const WIDEN_DAYS = 1;
const DAY_MS = 86_400_000;

const KIND_ORDER: ReadonlyMap<AstroEventKind, number> = new Map(ASTRO_EVENT_KINDS.map((kind, index) => [kind, index]));

/** 時刻の昇順、同じ時刻は ASTRO_EVENT_KINDS の順 */
export function compareEvents(a: AstroEvent, b: AstroEvent): number {
  const diff = Date.parse(a.at) - Date.parse(b.at);
  if (diff !== 0) return diff;
  return (KIND_ORDER.get(a.kind) ?? 0) - (KIND_ORDER.get(b.kind) ?? 0);
}

/**
 * window の前後を 1 日ずつ広げて、kinds で選ばれた種類の現象を探し、at の昇順で返す（同じ時刻は
 * ASTRO_EVENT_KINDS の順）。kinds が空なら空の配列。どれかの探索が失敗したら、その失敗を返す (9.3)
 */
export function findEvents(window: UtcWindow, kinds: ReadonlySet<AstroEventKind>): AstroResult<readonly AstroEvent[]> {
  const widened: UtcWindow = {
    start: new Date(window.start.getTime() - WIDEN_DAYS * DAY_MS),
    end: new Date(window.end.getTime() + WIDEN_DAYS * DAY_MS),
  };
  // 月と惑星の探索は選ばれていない種類を無視する（何も選ばれていなければ探さない）。接近は種類が 1 つなので、ここで選ぶ
  const searches: (() => AstroResult<readonly AstroEvent[]>)[] = [() => findMoonEvents(widened, kinds), () => findPlanetEvents(widened, kinds)];
  if (kinds.has('close-approach')) searches.push(() => findCloseApproaches(widened));

  const events: AstroEvent[] = [];
  for (const search of searches) {
    const result = search();
    if (!result.ok) return result;
    events.push(...result.value);
  }
  // Array.prototype.sort は安定なので、同じ時刻・同じ種類は各探索の順のまま
  return { ok: true, value: events.sort(compareEvents) };
}
