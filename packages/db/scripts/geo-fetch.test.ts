// 区域のデータの取得（design.md「GeoDatasets / GeoFetch / GeoBuild / GeoFixture」の GeoFetch。11.1）。
// ネットワークには出ず、fetch を差し替えて、SHA-256 の確かめ、キャッシュの再利用、合わないときに止まりファイルを残さないこと、
// geo-import.sh が読む一覧（geo-cache.env）を確かめる。datasets.ts の定数の形も確かめる
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GEO_DATASET_VERSIONS } from '@menehune/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DESIGNATED_CITIES, GEO_DATASETS, type GeoDataset } from '../geo/datasets';
import { fetchGeoDatasets, GEO_CACHE_MANIFEST } from './geo-fetch';

const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');

const BODY_A = 'first dataset bytes';
const BODY_B = 'second dataset bytes';

function dataset(name: GeoDataset['name'], body: string, overrides: Partial<GeoDataset> = {}): GeoDataset {
  return { name, version: `v-${name}`, url: `https://example.test/${name}`, sha256: sha256(body), file: `${name}.bin`, source: `${name}.bin`, ...overrides };
}

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'geo-fetch-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const fetchReturning = (bodies: Record<string, string>) =>
  vi.fn(async (url: string | URL | Request) => {
    const body = bodies[String(url)];
    return body === undefined ? new Response('missing', { status: 404 }) : new Response(body);
  });

describe('fetchGeoDatasets', () => {
  it('取得して SHA-256 を確かめ、キャッシュに置き、geo-import.sh が読む一覧を書く', async () => {
    const datasets = [dataset('n03', BODY_A), dataset('naturalEarth', BODY_B)];
    const fetchImpl = fetchReturning({ 'https://example.test/n03': BODY_A, 'https://example.test/naturalEarth': BODY_B });
    const results = await fetchGeoDatasets({ cacheDir: dir, datasets, fetchImpl, log: () => {} });
    expect(results).toEqual([
      { name: 'n03', status: 'downloaded' },
      { name: 'naturalEarth', status: 'downloaded' },
    ]);
    expect(readFileSync(join(dir, 'n03.bin'), 'utf8')).toBe(BODY_A);
    expect(readFileSync(join(dir, 'naturalEarth.bin'), 'utf8')).toBe(BODY_B);
    expect(readFileSync(join(dir, GEO_CACHE_MANIFEST), 'utf8')).toBe(
      [
        `N03_VERSION=v-n03`,
        `N03_FILE=n03.bin`,
        `N03_SHA256=${sha256(BODY_A)}`,
        `N03_SOURCE=n03.bin`,
        `NATURAL_EARTH_VERSION=v-naturalEarth`,
        `NATURAL_EARTH_FILE=naturalEarth.bin`,
        `NATURAL_EARTH_SHA256=${sha256(BODY_B)}`,
        `NATURAL_EARTH_SOURCE=naturalEarth.bin`,
        '',
      ].join('\n'),
    );
  });

  it('SHA-256 の合うファイルがあれば取り直さない', async () => {
    const datasets = [dataset('n03', BODY_A)];
    writeFileSync(join(dir, 'n03.bin'), BODY_A);
    const fetchImpl = fetchReturning({});
    expect(await fetchGeoDatasets({ cacheDir: dir, datasets, fetchImpl, log: () => {} })).toEqual([{ name: 'n03', status: 'cached' }]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('あるファイルの SHA-256 が合わなければ取り直す', async () => {
    const datasets = [dataset('n03', BODY_A)];
    writeFileSync(join(dir, 'n03.bin'), 'broken');
    const fetchImpl = fetchReturning({ 'https://example.test/n03': BODY_A });
    expect(await fetchGeoDatasets({ cacheDir: dir, datasets, fetchImpl, log: () => {} })).toEqual([{ name: 'n03', status: 'downloaded' }]);
    expect(readFileSync(join(dir, 'n03.bin'), 'utf8')).toBe(BODY_A);
  });

  it('取得したものの SHA-256 が合わなければ止まり、ファイルも一覧も残さない', async () => {
    const datasets = [dataset('n03', BODY_A)];
    const fetchImpl = fetchReturning({ 'https://example.test/n03': 'tampered' });
    await expect(fetchGeoDatasets({ cacheDir: dir, datasets, fetchImpl, log: () => {} })).rejects.toThrow(/n03.*SHA-256/);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('HTTP の失敗で止まり、一覧を書かない', async () => {
    const datasets = [dataset('n03', BODY_A), dataset('naturalEarth', BODY_B)];
    const fetchImpl = fetchReturning({ 'https://example.test/n03': BODY_A });
    await expect(fetchGeoDatasets({ cacheDir: dir, datasets, fetchImpl, log: () => {} })).rejects.toThrow(/naturalEarth.*404/);
    expect(existsSync(join(dir, GEO_CACHE_MANIFEST))).toBe(false);
  });
});

describe('GEO_DATASETS と DESIGNATED_CITIES', () => {
  it('版は @menehune/shared の定数と同じで、SHA-256 は 64 桁の 16 進', () => {
    expect(GEO_DATASETS.n03.version).toBe(GEO_DATASET_VERSIONS.n03.version);
    expect(GEO_DATASETS.naturalEarth.version).toBe(GEO_DATASET_VERSIONS.naturalEarth.version);
    for (const d of Object.values(GEO_DATASETS)) {
      expect(d.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(d.url).toMatch(/^https:\/\//);
      expect(d.url.endsWith(`/${d.file}`)).toBe(true);
      // geo-import.sh に渡す値なので、シェルで特別な意味を持つ文字を含めない
      expect(`${d.file}${d.source}${d.version}`).toMatch(/^[\w./-]+$/);
    }
  });

  it('政令市は 20 市で、コードは 5 桁、都道府県のコードはその頭の 2 桁', () => {
    expect(DESIGNATED_CITIES).toHaveLength(20);
    expect(new Set(DESIGNATED_CITIES.map((c) => c.code)).size).toBe(20);
    for (const c of DESIGNATED_CITIES) {
      expect(c.code).toMatch(/^\d{5}$/);
      expect(c.code.startsWith(c.prefectureCode)).toBe(true);
      expect(c.name.endsWith('市')).toBe(true);
    }
  });
});
