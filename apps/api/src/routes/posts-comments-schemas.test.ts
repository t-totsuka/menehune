// 投稿とコメントの窓口の入力のスキーマ（design.md「Data Contracts & Integration」）の単体テスト
import { describe, expect, it } from 'vitest';
import {
  COMMENT_BODY_INPUT_LIMIT,
  POST_BODY_INPUT_LIMIT,
  commentInputSchema,
  postInputSchema,
  postsByDateQuerySchema,
  postsPageQuerySchema,
} from './posts-comments-schemas';

describe('postInputSchema', () => {
  const valid = { targetDate: '2026-06-15', body: '月がきれい', guestVisible: true };

  it('型の合う入力を通す。本文の中身（空白だけ、10,000 文字を超える）はここでは確かめない', () => {
    expect(postInputSchema.safeParse(valid).success).toBe(true);
    expect(postInputSchema.safeParse({ ...valid, body: '   ' }).success).toBe(true);
    expect(postInputSchema.safeParse({ ...valid, body: 'あ'.repeat(10_001) }).success).toBe(true);
  });

  it('生の本文が 20,000 文字ちょうどなら通し、超えたら数えずに拒む', () => {
    expect(POST_BODY_INPUT_LIMIT).toBe(20_000);
    expect(postInputSchema.safeParse({ ...valid, body: 'a'.repeat(20_000) }).success).toBe(true);
    expect(postInputSchema.safeParse({ ...valid, body: 'a'.repeat(20_001) }).success).toBe(false);
  });

  it('欄の型が違う、欄がないときは拒む', () => {
    expect(postInputSchema.safeParse({ ...valid, guestVisible: 'yes' }).success).toBe(false);
    expect(postInputSchema.safeParse({ ...valid, targetDate: 20260615 }).success).toBe(false);
    expect(postInputSchema.safeParse({ body: 'x', guestVisible: true }).success).toBe(false);
  });

  it('location は省略、null、位置の入力を通し、省略と null を区別して残す（080 の 1.10、1.12）', () => {
    const location = { latitude: 35.681236, longitude: 139.767125, precision: 'fuzzed-1km' };
    expect(postInputSchema.parse(valid)).not.toHaveProperty('location');
    expect(postInputSchema.parse({ ...valid, location: null })).toMatchObject({ location: null });
    expect(postInputSchema.parse({ ...valid, location })).toMatchObject({ location });
  });

  it('location の形が違うときは拒む（精度が 5 つのどれでもない、小数 7 桁以上、オブジェクトでない）', () => {
    expect(postInputSchema.safeParse({ ...valid, location: { latitude: 35, longitude: 139, precision: 'street' } }).success).toBe(false);
    expect(postInputSchema.safeParse({ ...valid, location: { latitude: 35.1234567, longitude: 139, precision: 'exact' } }).success).toBe(false);
    expect(postInputSchema.safeParse({ ...valid, location: 'tokyo' }).success).toBe(false);
  });
});

describe('postsPageQuerySchema', () => {
  it('ページの番号は既定で 1、1 以上の整数を数にする', () => {
    expect(postsPageQuerySchema.parse({})).toEqual({ page: 1 });
    expect(postsPageQuerySchema.parse({ page: '3' })).toEqual({ page: 3 });
  });

  it.each(['0', '-1', '1.5', 'abc', '', '01', '1e3', '9999999999'])('ページの番号 %j を拒む', (page) => {
    expect(postsPageQuerySchema.safeParse({ page }).success).toBe(false);
  });
});

describe('postsByDateQuerySchema', () => {
  it('実在する YYYY-MM-DD の日付を通す。過去の日も通す', () => {
    expect(postsByDateQuerySchema.parse({ date: '2026-02-28' })).toEqual({ date: '2026-02-28', page: 1 });
    expect(postsByDateQuerySchema.parse({ date: '2024-02-29', page: '2' })).toEqual({ date: '2024-02-29', page: 2 });
    expect(postsByDateQuerySchema.parse({ date: '1999-12-31' })).toEqual({ date: '1999-12-31', page: 1 });
  });

  it.each(['2026-02-30', '2026-13-01', '2026-6-1', '20260601', '0000-01-01', 'today'])('日付 %j を拒む', (date) => {
    expect(postsByDateQuerySchema.safeParse({ date }).success).toBe(false);
  });

  it('日付がなければ拒む', () => {
    expect(postsByDateQuerySchema.safeParse({}).success).toBe(false);
  });
});

describe('commentInputSchema', () => {
  const valid = { body: '返信です', parentId: null };

  it('型の合う入力を通す。返信先は null か文字列。本文の中身（空白だけ、2,000 文字を超える）はここでは確かめない', () => {
    expect(commentInputSchema.safeParse(valid).success).toBe(true);
    expect(commentInputSchema.safeParse({ ...valid, parentId: '00000000-0000-4000-8000-000000000000' }).success).toBe(true);
    expect(commentInputSchema.safeParse({ ...valid, body: '   ' }).success).toBe(true);
    expect(commentInputSchema.safeParse({ ...valid, body: 'あ'.repeat(2_001) }).success).toBe(true);
  });

  it('生の本文が 4,000 文字ちょうどなら通し、超えたら数えずに拒む', () => {
    expect(COMMENT_BODY_INPUT_LIMIT).toBe(4_000);
    expect(commentInputSchema.safeParse({ ...valid, body: 'a'.repeat(4_000) }).success).toBe(true);
    expect(commentInputSchema.safeParse({ ...valid, body: 'a'.repeat(4_001) }).success).toBe(false);
  });

  it('欄の型が違う、欄がないときは拒む', () => {
    expect(commentInputSchema.safeParse({ body: 'x' }).success).toBe(false);
    expect(commentInputSchema.safeParse({ ...valid, parentId: 1 }).success).toBe(false);
    expect(commentInputSchema.safeParse({ ...valid, body: 1 }).success).toBe(false);
    expect(commentInputSchema.safeParse({ ...valid, parentId: 'x'.repeat(101) }).success).toBe(false);
  });
});
