// 起動時の区域のデータの版の確かめ（design.md「Error Handling」の「起動時にも geo_datasets を確かめて警告」）を、一時の DB で確かめる。
// 版の記録がなければ geo data missing の警告を出し、あれば出さないこと、DB に届かなくても投げずに警告で済ませる
// （API は起動を続ける）こと、ログに緯度経度を出さないことを確かめる（3.12、4.3）
import { fileURLToPath } from 'node:url';
import { createDb, runMigrations, type DbHandle } from '@menehune/db';
import { createTempDatabase, loadGeoFixture } from '@menehune/db/test-support';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Logger } from '../http/logger';
import { checkGeoDatasets } from './runtime';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
}, 60_000);

afterAll(async () => {
  await handle?.close();
  await database?.drop();
});

function fakeLogger() {
  return { info: vi.fn<Logger['info']>(), warn: vi.fn<Logger['warn']>(), error: vi.fn<Logger['error']>() } satisfies Logger;
}

/** ログの欄に緯度経度の名前がないこと */
function expectNoCoordinates(logger: ReturnType<typeof fakeLogger>): void {
  const logged = JSON.stringify([...logger.info.mock.calls, ...logger.warn.mock.calls, ...logger.error.mock.calls]);
  expect(logged).not.toMatch(/latitude|longitude|\blat\b|\blon\b/);
}

describe('checkGeoDatasets', () => {
  it('版の記録がなければ、geo data missing の警告を出す', async () => {
    const logger = fakeLogger();
    await expect(checkGeoDatasets(handle.db, logger)).resolves.toBe(false);
    expect(logger.warn).toHaveBeenCalledWith('geo data missing', expect.any(Object));
    expectNoCoordinates(logger);
  });

  it('版の記録があれば、警告を出さない', async () => {
    await loadGeoFixture(database.url);
    const logger = fakeLogger();
    await expect(checkGeoDatasets(handle.db, logger)).resolves.toBe(true);
    expect(logger.warn).not.toHaveBeenCalled();
    expectNoCoordinates(logger);
  });

  it('DB に届かなくても投げず、警告を出す', async () => {
    const down = createDb('postgres://app:app@127.0.0.1:1/unreachable');
    try {
      const logger = fakeLogger();
      await expect(checkGeoDatasets(down.db, logger)).resolves.toBe(false);
      expect(logger.warn).toHaveBeenCalledWith('geo data check failed', expect.objectContaining({ err: expect.anything() }));
    } finally {
      await down.close();
    }
  });
});
