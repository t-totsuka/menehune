// @menehune/almanac-core の公開の入口（API が使う。Web は `@menehune/almanac-core/contract` だけを読む）。
// 契約の型と定数のすべてと、1 年と期間の暦の関数、対象期間の判定を書き出す。各計算のファイルの部品
// （holidaysOfYear、buildLunarMonths など）は書き出さない。説明は README.md
export * from './contract';
export { computeAlmanacYear, findAlmanacDays, isInAlmanacRange } from './almanac';
