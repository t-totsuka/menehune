// 結合テスト（*.int.test.ts）の補助。Compose の db のサービスが要る。製品のコードからは使わない。
// 接続先は次の順で決める：
//   1. TEST_DATABASE_URL（明示したとき）
//   2. DATABASE_URL（Compose のコンテナの中で実行したとき。.env の値が db のホスト名で入っている）
//   3. リポジトリの .env（POSTGRES_USER、POSTGRES_PASSWORD、POSTGRES_DB、DB_HOST_PORT）から作る、
//      ホストの 127.0.0.1 に開いた DB（ホストで実行したとき）
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import postgres from 'postgres';

// 区域の表を使う結合テストは、一時の DB に変更を適用したあと loadGeoFixture(url) で fixture の区域を入れる。
// GEO_FIXTURE_POINTS は fixture の形が成り立たせる地点（区域の中、海上 1 km、30 km 沖、所属未定地、国外）
export { GEO_FIXTURE_POINTS, loadGeoFixture, type GeoFixturePoint } from '../scripts/geo-fixture';

export function testDatabaseUrl(): string {
  const explicit = process.env['TEST_DATABASE_URL'];
  if (explicit) return explicit;
  const inContainer = process.env['DATABASE_URL'];
  if (inContainer) return inContainer;
  const envFile = new URL('../../../.env', import.meta.url);
  const env: Record<string, string | undefined> = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
  const value = (name: string, fallback: string): string => process.env[name] ?? env[name] ?? fallback;
  const user = encodeURIComponent(value('POSTGRES_USER', 'app'));
  const password = encodeURIComponent(value('POSTGRES_PASSWORD', 'app'));
  return `postgres://${user}:${password}@127.0.0.1:${value('DB_HOST_PORT', '5432')}/${value('POSTGRES_DB', 'menehune')}`;
}

/** テスト用のサーバに作る、空の新しい DB。drop() で消す */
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
