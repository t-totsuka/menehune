// 3.1: GET /api/health against the Compose DB (1.6, 1.7, 10.4).
import { createDb, type DbHandle } from '@menehune/db';
import { testDatabaseUrl } from '@menehune/db/test-support';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { parseTrustedProxies } from '../http/client-ip';
import { createLogger } from '../http/logger';

const handles: DbHandle[] = [];
const logs: string[] = [];

afterEach(async () => {
  logs.length = 0;
  await Promise.all(handles.splice(0).map((h) => h.close()));
});

function app(databaseUrl: string) {
  const db = createDb(databaseUrl);
  handles.push(db);
  return createApp({
    db,
    logger: createLogger((line) => logs.push(line)),
    rateLimit: { read: { limit: 1000, windowSeconds: 60 }, write: { limit: 1000, windowSeconds: 60 } },
    trustedProxies: parseTrustedProxies(''),
  });
}

describe('GET /api/health', () => {
  it('returns 200 when the DB is reachable', async () => {
    const res = await app(testDatabaseUrl()).request('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok', db: 'ok' });
  });

  it('returns 503 in the common shape without the connection target, and logs why', async () => {
    const broken = new URL(testDatabaseUrl());
    broken.port = '1';
    const res = await app(broken.toString()).request('/api/health');
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: { code: 'unavailable', messageKey: 'error.fetch' } });
    for (const secret of [broken.hostname, broken.username, broken.password, 'postgres', ':1']) expect(text).not.toContain(secret);
    const warning = logs.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l['msg'] === 'db unreachable');
    expect(warning).toMatchObject({ level: 'warn', reason: 'unreachable' });
  });
});
