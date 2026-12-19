import { describe, expect, it } from 'vitest';
import {
  COMMENT_BODY_MAX_LENGTH,
  COMMENT_INDENT_MAX_DEPTH,
  COMMENTS_PER_HOUR,
  DELETED_CONTENT_RETENTION_DAYS,
  LIST_PAGE_SIZE,
  MAX_COMMENTS_PER_POST,
  NOTICE_RETENTION_DAYS,
  POST_BODY_MAX_LENGTH,
  POSTS_PER_HOUR,
  RECENT_POSTS_LIMIT,
  checkCommentBody,
  checkPostBody,
  isAllowedTargetDate,
  targetDateRange,
  todayInJst,
} from './posts';

// 絵文字（サロゲートペア 1 つ = 1 コードポイント）と、結合文字（が = か + U+3099 で 2 コードポイント）
const EMOJI = '🌕';
const COMBINING_GA = '\u304B\u3099';

describe('上限と日数と件数の定数', () => {
  it('設計の値と同じ', () => {
    expect(POST_BODY_MAX_LENGTH).toBe(10_000);
    expect(COMMENT_BODY_MAX_LENGTH).toBe(2_000);
    expect(MAX_COMMENTS_PER_POST).toBe(500);
    expect(POSTS_PER_HOUR).toBe(10);
    expect(COMMENTS_PER_HOUR).toBe(60);
    expect(NOTICE_RETENTION_DAYS).toBe(90);
    expect(DELETED_CONTENT_RETENTION_DAYS).toBe(180);
    expect(LIST_PAGE_SIZE).toBe(30);
    expect(RECENT_POSTS_LIMIT).toBe(10);
    expect(COMMENT_INDENT_MAX_DEPTH).toBe(6);
  });
});

describe('todayInJst', () => {
  it('UTC 14:59 は JST の同じ日、UTC 15:00 は JST の翌日', () => {
    expect(todayInJst(new Date('2026-03-10T14:59:59.999Z'))).toBe('2026-03-10');
    expect(todayInJst(new Date('2026-03-10T15:00:00.000Z'))).toBe('2026-03-11');
  });

  it('年の境目も JST で決める', () => {
    expect(todayInJst(new Date('2026-12-31T14:59:59Z'))).toBe('2026-12-31');
    expect(todayInJst(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01');
  });

  it('月と日は 2 桁にそろえる', () => {
    expect(todayInJst(new Date('2027-01-04T00:00:00Z'))).toBe('2027-01-04');
  });
});

describe('targetDateRange', () => {
  it('今日から翌年の 12 月 31 日まで (1.4)', () => {
    expect(targetDateRange('2026-06-15')).toEqual({ from: '2026-06-15', to: '2027-12-31' });
  });

  it('年末の今日は、翌年の 12 月 31 日まで', () => {
    expect(targetDateRange('2026-12-31')).toEqual({ from: '2026-12-31', to: '2027-12-31' });
  });

  it('年始の今日は、翌年の 12 月 31 日まで', () => {
    expect(targetDateRange('2027-01-01')).toEqual({ from: '2027-01-01', to: '2028-12-31' });
  });
});

describe('isAllowedTargetDate', () => {
  const today = '2026-12-31';

  it.each([['2026-12-31'], ['2027-01-01'], ['2027-02-28'], ['2027-12-31']])('%s は範囲の中', (date) => {
    expect(isAllowedTargetDate(date, today)).toBe(true);
  });

  it.each([['2026-12-30'], ['2028-01-01']])('%s は範囲の外 (1.4)', (date) => {
    expect(isAllowedTargetDate(date, today)).toBe(false);
  });

  it('年始の今日は、前の日を受け付けず、翌年の年末を受け付ける', () => {
    expect(isAllowedTargetDate('2026-12-31', '2027-01-01')).toBe(false);
    expect(isAllowedTargetDate('2028-12-31', '2027-01-01')).toBe(true);
    expect(isAllowedTargetDate('2029-01-01', '2027-01-01')).toBe(false);
  });

  it.each([['2027-02-30'], ['2027-02-29'], ['2027-04-31'], ['2027-13-01'], ['2027-00-10'], ['2027-01-00']])(
    '実在しない日付 %s は受け付けない',
    (date) => {
      expect(isAllowedTargetDate(date, today)).toBe(false);
    },
  );

  it('うるう年の 2 月 29 日は受け付ける', () => {
    expect(isAllowedTargetDate('2028-02-29', '2027-06-01')).toBe(true);
  });

  it.each([[''], ['2027-1-01'], ['2027/01/01'], ['20270101'], ['2027-01-01T00:00:00Z'], [' 2027-01-01'], ['abcd-ef-gh']])(
    'YYYY-MM-DD でない %j は受け付けない',
    (date) => {
      expect(isAllowedTargetDate(date, today)).toBe(false);
    },
  );
});

describe('checkPostBody', () => {
  it.each([[''], ['   '], ['\t\n'], ['　　']])('空白だけの %j は empty (1.6)', (raw) => {
    expect(checkPostBody(raw)).toEqual({ ok: false, reason: 'empty' });
  });

  it('前後の空白を除いた値を返す (1.6, 1.8)', () => {
    expect(checkPostBody('  \n今夜は満月  \t')).toEqual({ ok: true, value: '今夜は満月' });
  });

  it('中の改行と空白はそのまま残す', () => {
    expect(checkPostBody(' 一行目\n\n  二行目 ')).toEqual({ ok: true, value: '一行目\n\n  二行目' });
  });

  it('1 文字は受け付ける', () => {
    expect(checkPostBody('a')).toEqual({ ok: true, value: 'a' });
  });

  it('10,000 文字ちょうどは受け付け、10,001 文字は too-long (1.6)', () => {
    const max = 'あ'.repeat(10_000);
    expect(checkPostBody(max)).toEqual({ ok: true, value: max });
    expect(checkPostBody(`${max}あ`)).toEqual({ ok: false, reason: 'too-long' });
  });

  it('前後の空白は数えない', () => {
    const max = 'a'.repeat(10_000);
    expect(checkPostBody(`  ${max}\n`)).toEqual({ ok: true, value: max });
  });

  it('絵文字は 1 文字として数える', () => {
    const max = EMOJI.repeat(10_000);
    expect(max.length).toBe(20_000);
    expect(checkPostBody(max)).toEqual({ ok: true, value: max });
    expect(checkPostBody(`${max}${EMOJI}`)).toEqual({ ok: false, reason: 'too-long' });
  });

  it('結合文字は表示名と同じくコードポイントで数える', () => {
    const value = COMBINING_GA.repeat(5_000);
    expect([...value].length).toBe(10_000);
    expect(checkPostBody(value)).toEqual({ ok: true, value });
    expect(checkPostBody(`${value}a`)).toEqual({ ok: false, reason: 'too-long' });
  });
});

describe('checkCommentBody', () => {
  it.each([[''], ['  '], ['\n\n'], ['　']])('空白だけの %j は empty (7.3)', (raw) => {
    expect(checkCommentBody(raw)).toEqual({ ok: false, reason: 'empty' });
  });

  it('前後の空白を除いた値を返す (7.3)', () => {
    expect(checkCommentBody('\n よろしく \n')).toEqual({ ok: true, value: 'よろしく' });
  });

  it('2,000 文字ちょうどは受け付け、2,001 文字は too-long (7.3)', () => {
    const max = 'a'.repeat(2_000);
    expect(checkCommentBody(max)).toEqual({ ok: true, value: max });
    expect(checkCommentBody(`${max}a`)).toEqual({ ok: false, reason: 'too-long' });
  });

  it('絵文字は 1 文字として数える', () => {
    const max = EMOJI.repeat(2_000);
    expect(checkCommentBody(` ${max} `)).toEqual({ ok: true, value: max });
    expect(checkCommentBody(`${max}${EMOJI}`)).toEqual({ ok: false, reason: 'too-long' });
  });
});
