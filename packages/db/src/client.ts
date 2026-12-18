// DB connection (design.md "DbClient"): postgres.js + Drizzle, and a liveness check for the API's
// health endpoint (1.6).
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema/index';

export type Db = PostgresJsDatabase<typeof schema>;

/** Db.transaction のコールバックが受け取るトランザクション（退会の処理 WithdrawalStep が使う。10.6） */
export type DbTransaction = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface DbHandle {
  db: Db;
  close(): Promise<void>;
}

export type DbStatus = { ok: true } | { ok: false; reason: 'unreachable' | 'timeout' };

const CHECK_TIMEOUT_MS = 2000;

/** Opens a connection pool. Connecting is lazy: nothing happens until the first query. */
export function createDb(databaseUrl: string): DbHandle {
  const client = postgres(databaseUrl, {
    // Longer than the health check's limit, so a silent server is reported as `timeout`
    // (the check gives up first) rather than as a connection error.
    connect_timeout: 5,
    onnotice: () => {},
  });
  return {
    db: drizzle(client, { schema }),
    close: () => client.end({ timeout: 1 }),
  };
}

/**
 * Runs SELECT 1 within 2 seconds. Any error (refused, unknown host, authentication, ...) is
 * `unreachable`; no answer in time is `timeout`. Never throws, and never returns the error text,
 * which can contain the connection target (10.4): callers log the reason only.
 */
export async function checkDb(handle: DbHandle): Promise<DbStatus> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<DbStatus>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, reason: 'timeout' }), CHECK_TIMEOUT_MS);
  });
  const query = handle.db.execute('select 1').then(
    (): DbStatus => ({ ok: true }),
    (): DbStatus => ({ ok: false, reason: 'unreachable' }),
  );
  try {
    return await Promise.race([query, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
