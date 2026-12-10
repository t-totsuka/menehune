// Helpers for the integration tests (*.int.test.ts), which need the Compose `db` service.
// The URL is TEST_DATABASE_URL if set; otherwise it is built from the repository's .env
// (POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB, DB_HOST_PORT) for a test run on the host,
// where the DB is published on 127.0.0.1. Not used by the product code.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import postgres from 'postgres';

export function testDatabaseUrl(): string {
  const explicit = process.env['TEST_DATABASE_URL'];
  if (explicit) return explicit;
  const envFile = new URL('../../../.env', import.meta.url);
  const env: Record<string, string | undefined> = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
  const value = (name: string, fallback: string): string => process.env[name] ?? env[name] ?? fallback;
  const user = encodeURIComponent(value('POSTGRES_USER', 'app'));
  const password = encodeURIComponent(value('POSTGRES_PASSWORD', 'app'));
  return `postgres://${user}:${password}@127.0.0.1:${value('DB_HOST_PORT', '5432')}/${value('POSTGRES_DB', 'menehune')}`;
}

/** A fresh, empty database on the test server; drop() removes it. */
export async function createTempDatabase(): Promise<{ url: string; drop: () => Promise<void> }> {
  const base = testDatabaseUrl();
  const name = `test_${randomBytes(6).toString('hex')}`;
  const admin = postgres(base, { max: 1, onnotice: () => {} });
  await admin.unsafe(`CREATE DATABASE "${name}"`);
  const url = new URL(base);
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    drop: async () => {
      await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.end();
    },
  };
}
