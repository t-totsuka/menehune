// 表示の判定（design.md「Visibility」）の行の分類を確かめる。
// SQL の条件は、同じ fixture で visibility.int.test.ts が確かめる
import { describe, expect, it } from 'vitest';
import { STATE_CASES, VIEWER_KEYS, VISIBILITY_CASES, type ViewerKey } from './visibility.fixture';
import { classifyPost, isCommentShown, isPostNoticeable, postStatus, type PostVisibilityRow, type Viewer } from './visibility';

const AUTHOR_ID = '00000000-0000-4000-8000-000000000001';
const STRANGER_ID = '00000000-0000-4000-8000-000000000002';
const AT = new Date('2026-12-01T00:00:00Z');

function viewerOf(key: ViewerKey): Viewer {
  if (key === 'guest') return { kind: 'guest' };
  return { kind: 'member', memberId: key === 'author' ? AUTHOR_ID : STRANGER_ID };
}

function rowOf(c: (typeof VISIBILITY_CASES)[number]): PostVisibilityRow {
  return {
    authorId: c.author === 'author' ? AUTHOR_ID : null,
    guestVisible: c.guestVisible,
    deletedAt: c.deleted ? AT : null,
    hiddenAt: c.hidden ? AT : null,
  };
}

describe('classifyPost', () => {
  for (const c of VISIBILITY_CASES) {
    for (const key of VIEWER_KEYS) {
      it(`${c.name}を、${key} に ${c.expected[key]} と分類する (3.3, 3.4, 4.1, 4.2, 4.5, 13.1, 13.2)`, () => {
        expect(classifyPost(rowOf(c), viewerOf(key))).toBe(c.expected[key]);
      });
    }
  }

  it('一時非表示の印が外れたら、もとの公開範囲のとおりに分類する (13.5)', () => {
    const row: PostVisibilityRow = { authorId: AUTHOR_ID, guestVisible: false, deletedAt: null, hiddenAt: AT };
    expect(classifyPost(row, viewerOf('stranger'))).toBe('hidden');
    const shown = { ...row, hiddenAt: null };
    expect(classifyPost(shown, viewerOf('stranger'))).toBe('visible');
    expect(classifyPost(shown, viewerOf('guest'))).toBe('members-only');
  });
});

describe('postStatus', () => {
  const base: PostVisibilityRow = { authorId: AUTHOR_ID, guestVisible: true, deletedAt: null, hiddenAt: null };

  it('だれにでも公開の投稿は public (9.5)', () => {
    expect(postStatus(base)).toBe('public');
  });

  it('会員だけに公開の投稿は members-only (9.5)', () => {
    expect(postStatus({ ...base, guestVisible: false })).toBe('members-only');
  });

  it('一時非表示は、公開範囲より先に hidden にする (9.7)', () => {
    expect(postStatus({ ...base, hiddenAt: AT })).toBe('hidden');
    expect(postStatus({ ...base, guestVisible: false, hiddenAt: AT })).toBe('hidden');
  });

  it('削除済みは、一時非表示と公開範囲より先に deleted にする (3.4, 9.7)', () => {
    expect(postStatus({ ...base, deletedAt: AT })).toBe('deleted');
    expect(postStatus({ ...base, deletedAt: AT, hiddenAt: AT })).toBe('deleted');
    expect(postStatus({ ...base, guestVisible: false, deletedAt: AT, hiddenAt: AT })).toBe('deleted');
    expect(postStatus({ ...base, authorId: null, deletedAt: AT })).toBe('deleted');
  });
});

describe('isCommentShown', () => {
  it('削除済みでも一時非表示でもないコメントだけを見せる (13.4)', () => {
    expect(isCommentShown({ deletedAt: null, hiddenAt: null })).toBe(true);
    expect(isCommentShown({ deletedAt: AT, hiddenAt: null })).toBe(false);
    expect(isCommentShown({ deletedAt: null, hiddenAt: AT })).toBe(false);
    expect(isCommentShown({ deletedAt: AT, hiddenAt: AT })).toBe(false);
  });
});

describe('isCommentShown と isPostNoticeable（fixture）', () => {
  for (const c of STATE_CASES) {
    it(`${c.name}のコメントを見せるか、投稿のお知らせを出すかは ${c.shown} (8.4, 10.15, 13.4)`, () => {
      const row = { deletedAt: c.deleted ? AT : null, hiddenAt: c.hidden ? AT : null };
      expect(isCommentShown(row)).toBe(c.shown);
      expect(isPostNoticeable(row)).toBe(c.shown);
    });
  }

  it('一時非表示の自分の投稿は、投稿者に visible でも、お知らせは出さない (10.15)', () => {
    const row: PostVisibilityRow = { authorId: AUTHOR_ID, guestVisible: true, deletedAt: null, hiddenAt: AT };
    expect(classifyPost(row, viewerOf('author'))).toBe('visible');
    expect(isPostNoticeable(row)).toBe(false);
  });
});
