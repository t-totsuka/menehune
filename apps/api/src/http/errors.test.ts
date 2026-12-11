// 3.1：どのエラーも共通の形で答え、内部の詳細を出さない（10.3、10.4）
import { zValidator } from '@hono/zod-validator';
import { createDb } from '@menehune/db';
import { isApiErrorBody } from '@menehune/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { createApp } from '../app';
import { parseTrustedProxies } from './client-ip';
import { createLogger } from './logger';
import { ApiError, validationHook } from './errors';

const db = createDb('postgres://app:secret-password@127.0.0.1:1/never');
const logs: string[] = [];

afterEach(() => {
  logs.length = 0;
});

/** /api の下にテスト用のルートを足したアプリ */
function app() {
  const instance = createApp({
    db,
    logger: createLogger((line) => logs.push(line)),
    rateLimit: { read: { limit: 1000, windowSeconds: 60 }, write: { limit: 1000, windowSeconds: 60 } },
    trustedProxies: parseTrustedProxies(''),
  });
  instance.get('/boom', () => {
    throw new Error('relation "secret_table" does not exist at postgres://app:secret-password@db:5432');
  });
  instance.get('/forbidden', () => {
    throw new ApiError('forbidden', 'error.no-permission');
  });
  instance.get('/limited', () => {
    throw new ApiError('rate_limited', 'error.rate-limited', { retryAfterSeconds: 12 });
  });
  instance.get('/too-large', () => {
    throw new HTTPException(413);
  });
  instance.get('/bad-gateway', () => {
    throw new HTTPException(502);
  });
  instance.post('/items', zValidator('json', z.object({ name: z.string().min(1), count: z.number() }), validationHook), (c) => c.json({ ok: true }));
  return instance;
}

describe('errors', () => {
  it('answers an undefined endpoint with 404 not_found', async () => {
    for (const path of ['/api/nope', '/nope']) {
      const res = await app().request(path);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: { code: 'not_found', messageKey: 'error.not-found' } });
    }
  });

  it('turns an unexpected exception into 500 internal without its text, and logs the detail', async () => {
    const res = await app().request('/api/boom');
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: { code: 'internal', messageKey: 'error.server' } });
    for (const secret of ['secret_table', 'secret-password', 'postgres://', 'Error', 'at ']) expect(text).not.toContain(secret);
    const logged = logs.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l['level'] === 'error');
    expect(JSON.stringify(logged)).toContain('secret_table');
  });

  it('表にない 4xx の HTTPException は 400 bad_request にし、想定外のエラーとして記録しない', async () => {
    const res = await app().request('/api/too-large');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: 'bad_request', messageKey: 'error.validation' } });
    expect(logs.map((l) => JSON.parse(l) as Record<string, unknown>).some((l) => l['level'] === 'error')).toBe(false);
  });

  it('表にない 5xx の HTTPException は 500 internal にし、記録する', async () => {
    const res = await app().request('/api/bad-gateway');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: 'internal', messageKey: 'error.server' } });
    expect(logs.map((l) => JSON.parse(l) as Record<string, unknown>).some((l) => l['level'] === 'error')).toBe(true);
  });

  it('answers an ApiError with its code, status and extra fields', async () => {
    const forbidden = await app().request('/api/forbidden');
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toEqual({ error: { code: 'forbidden', messageKey: 'error.no-permission' } });
    const limited = await app().request('/api/limited');
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: { code: 'rate_limited', messageKey: 'error.rate-limited', retryAfterSeconds: 12 } });
  });

  it('answers a validation failure with 400 bad_request and the invalid fields', async () => {
    const res = await app().request('/api/items', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '', count: 'x' }),
    });
    expect(res.status).toBe(400);
    const body: unknown = await res.json();
    expect(isApiErrorBody(body)).toBe(true);
    expect(body).toEqual({
      error: { code: 'bad_request', messageKey: 'error.validation', fields: { name: 'error.validation', count: 'error.validation' } },
    });
  });

  it('answers a malformed JSON body with 400 bad_request', async () => {
    const res = await app().request('/api/items', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{ broken' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: 'bad_request', messageKey: 'error.validation' } });
  });

  it('logs every request as one JSON line', async () => {
    await app().request('/api/nope');
    const entry = logs.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l['msg'] === 'request');
    expect(entry).toMatchObject({ level: 'info', method: 'GET', path: '/api/nope', status: 404 });
    expect(typeof entry?.['durationMs']).toBe('number');
  });
});
