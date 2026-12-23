// 星図の機能の入口（080 の design.md「Allowed Dependencies」）。080 の「この場所の星図を見る」が使う、
// 条件から星図の URL を作る部品（starChartHref）とその引数の型だけを書き出す。ほかの部品と関数はこの機能の中でだけ使う
export { starChartHref, type StarChartQuery } from './conditions';
