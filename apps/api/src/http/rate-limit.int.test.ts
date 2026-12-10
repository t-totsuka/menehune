// 3.2: requests over the limit get 429 with Retry-After; read and write are counted separately;
// /api/health is never counted (11.1, 11.3, 11.4).
import { createDb, type DbHandle } from '@menehune/db';
import { testDatabaseUrl } from '@menehune/db/test-support';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { parseTrustedProxies } from './client-ip';
import { createLogger } from './logger';

const db: DbHandle = createDb(testDatabaseUrl());
afterAll(() => db.close());

function app() {
  const instance = createApp({
    db,
    logger: createLogger(() => {}),
    rateLimit: { read: { limit: 2, windowSeconds: 60 }, write: { limit: 2, windowSeconds: 60 } },
    trustedProxies: parseTrustedProxies('172.16.0.0/12'),
  });
  instance.get('/items', (c) => c.json({ ok: true }));
  instance.post('/items', (c) => c.json({ ok: true }));
  return instance;
}

/** Node bindings as @hono/node-server passes them: the direct peer's address. */
const from = (remoteAddress: string) => ({ incoming: { socket: { remoteAddress } } });

describe('rate limit', () => {
  it('answers the third read within the window with 429, Retry-After and the seconds', async () => {
    const a = app();
    expect((await a.request('/api/items', {}, from('203.0.113.1'))).status).toBe(200);
    expect((await a.request('/api/items', {}, from('203.0.113.1'))).status).toBe(200);
    const res = await a.request('/api/items', {}, from('203.0.113.1'));
    expect(res.status).toBe(429);
    const retryAfter = Number(res.headers.get('Retry-After'));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect(await res.json()).toEqual({ error: { code: 'rate_limited', messageKey: 'error.rate-limited', retryAfterSeconds: retryAfter } });
  });

  it('counts GET and POST separately', async () => {
    const a = app();
    for (let i = 0; i < 2; i++) expect((await a.request('/api/items', {}, from('203.0.113.2'))).status).toBe(200);
    expect((await a.request('/api/items', {}, from('203.0.113.2'))).status).toBe(429);
    for (let i = 0; i < 2; i++) expect((await a.request('/api/items', { method: 'POST' }, from('203.0.113.2'))).status).toBe(200);
    expect((await a.request('/api/items', { method: 'POST' }, from('203.0.113.2'))).status).toBe(429);
  });

  it('counts each sender separately, using X-Forwarded-For only from a trusted proxy', async () => {
    const a = app();
    for (let i = 0; i < 2; i++) await a.request('/api/items', {}, from('203.0.113.3'));
    expect((await a.request('/api/items', {}, from('203.0.113.3'))).status).toBe(429);
    // Another sender behind the trusted web container still has its own count.
    const viaProxy = { headers: { 'X-Forwarded-For': '198.51.100.7' } };
    expect((await a.request('/api/items', viaProxy, from('172.18.0.3'))).status).toBe(200);
    // A forged header from an untrusted peer does not escape the peer's own count.
    const forged = { headers: { 'X-Forwarded-For': '198.51.100.8' } };
    expect((await a.request('/api/items', forged, from('203.0.113.3'))).status).toBe(429);
  });

  it('never counts the health check', async () => {
    const a = app();
    for (let i = 0; i < 5; i++) expect((await a.request('/api/health', {}, from('203.0.113.4'))).status).toBe(200);
    expect((await a.request('/api/items', {}, from('203.0.113.4'))).status).toBe(200);
  });
});
