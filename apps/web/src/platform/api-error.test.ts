import { describe, expect, it } from 'vitest';
import { apiErrorMessageKey, readApiErrorMessageKey } from './api-error';

const body = (code: string, messageKey: string, extra: Record<string, unknown> = {}) => ({ error: { code, messageKey, ...extra } });

describe('apiErrorMessageKey', () => {
  it('共通の形で、辞書にあるキーならそのキー (10.5)', () => {
    expect(apiErrorMessageKey(body('unavailable', 'error.fetch'))).toBe('error.fetch');
    expect(apiErrorMessageKey(body('internal', 'error.server'))).toBe('error.server');
  });

  it('回数の超過は、応答のキーによらず「時間をおいて」のキー (11.2)', () => {
    expect(apiErrorMessageKey(body('rate_limited', 'error.rate-limited', { retryAfterSeconds: 30 }))).toBe('error.rate-limited');
    expect(apiErrorMessageKey(body('rate_limited', 'error.server'))).toBe('error.rate-limited');
  });

  it('辞書にないキーは、取得の失敗のキー', () => {
    expect(apiErrorMessageKey(body('not_found', 'error.no-such-key'))).toBe('error.fetch');
    // 辞書のオブジェクトの継承したプロパティをキーとして扱わない
    expect(apiErrorMessageKey(body('bad_request', 'toString'))).toBe('error.fetch');
  });

  it.each([
    ['null', null],
    ['文字列', '<html>Bad Gateway</html>'],
    ['空のオブジェクト', {}],
    ['未知のコード', body('teapot', 'error.server')],
    ['キーが空', body('internal', '')],
  ])('壊れた本文（%s）は、取得の失敗のキー', (_label, value) => {
    expect(apiErrorMessageKey(value)).toBe('error.fetch');
  });
});

describe('readApiErrorMessageKey', () => {
  it('応答の本文を読んでキーを決める', async () => {
    const res = new Response(JSON.stringify(body('rate_limited', 'error.rate-limited', { retryAfterSeconds: 5 })), { status: 429 });
    expect(await readApiErrorMessageKey(res)).toBe('error.rate-limited');
  });

  it('JSON でない本文は、取得の失敗のキー', async () => {
    expect(await readApiErrorMessageKey(new Response('Bad Gateway', { status: 502 }))).toBe('error.fetch');
  });
});
