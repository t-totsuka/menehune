// 2.5: connection and the 2-second liveness check against the Compose DB.
import { afterEach, describe, expect, it } from 'vitest';
import { checkDb, createDb, type DbHandle } from './client';
import { testDatabaseUrl } from './test-support';

const handles: DbHandle[] = [];
const open = (url: string): DbHandle => {
  const handle = createDb(url);
  handles.push(handle);
  return handle;
};

afterEach(async () => {
  await Promise.all(handles.splice(0).map((h) => h.close()));
});

describe('checkDb', () => {
  it('returns ok for the Compose DB', async () => {
    expect(await checkDb(open(testDatabaseUrl()))).toEqual({ ok: true });
  });

  it('returns unreachable when nothing listens at the address', async () => {
    const url = new URL(testDatabaseUrl());
    url.port = '1';
    expect(await checkDb(open(url.toString()))).toEqual({ ok: false, reason: 'unreachable' });
  });

  it('returns unreachable for a wrong password', async () => {
    const url = new URL(testDatabaseUrl());
    url.password = 'wrong-password';
    expect(await checkDb(open(url.toString()))).toEqual({ ok: false, reason: 'unreachable' });
  });

  it('returns timeout when the server does not answer within 2 seconds', async () => {
    // 10.255.255.1 is a non-routable address: the TCP connection neither succeeds nor fails.
    const url = new URL(testDatabaseUrl());
    url.hostname = '10.255.255.1';
    const started = Date.now();
    expect(await checkDb(open(url.toString()))).toEqual({ ok: false, reason: 'timeout' });
    expect(Date.now() - started).toBeLessThan(3500);
  });

  it('gives a typed Drizzle database that runs queries', async () => {
    const { db } = open(testDatabaseUrl());
    const rows = await db.execute<{ n: number }>('select 1 as n');
    expect(rows[0]?.n).toBe(1);
  });
});
