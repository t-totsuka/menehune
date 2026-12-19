// 投稿、コメント、お知らせの id（uuid）の形を確かめる。PostStore と NoticeStore が使う

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** uuid の形か。uuid でない id は、存在しないのと同じに扱う（DB に渡すと型の誤りになるため） */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}
