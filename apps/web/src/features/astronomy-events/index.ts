// 天文現象の機能の入口（design.md「置くための部品」）。040 とトップの spec が置く 3 つの Server の部品と
// その props の型、040 が使う現象の名前の文（eventTitle）と読み込みの失敗の警告（LoadError）、
// 080 の「場所と空のようす」が使う出没の時刻（RiseSetTimes）、出没の読み込み（loadRiseSet）、照合の範囲の注記（AccuracyNote）だけを書き出す。
// ほかの部品と関数はこの機能の中でだけ使う
export { DayEventsSection, type DayEventsSectionProps } from './DayEventsSection';
export { RiseSetSection, type RiseSetSectionProps } from './RiseSetSection';
export { UpcomingEvents, type UpcomingEventsProps } from './UpcomingEvents';
export { eventTitle, type EventTitleSource } from './event-text';
export { LoadError } from './LoadError';
export { RiseSetTimes, type RiseSetSource, type RiseSetTimesProps } from './RiseSetTimes';
export { loadRiseSet, type LoadResult, type RiseSetData } from './load';
export { AccuracyNote } from './AccuracyNote';
