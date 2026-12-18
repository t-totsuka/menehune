// 一覧のページと本文の冒頭（design.md「PostStore」の Page と PostSummary.excerpt）。
// PostStore と NoticeStore が同じ形を使うため、どちらにも属さないここに置く

/** ページに分けた一覧 */
export interface Page<T> {
  items: T[];
  total: number;
  page: number; // 1 から
  pageSize: number;
}

/** ページの番号を 1 以上の整数にそろえる（窓口が確かめるが、念のため 1 に倒す） */
export function pageNumber(page: number): number {
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

/** 本文の冒頭の長さ（コードポイント） */
export const EXCERPT_LENGTH = 120;

/** 本文の冒頭の 120 コードポイント。サロゲートペアの文字を途中で切らない */
export function excerpt(text: string): string {
  const chars = [...text];
  return chars.length <= EXCERPT_LENGTH ? text : chars.slice(0, EXCERPT_LENGTH).join('');
}
