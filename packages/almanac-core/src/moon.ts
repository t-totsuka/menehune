// 正午月齢と月の相の日（design.md「MoonCalc」）(3.1, 3.2)。
// - 正午月齢：直前の朔から日本時間の正午（UTC 03:00）までに経過した時間を日の単位で表し、小数第 1 位に四捨五入する
//   （暦象年表の定義。research.md「正午月齢」）。朔は 030 の findNewMoons の時刻（UTC の ISO）
// - 月の相の日：030 の findEvents(window, {'moon-phase'}) の瞬間を、calendar-date.ts の eventDateOf で日本時間の日付に直す
// - どの関数も例外を投げない（design の Implementation Notes）
import type { AstroEvent } from '@menehune/astro-core';
import { eventDateOf } from './calendar-date';
import { MOON_PHASE_IDS, type MoonPhaseId } from './contract';

/** 0.1 日のミリ秒。経過時間をこれで割って整数に四捨五入し、10 で割って小数第 1 位にする */
const TENTH_DAY_MS = 8_640_000;

/**
 * その日の正午月齢 (3.1)。newMoons は朔の瞬間（UTC の ISO。順は問わない）。
 * 正午と同じ瞬間の朔は「直前の朔」に含める（月齢 0.0）。
 * 正午以前の朔が newMoons にないときは、例外を投げずに NaN を返す（呼び出し側が窓を前に広げて渡す）
 */
export function noonMoonAge(date: string, newMoons: readonly string[]): number {
  const noonMs = Date.parse(`${date}T03:00:00.000Z`);
  let latest = Number.NEGATIVE_INFINITY;
  for (const at of newMoons) {
    const ms = Date.parse(at);
    if (ms <= noonMs && ms > latest) latest = ms;
  }
  if (latest === Number.NEGATIVE_INFINITY) return Number.NaN;
  // ミリ秒の整数で割ってから四捨五入し、0.05 日などの境目で浮動小数の誤差を出さない
  return Math.round((noonMs - latest) / TENTH_DAY_MS) / 10;
}

const MOON_PHASE_ID_SET: ReadonlySet<string> = new Set(MOON_PHASE_IDS);

function isMoonPhaseId(type: string): type is MoonPhaseId {
  return MOON_PHASE_ID_SET.has(type);
}

/**
 * 月の相の瞬間を含む日本時間の日付ごとの相 (3.2)。月の相でない現象は無視する。
 * 相は約 7.4 日おきなので同じ日に 2 つは起こらない（1900〜2100 年で確かめた）。
 * 万一同じ日に重なれば、先に渡されたほうを残す（1 日に最大 1 つ）
 */
export function moonPhaseByDate(phases: readonly AstroEvent[]): ReadonlyMap<string, MoonPhaseId> {
  const byDate = new Map<string, MoonPhaseId>();
  for (const phase of phases) {
    if (phase.kind !== 'moon-phase' || !isMoonPhaseId(phase.type)) continue;
    const date = eventDateOf(phase.at);
    if (!byDate.has(date)) byDate.set(date, phase.type);
  }
  return byDate;
}
