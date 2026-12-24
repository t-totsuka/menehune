// 投稿とコメントの窓口の入力のスキーマ（design.md「Data Contracts & Integration」。posts-comments.ts だけが使う）。
// ここでは型と最大の長さだけを確かめ、誤りは validationHook で bad_request にする。
// 本文の中身（前後の空白、文字数）と対象日の範囲は、PostRules（@menehune/shared）でストアが確かめる
import { z } from 'zod';
import { locationInputSchema } from './post-location-weather-schemas';

/** 本文の生の入力の上限。これを超えたら、文字数を数えずに 400 にする（投稿の本文の上限 10,000 文字の 2 倍） */
export const POST_BODY_INPUT_LIMIT = 20_000;

/** 対象日の生の入力の上限。YYYY-MM-DD の形と範囲はストアが確かめ、欄ごとの誤りにする */
const TARGET_DATE_INPUT_LIMIT = 100;

/**
 * POST /api/posts と PUT /api/posts/:id の本文（PostInput と、080 の位置の入力）。
 * location は作成では省略と null が位置なし、編集では省略が「変えない」、null が「外す」（080 の 1.10、1.12）。
 * 位置の入力の形は地点の確かめの窓口と同じスキーマで確かめ、範囲と陸からの距離は位置のサービスが確かめる
 */
export const postInputSchema = z.object({
  targetDate: z.string().max(TARGET_DATE_INPUT_LIMIT),
  body: z.string().max(POST_BODY_INPUT_LIMIT),
  guestVisible: z.boolean(),
  location: locationInputSchema.nullable().optional(),
});

/** ページの番号：1 以上の整数（先頭の 0 なし）。既定は 1。大きすぎる番号は拒む（範囲を超えたページは空の一覧になる） */
const pageParam = z
  .string()
  .regex(/^[1-9]\d{0,8}$/)
  .transform(Number)
  .optional()
  .transform((page) => page ?? 1);

/** ?page=N だけの query（自分の投稿、お知らせの一覧でも使う） */
export const postsPageQuerySchema = z.object({ page: pageParam });

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 実在する YYYY-MM-DD か（2 月 30 日、0 年などは false）。過去の日も通す（日ごとの一覧は対象日の範囲を問わない） */
function isCalendarDate(value: string): boolean {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  // 翌月の 0 日 = その月の末日。setUTCFullYear で 0〜99 年も西暦のまま扱う
  const lastDay = new Date(0);
  lastDay.setUTCFullYear(year, month, 0);
  return day <= lastDay.getUTCDate();
}

/** GET /api/posts?date=YYYY-MM-DD&page=N の query（6.2、6.3） */
export const postsByDateQuerySchema = z.object({
  date: z.string().refine(isCalendarDate),
  page: pageParam,
});

/** コメントの本文の生の入力の上限。これを超えたら、文字数を数えずに 400 にする（コメントの本文の上限 2,000 文字の 2 倍） */
export const COMMENT_BODY_INPUT_LIMIT = 4_000;

/** 返信先の id の生の入力の上限。uuid の形かはストアが確かめる（uuid でなければコメントできない状態にする） */
const PARENT_ID_INPUT_LIMIT = 100;

/** POST /api/posts/:id/comments の本文。返信でなければ parentId は null（7.2、7.4） */
export const commentInputSchema = z.object({
  body: z.string().max(COMMENT_BODY_INPUT_LIMIT),
  parentId: z.string().max(PARENT_ID_INPUT_LIMIT).nullable(),
});
