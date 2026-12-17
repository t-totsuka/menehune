// @menehune/astro-core の公開の入口（API と後続の spec が使う。Web は `@menehune/astro-core/contract` だけを読む）。
// 現象、日月の出没、太陽黄経、朔、時刻、星図の空（computeSky）の関数と、失敗の型、契約の型と定数を書き出す。探索の部品
// （各 Search、SearchKit、attempt）は書き出さない。説明は README.md
export * from './contract';
export { findEvents } from './events';
export type { AstroError, AstroErrorCode, AstroResult } from './result';
export { findRiseSet } from './rise-set';
export { computeSky } from './sky';
export { findNewMoons, findSunLongitudeTimes } from './sun';
export { isCalendarDate, roundToMinute, zonedDate, zonedDateRangeToUtc } from './time';
