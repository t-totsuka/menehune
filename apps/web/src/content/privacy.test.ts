// 070-posts-comments（design.md の「Modified Files」、14.1〜14.4）：プライバシーポリシー、退会の説明、入力の誤りの文言に
// 書いた日数と数が、共有の規則の定数と合うこと。定数を変えたら、ここが落ちて文面の直しに気づける
import { loadMessages } from '@menehune/i18n';
import {
  COMMENT_BODY_MAX_LENGTH,
  DELETED_CONTENT_RETENTION_DAYS,
  MAX_COMMENTS_PER_POST,
  NOTICE_RETENTION_DAYS,
  POST_BODY_MAX_LENGTH,
} from '@menehune/shared';
import { describe, expect, it } from 'vitest';
import { PRIVACY_SECTIONS } from './privacy';

const ja = loadMessages('ja');
const en = loadMessages('en');
const deleted = DELETED_CONTENT_RETENTION_DAYS;
const notices = NOTICE_RETENTION_DAYS;

describe('保存の期間と削除の章（14.1, 14.2）', () => {
  it('章の文面は privacy.retention.body のまま', () => {
    expect(PRIVACY_SECTIONS.find((s) => s.id === 'retention')?.bodyKey).toBe('privacy.retention.body');
  });

  it('ja：削除した投稿とコメントの本文を保存する日数と、お知らせを消す日数が、定数と合う', () => {
    const body = ja['privacy.retention.body'];
    expect(body).toMatch(new RegExp(`投稿とコメント.*本文.*${deleted} 日保存し.*消去`));
    expect(body).toContain('退会');
    expect(body).toMatch(new RegExp(`お知らせ.*${notices} 日で消去`));
  });

  it('en：削除した投稿とコメントの本文を保存する日数と、お知らせを消す日数が、定数と合う', () => {
    const body = en['privacy.retention.body'];
    expect(body).toMatch(new RegExp(`posts and comments.*kept for ${deleted} days.*erased`));
    expect(body).toMatch(new RegExp(`Notifications are erased ${notices} days`));
  });

  it('ほかの日数を書かない（ログインの 30 日のほかは、2 つの定数だけ）', () => {
    const days = (text: string, unit: RegExp): number[] => [...text.matchAll(unit)].map((m) => Number(m[1])).sort((a, b) => a - b);
    const expected = [30, deleted, notices].sort((a, b) => a - b);
    expect(days(ja['privacy.retention.body'], /(\d+) 日/g)).toEqual(expected);
    expect(days(en['privacy.retention.body'], /(\d+) days/g)).toEqual(expected);
  });
});

describe('退会の説明（14.3）', () => {
  it('投稿とコメントをほかの人に見せなくなることと、本文を定数の日数だけ保存することを述べる', () => {
    expect(ja['account.withdraw.description']).toMatch(new RegExp(`投稿とコメント.*ほかの人に表示しない.*${deleted} 日保存`));
    expect(en['account.withdraw.description']).toMatch(new RegExp(`posts and comments.*no one else can see.*${deleted} days`));
  });
});

describe('返信のお知らせの受け取りの文言（14.4）', () => {
  it('自分のコメントへの返信と、自分の投稿へのコメントの両方を知らせる', () => {
    for (const key of ['screen.settings.reply-notices', 'screen.settings.reply-notices-hint'] as const) {
      expect(ja[key], key).toMatch(/自分のコメントへの返信.*自分の投稿へのコメント|自分のコメントに返信.*自分の投稿にコメント/);
      expect(en[key], key).toMatch(/replies to (my|your) comments and comments on (my|your) posts/i);
    }
  });
});

describe('入力の誤りと上限の文言の数（1.6, 7.3, 7.11）', () => {
  const n = (value: number): string => value.toLocaleString('en-US');
  it('本文の文字数とコメントの上限の数が、定数と合う', () => {
    for (const messages of [ja, en]) {
      expect(messages['post.error.body-too-long']).toContain(n(POST_BODY_MAX_LENGTH));
      expect(messages['comment.error.body-too-long']).toContain(n(COMMENT_BODY_MAX_LENGTH));
      expect(messages['comment.error.limit-reached']).toContain(n(MAX_COMMENTS_PER_POST));
    }
  });
});
