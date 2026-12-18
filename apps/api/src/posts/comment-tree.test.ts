// コメントの木（design.md「CommentTree」）を確かめる。純粋な関数なので DB は使わない
import { COMMENT_INDENT_MAX_DEPTH } from '@menehune/shared';
import { describe, expect, it } from 'vitest';
import { buildCommentTree, countShownComments, type CommentNode, type CommentRow } from './comment-tree';

const VIEWER_ID = '00000000-0000-4000-8000-0000000000aa';
const OTHER_ID = '00000000-0000-4000-8000-0000000000bb';
const BASE = Date.parse('2026-12-01T00:00:00Z');

/** id から行を作る。分は投稿した日時のずれ */
function row(id: string, parentId: string | null, minute: number, extra: Partial<CommentRow> = {}): CommentRow {
  return {
    id,
    parentId,
    authorId: OTHER_ID,
    authorName: `名前${id}`,
    body: `本文${id}`,
    createdAt: new Date(BASE + minute * 60_000),
    deletedAt: null,
    hiddenAt: null,
    ...extra,
  };
}

const DELETED = { deletedAt: new Date(BASE + 999 * 60_000) };
const HIDDEN = { hiddenAt: new Date(BASE + 999 * 60_000) };

/** 木を id の入れ子にして、形を比べやすくする */
function shape(nodes: CommentNode[]): unknown[] {
  return nodes.map((n) => (n.children.length === 0 ? `${n.state}:${n.id}` : [`${n.state}:${n.id}`, shape(n.children)]));
}

/** 木の中の節を id で探す */
function find(nodes: CommentNode[], id: string): CommentNode | undefined {
  for (const n of nodes) {
    if (n.id === id) return n;
    const hit = find(n.children, id);
    if (hit) return hit;
  }
  return undefined;
}

/** removed の節は、shown の子孫を必ず持つ（不変条件） */
function hasShownDescendant(n: CommentNode): boolean {
  return n.children.some((c) => c.state === 'shown' || hasShownDescendant(c));
}
function everyRemovedHasShown(nodes: CommentNode[]): boolean {
  return nodes.every((n) => (n.state === 'removed' ? hasShownDescendant(n) : true) && everyRemovedHasShown(n.children));
}

describe('buildCommentTree', () => {
  it('コメントがなければ空の木を返す', () => {
    expect(buildCommentTree([], VIEWER_ID)).toEqual([]);
  });

  it('同じ親の子を、投稿した日時の古い順、同じ日時なら id の順に並べる (7.7)', () => {
    const rows = [
      row('c3', null, 3),
      row('c1', null, 1),
      row('b2', null, 2),
      row('a2', null, 2),
      row('r2', 'c1', 20),
      row('r1', 'c1', 10),
    ];
    expect(shape(buildCommentTree(rows, null))).toEqual([
      ['shown:c1', ['shown:r1', 'shown:r2']],
      'shown:a2',
      'shown:b2',
      'shown:c3',
    ]);
  });

  it('見せる節に、深さ、書いた人、本文、ISO 8601 の日時を付ける (7.9)', () => {
    const tree = buildCommentTree([row('c1', null, 0), row('r1', 'c1', 1)], null);
    expect(tree[0]).toEqual({
      state: 'shown',
      id: 'c1',
      depth: 1,
      authorName: '名前c1',
      isOwn: false,
      body: '本文c1',
      createdAt: '2026-12-01T00:00:00.000Z',
      replyTo: null,
      children: [
        {
          state: 'shown',
          id: 'r1',
          depth: 2,
          authorName: '名前r1',
          isOwn: false,
          body: '本文r1',
          createdAt: '2026-12-01T00:01:00.000Z',
          replyTo: null,
          children: [],
        },
      ],
    });
  });

  it('すべてのコメントを木に入れる (7.10)', () => {
    const rows = Array.from({ length: 50 }, (_, i) => row(`c${String(i).padStart(2, '0')}`, i === 0 ? null : 'c00', i));
    const tree = buildCommentTree(rows, null);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.children).toHaveLength(49);
  });

  it(`字下げの段数（${COMMENT_INDENT_MAX_DEPTH}）を超えた節にだけ、返信先の表示名を付ける (7.8)`, () => {
    // d1 → d2 → … → d8 の一本の鎖
    const rows = Array.from({ length: 8 }, (_, i) => row(`d${i + 1}`, i === 0 ? null : `d${i}`, i));
    const tree = buildCommentTree(rows, null);
    for (let depth = 1; depth <= 8; depth += 1) {
      const node = find(tree, `d${depth}`);
      expect(node?.depth).toBe(depth);
      if (depth <= COMMENT_INDENT_MAX_DEPTH) {
        expect(node?.replyTo).toBeNull();
      } else {
        expect(node?.replyTo).toEqual({ kind: 'member', displayName: `名前d${depth - 1}` });
      }
    }
    expect(find(tree, 'd7')?.replyTo).toEqual({ kind: 'member', displayName: '名前d6' });
  });

  it('削除済みで、見せる子孫があれば、本文と書いた人を持たない removed の節にする (8.5)', () => {
    const tree = buildCommentTree([row('c1', null, 0, DELETED), row('r1', 'c1', 1)], VIEWER_ID);
    expect(tree[0]).toEqual({
      state: 'removed',
      id: 'c1',
      depth: 1,
      replyTo: null,
      children: [expect.objectContaining({ state: 'shown', id: 'r1' })],
    });
    expect(tree[0]).not.toHaveProperty('body');
    expect(tree[0]).not.toHaveProperty('authorName');
    expect(tree[0]).not.toHaveProperty('createdAt');
  });

  it('削除済みで、見せる子孫がなければ、木から外す (8.6)', () => {
    const rows = [
      row('c1', null, 0, DELETED),
      row('c2', null, 1),
      row('c3', null, 2, DELETED),
      row('r3', 'c3', 3, DELETED),
      row('r4', 'r3', 4, HIDDEN),
    ];
    expect(shape(buildCommentTree(rows, null))).toEqual(['shown:c2']);
  });

  it('深い孫だけが見せるときも、途中の見せない節を removed にして形を保つ (8.5)', () => {
    const rows = [
      row('c1', null, 0, DELETED),
      row('r1', 'c1', 1, DELETED),
      row('r2', 'r1', 2, HIDDEN),
      row('r3', 'r2', 3),
      row('x1', 'c1', 4, DELETED),
    ];
    const tree = buildCommentTree(rows, null);
    expect(shape(tree)).toEqual([['removed:c1', [['removed:r1', [['removed:r2', ['shown:r3']]]]]]]);
    expect(everyRemovedHasShown(tree)).toBe(true);
  });

  it('一時非表示のコメントは、本文と書いた人を見せず、返信があれば形を保つ (13.4)', () => {
    const rows = [
      row('c1', null, 0, { ...HIDDEN, authorId: VIEWER_ID }),
      row('r1', 'c1', 1),
      row('c2', null, 2, HIDDEN),
    ];
    const tree = buildCommentTree(rows, VIEWER_ID);
    expect(shape(tree)).toEqual([['removed:c1', ['shown:r1']]]);
    expect(tree[0]).not.toHaveProperty('body');
  });

  it('退会者のコメント（投稿者が null、削除済み）は、返信があれば removed にする (12.2)', () => {
    const withdrawn = { authorId: null, authorName: null, deletedAt: new Date(BASE) };
    const rows = [row('c1', null, 0, withdrawn), row('r1', 'c1', 1), row('c2', null, 2, withdrawn)];
    const tree = buildCommentTree(rows, VIEWER_ID);
    expect(shape(tree)).toEqual([['removed:c1', ['shown:r1']]]);
  });

  it('removed の節への返信に「削除されたコメントへの返信」の印を付ける (8.7)', () => {
    const rows = [
      row('c1', null, 0, DELETED),
      row('r1', 'c1', 1),
      row('r2', 'c1', 2, HIDDEN),
      row('r3', 'r2', 3),
    ];
    const tree = buildCommentTree(rows, null);
    expect(find(tree, 'r1')?.replyTo).toEqual({ kind: 'removed' });
    expect(find(tree, 'r2')?.replyTo).toEqual({ kind: 'removed' });
    expect(find(tree, 'r3')?.replyTo).toEqual({ kind: 'removed' });
  });

  it('字下げの段数を超えた節の親が removed なら、表示名でなく removed の印を付ける (7.8, 8.7)', () => {
    const rows = Array.from({ length: 8 }, (_, i) =>
      row(`d${i + 1}`, i === 0 ? null : `d${i}`, i, i + 1 === 7 ? DELETED : {}),
    );
    const tree = buildCommentTree(rows, null);
    expect(find(tree, 'd7')?.state).toBe('removed');
    expect(find(tree, 'd7')?.replyTo).toEqual({ kind: 'member', displayName: '名前d6' });
    expect(find(tree, 'd8')?.replyTo).toEqual({ kind: 'removed' });
  });

  it('閲覧者本人のコメントに isOwn を付ける。未ログインではどれにも付けない', () => {
    const rows = [row('c1', null, 0, { authorId: VIEWER_ID }), row('c2', null, 1)];
    const own = buildCommentTree(rows, VIEWER_ID);
    expect(own.map((n) => n.state === 'shown' && n.isOwn)).toEqual([true, false]);
    const guest = buildCommentTree(rows, null);
    expect(guest.map((n) => n.state === 'shown' && n.isOwn)).toEqual([false, false]);
  });

  it('本文や書いた人が欠けた行でも落ちず、見せない節として扱う', () => {
    const rows = [row('c1', null, 0, { body: null }), row('c2', null, 1, { authorName: null }), row('r2', 'c2', 2)];
    const tree = buildCommentTree(rows, null);
    expect(shape(tree)).toEqual([['removed:c2', ['shown:r2']]]);
    expect(everyRemovedHasShown(tree)).toBe(true);
  });

  it('いろいろな形の木で、removed の節は必ず見せる子孫を持つ', () => {
    const rows: CommentRow[] = [];
    for (let i = 0; i < 60; i += 1) {
      const parentIndex = i % 2 === 0 ? Math.floor(i / 2) : Math.floor(i / 3);
      const parentId = i < 5 ? null : `n${String(parentIndex).padStart(2, '0')}`;
      const extra = i % 3 === 0 ? DELETED : i % 5 === 0 ? HIDDEN : {};
      rows.push(row(`n${String(i).padStart(2, '0')}`, parentId, i, extra));
    }
    expect(everyRemovedHasShown(buildCommentTree(rows, null))).toBe(true);
  });
});

describe('countShownComments', () => {
  it('見せるコメントだけを数え、見せないコメントの下の返信は数える (9.8)', () => {
    const rows = [
      row('c1', null, 0, DELETED),
      row('r1', 'c1', 1),
      row('r2', 'r1', 2),
      row('c2', null, 3, HIDDEN),
      row('r3', 'c2', 4),
      row('c3', null, 5),
    ];
    expect(countShownComments(rows)).toBe(4);
  });

  it('コメントがなければ 0 を返す (9.8)', () => {
    expect(countShownComments([])).toBe(0);
  });
});
