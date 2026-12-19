// 投稿とコメントの規則（design.md「PostRules」）。Web と API が同じ規則で、今日、対象日、本文を扱う。
// このパッケージは他に依存しないため、日付は Intl の DateTimeFormat（Asia/Tokyo）だけで求める

/** YYYY-MM-DD（JST の日付） */
export type IsoDate = string;

/** 投稿の本文の上限。コードポイントで数える (1.6) */
export const POST_BODY_MAX_LENGTH = 10_000;
/** コメントの本文の上限。コードポイントで数える (7.3) */
export const COMMENT_BODY_MAX_LENGTH = 2_000;
/** 1 つの投稿に付けられるコメントの上限 (7.11) */
export const MAX_COMMENTS_PER_POST = 500;
/** 1 時間に作れる投稿の数 (11.1) */
export const POSTS_PER_HOUR = 10;
/** 1 時間に作れるコメントの数 (11.2) */
export const COMMENTS_PER_HOUR = 60;
/** お知らせを残す日数 (10.14) */
export const NOTICE_RETENTION_DAYS = 90;
/** 削除した本文を残す日数 (3.7, 12.4) */
export const DELETED_CONTENT_RETENTION_DAYS = 180;
/** 一覧の 1 ページの件数 (6.3) */
export const LIST_PAGE_SIZE = 30;
/** トップに出す新しい投稿の件数 (6.1) */
export const RECENT_POSTS_LIMIT = 10;
/** この段までは字下げし、これより深い段は字下げせずに返信先を示す（7.8） */
export const COMMENT_INDENT_MAX_DEPTH = 6;

const JST_DATE_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** その時刻の JST の日付を YYYY-MM-DD で返す */
export function todayInJst(now: Date): IsoDate {
  const parts = JST_DATE_FORMAT.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
}

/** 今日から翌年の 12 月 31 日まで（1.4）。日の詳細の「投稿する」の導線もこの範囲で出す (6.5, 6.6) */
export function targetDateRange(today: IsoDate): { from: IsoDate; to: IsoDate } {
  const year = Number(today.slice(0, 4));
  return { from: today, to: `${String(year + 1).padStart(4, '0')}-12-31` };
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 実在する YYYY-MM-DD か（2 月 30 日などは false） */
function isRealDate(date: string): boolean {
  const match = ISO_DATE_PATTERN.exec(date);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1) return false;
  // 翌月の 0 日 = その月の末日
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= lastDay;
}

/** 実在する YYYY-MM-DD で、範囲の中か */
export function isAllowedTargetDate(date: string, today: IsoDate): boolean {
  if (!isRealDate(date)) return false;
  const { from, to } = targetDateRange(today);
  // YYYY-MM-DD は文字列の大小が日付の前後と同じ
  return date >= from && date <= to;
}

export type BodyCheck = { ok: true; value: string } | { ok: false; reason: 'empty' | 'too-long' };

/** 前後の空白（String.prototype.trim）を除いて、1〜max コードポイントか検査する（checkDisplayName と同じ数え方） */
function checkBody(raw: string, max: number): BodyCheck {
  const value = raw.trim();
  const length = [...value].length;
  if (length === 0) return { ok: false, reason: 'empty' };
  if (length > max) return { ok: false, reason: 'too-long' };
  return { ok: true, value };
}

/** 投稿の本文を、前後の空白を除いて 1〜10,000 文字か検査する (1.6) */
export function checkPostBody(raw: string): BodyCheck {
  return checkBody(raw, POST_BODY_MAX_LENGTH);
}

/** コメントの本文を、前後の空白を除いて 1〜2,000 文字か検査する (7.3) */
export function checkCommentBody(raw: string): BodyCheck {
  return checkBody(raw, COMMENT_BODY_MAX_LENGTH);
}
