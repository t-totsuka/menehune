// 表示の判定（visibility.ts）のテストが共有する fixture。テストのファイルだけが読む。
// 単体テスト（classifyPost）と結合テスト（visiblePostsCondition）が、同じ行と同じ閲覧者で、同じ結果になることを確かめる
import type { PostAccess } from './visibility';

/** 閲覧者の種類：未ログイン、投稿者本人、ほかの会員 */
export type ViewerKey = 'guest' | 'author' | 'stranger';

export const VIEWER_KEYS: readonly ViewerKey[] = ['guest', 'author', 'stranger'];

export interface VisibilityCase {
  name: string;
  /** 投稿者。null は、会員の行が消えて投稿者が null になった投稿 */
  author: 'author' | null;
  guestVisible: boolean;
  deleted: boolean;
  hidden: boolean;
  /** 閲覧者ごとの、詳細の状態 */
  expected: Record<ViewerKey, PostAccess>;
}

const allDeleted: Record<ViewerKey, PostAccess> = { guest: 'deleted', author: 'deleted', stranger: 'deleted' };

export const VISIBILITY_CASES: readonly VisibilityCase[] = [
  {
    name: 'だれにでも公開',
    author: 'author',
    guestVisible: true,
    deleted: false,
    hidden: false,
    expected: { guest: 'visible', author: 'visible', stranger: 'visible' },
  },
  {
    name: '会員だけに公開',
    author: 'author',
    guestVisible: false,
    deleted: false,
    hidden: false,
    expected: { guest: 'members-only', author: 'visible', stranger: 'visible' },
  },
  {
    name: 'だれにでも公開で、一時非表示',
    author: 'author',
    guestVisible: true,
    deleted: false,
    hidden: true,
    expected: { guest: 'hidden', author: 'visible', stranger: 'hidden' },
  },
  {
    // 一時非表示は、会員だけに公開より先に判定する
    name: '会員だけに公開で、一時非表示',
    author: 'author',
    guestVisible: false,
    deleted: false,
    hidden: true,
    expected: { guest: 'hidden', author: 'visible', stranger: 'hidden' },
  },
  { name: 'だれにでも公開で、削除済み', author: 'author', guestVisible: true, deleted: true, hidden: false, expected: allDeleted },
  { name: '会員だけに公開で、削除済み', author: 'author', guestVisible: false, deleted: true, hidden: false, expected: allDeleted },
  // 削除済みは、一時非表示より先に判定する。投稿者本人にも見せない
  { name: 'だれにでも公開で、削除済みで、一時非表示', author: 'author', guestVisible: true, deleted: true, hidden: true, expected: allDeleted },
  { name: '会員だけに公開で、削除済みで、一時非表示', author: 'author', guestVisible: false, deleted: true, hidden: true, expected: allDeleted },
  { name: '退会で削除済みになり、投稿者が null', author: null, guestVisible: true, deleted: true, hidden: false, expected: allDeleted },
  {
    // 投稿者が null なら、だれも投稿者本人にならない
    name: '投稿者が null で、一時非表示',
    author: null,
    guestVisible: true,
    deleted: false,
    hidden: true,
    expected: { guest: 'hidden', author: 'hidden', stranger: 'hidden' },
  },
];

/** 削除と一時非表示の印の組み合わせ。コメントを見せるか（isCommentShown）と、投稿のお知らせを出すか（isPostNoticeable）に使う */
export interface StateCase {
  name: string;
  deleted: boolean;
  hidden: boolean;
  /** 印がどちらもないときだけ true */
  shown: boolean;
}

export const STATE_CASES: readonly StateCase[] = [
  { name: '印なし', deleted: false, hidden: false, shown: true },
  { name: '削除済み', deleted: true, hidden: false, shown: false },
  { name: '一時非表示', deleted: false, hidden: true, shown: false },
  { name: '削除済みで、一時非表示', deleted: true, hidden: true, shown: false },
];
