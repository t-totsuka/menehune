// @menehune/almanac-core の公開の入口（API が使う。Web は `@menehune/almanac-core/contract` だけを読む）。
// いまは契約の型と定数だけを書き出す。暦の計算の関数（computeAlmanacYear、findAlmanacDays、
// isInAlmanacRange）は、各計算のファイルがそろったあと（tasks.md 2.7）にここへ足す
export * from './contract';
