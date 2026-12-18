// コメントの木（design.md「CommentTree」）。1 つの投稿のコメントの行から、見せてよい形の木を作る。
// 純粋な関数で、DB を読まない。
// 規則：
//   - 同じ親の子は、投稿した日時の古い順、同じ日時なら id の順（7.7）
//   - 見せないコメント（削除済み、一時非表示）は、見せる子孫があれば removed の節にして形を保ち（8.5、12.2、13.4）、
//     なければ木から外す（8.6）。removed の節は本文と書いた人を持たない
//   - 返信先（replyTo）は、親が removed のとき（8.7）と、深さが字下げの段数を超えるとき（7.8）に付ける
// 不変条件：removed の節は、shown の子孫を必ず持つ
import { COMMENT_INDENT_MAX_DEPTH } from '@menehune/shared';
import { isCommentShown } from './visibility';

export interface CommentRow {
  id: string;
  parentId: string | null;
  authorId: string | null;
  authorName: string | null;
  body: string | null;
  createdAt: Date;
  deletedAt: Date | null;
  hiddenAt: Date | null;
}

export type ReplyTo = { kind: 'member'; displayName: string } | { kind: 'removed' };

export type CommentNode =
  | {
      state: 'shown';
      id: string;
      depth: number; // 1 から
      authorName: string;
      isOwn: boolean;
      body: string;
      createdAt: string; // ISO 8601（UTC）
      replyTo: ReplyTo | null;
      children: CommentNode[];
    }
  | { state: 'removed'; id: string; depth: number; replyTo: ReplyTo | null; children: CommentNode[] };

/** 見せる行：削除済みでも一時非表示でもなく、本文と書いた人がそろっている行（欠けた行は見せない側に倒す） */
type ShownRow = CommentRow & { authorName: string; body: string };
function isShownRow(row: CommentRow): row is ShownRow {
  return isCommentShown(row) && row.authorName !== null && row.body !== null;
}

/** 古い順、同じ日時なら id の順（7.7） */
function compareRows(a: CommentRow, b: CommentRow): number {
  const diff = a.createdAt.getTime() - b.createdAt.getTime();
  if (diff !== 0) return diff;
  if (a.id < b.id) return -1;
  return a.id > b.id ? 1 : 0;
}

/** 親の節から、子の返信先を決める。親が removed なら removed の印（8.7）、深すぎるなら親の表示名（7.8） */
function replyToOf(parentState: CommentNode['state'] | null, parentName: string | null, depth: number): ReplyTo | null {
  if (parentState === null) return null;
  if (parentState === 'removed') return { kind: 'removed' };
  if (depth > COMMENT_INDENT_MAX_DEPTH && parentName !== null) return { kind: 'member', displayName: parentName };
  return null;
}

/**
 * コメントの行から木を作る。viewerId が書いた見せるコメントには isOwn を付ける。
 * 親が行の中にない行（ふつうは起きない）は、根として扱う。
 */
export function buildCommentTree(rows: readonly CommentRow[], viewerId: string | null): CommentNode[] {
  const ids = new Set(rows.map((r) => r.id));
  const childrenOf = new Map<string | null, CommentRow[]>();
  for (const row of rows) {
    const key = row.parentId !== null && ids.has(row.parentId) ? row.parentId : null;
    const list = childrenOf.get(key);
    if (list) list.push(row);
    else childrenOf.set(key, [row]);
  }
  for (const list of childrenOf.values()) list.sort(compareRows);

  // 深さ優先でたどり、子を作ってから節を返す。見せる子孫がない見せない節は null を返して外す（8.6）。
  // 節の state は行だけで決まるので、子の返信先は親の節ができる前に決められる
  const build = (
    row: CommentRow,
    depth: number,
    parentState: CommentNode['state'] | null,
    parentName: string | null,
  ): CommentNode | null => {
    const shown = isShownRow(row);
    const replyTo = replyToOf(parentState, parentName, depth);
    const state: CommentNode['state'] = shown ? 'shown' : 'removed';
    const children: CommentNode[] = [];
    for (const child of childrenOf.get(row.id) ?? []) {
      const node = build(child, depth + 1, state, shown ? row.authorName : null);
      if (node !== null) children.push(node);
    }
    if (shown) {
      return {
        state: 'shown',
        id: row.id,
        depth,
        authorName: row.authorName,
        isOwn: viewerId !== null && row.authorId === viewerId,
        body: row.body,
        createdAt: row.createdAt.toISOString(),
        replyTo,
        children,
      };
    }
    // 子の節は、外されなかったもの（shown か、shown の子孫を持つ removed）だけなので、子が 1 つでもあれば shown の子孫がある
    if (children.length === 0) return null;
    return { state: 'removed', id: row.id, depth, replyTo, children };
  };

  const roots: CommentNode[] = [];
  for (const row of childrenOf.get(null) ?? []) {
    const node = build(row, 1, null, null);
    if (node !== null) roots.push(node);
  }
  return roots;
}

/** 自分の投稿の件数：見せるコメントの数（削除済みと一時非表示を除き、その下の返信は数える。9.8） */
export function countShownComments(rows: readonly Pick<CommentRow, 'deletedAt' | 'hiddenAt'>[]): number {
  return rows.filter((row) => isCommentShown(row)).length;
}
