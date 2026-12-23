// `pnpm db:geo:fetch`：取り込む区域のデータを取得し、SHA-256 を確かめて .geo-cache/ に置く（design.md
// 「GeoDatasets / GeoFetch / GeoBuild / GeoFixture」の GeoFetch。11.1）。取り込みの手順の 1 番目
// （docs/development.md「区域のデータ」）。手で実行するだけで、テストからはネットワークに出ない。
// - URL と SHA-256 は geo/datasets.ts。合わなければ止まり、ファイルを残さない（.part に書いてから名前を変える）
// - SHA-256 の合うファイルがすでにあれば取り直さない
// - 最後に、docker/geo-import.sh が読む一覧（.geo-cache/geo-cache.env：版、ファイル名、SHA-256、ogr2ogr が読むパス）を書く
// .geo-cache/ は commit しない（.gitignore）
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { GEO_DATASETS, type GeoDataset } from '../geo/datasets';

/** geo-import.sh が読む一覧のファイル名（.geo-cache/ の中） */
export const GEO_CACHE_MANIFEST = 'geo-cache.env';

/** リポジトリの直下の .geo-cache/（Compose のコンテナでは /workspace/.geo-cache） */
export const DEFAULT_GEO_CACHE_DIR = fileURLToPath(new URL('../../../.geo-cache/', import.meta.url));

/** 一覧の変数名の頭（geo-import.sh と合わせる） */
const MANIFEST_PREFIX: Record<GeoDataset['name'], string> = { n03: 'N03', naturalEarth: 'NATURAL_EARTH' };

/** 進みぐあいを出す間隔（バイト） */
const PROGRESS_STEP = 50 * 1024 * 1024;

export interface GeoFetchOptions {
  cacheDir?: string;
  datasets?: readonly GeoDataset[];
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
}

export interface GeoFetchResult {
  name: GeoDataset['name'];
  status: 'cached' | 'downloaded';
}

async function fileSha256(path: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

/** URL から .part に書きながら SHA-256 を求め、合えば名前を変える。合わなければ .part を消して止まる */
async function download(dataset: GeoDataset, target: string, fetchImpl: typeof fetch, log: (message: string) => void): Promise<void> {
  const response = await fetchImpl(dataset.url, { headers: { 'User-Agent': 'menehune-geo-fetch (manual dataset import)' } });
  if (!response.ok || !response.body) throw new Error(`geo fetch: ${dataset.name}: GET ${dataset.url}: HTTP ${response.status}`);
  const part = `${target}.part`;
  const hash = createHash('sha256');
  let received = 0;
  let nextReport = PROGRESS_STEP;
  const hashing = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      received += chunk.length;
      if (received >= nextReport) {
        log(`geo fetch: ${dataset.name}: ${Math.floor(received / 1024 / 1024)} MB`);
        nextReport += PROGRESS_STEP;
      }
      callback(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(response.body), hashing, createWriteStream(part));
    const actual = hash.digest('hex');
    if (actual !== dataset.sha256) {
      throw new Error(`geo fetch: ${dataset.name}: SHA-256 mismatch (got ${actual}, expected ${dataset.sha256})`);
    }
    renameSync(part, target);
  } catch (err) {
    rmSync(part, { force: true });
    throw err;
  }
}

function manifest(datasets: readonly GeoDataset[]): string {
  const lines = datasets.flatMap((d) => {
    const prefix = MANIFEST_PREFIX[d.name];
    return [`${prefix}_VERSION=${d.version}`, `${prefix}_FILE=${d.file}`, `${prefix}_SHA256=${d.sha256}`, `${prefix}_SOURCE=${d.source}`];
  });
  return `${lines.join('\n')}\n`;
}

/** すべてのデータを取得し（キャッシュがあれば使い）、一覧を書く。どれかが失敗すれば一覧を書かずに止まる */
export async function fetchGeoDatasets(options: GeoFetchOptions = {}): Promise<GeoFetchResult[]> {
  const cacheDir = options.cacheDir ?? DEFAULT_GEO_CACHE_DIR;
  const datasets = options.datasets ?? Object.values(GEO_DATASETS);
  const fetchImpl = options.fetchImpl ?? fetch;
  const log = options.log ?? console.log;
  mkdirSync(cacheDir, { recursive: true });
  const manifestPath = join(cacheDir, GEO_CACHE_MANIFEST);
  // 前の一覧は、すべてそろってから書き直す（途中で止まったときに、古い一覧で取り込まないように）
  rmSync(manifestPath, { force: true });
  const results: GeoFetchResult[] = [];
  for (const dataset of datasets) {
    const target = join(cacheDir, dataset.file);
    if (existsSync(target) && (await fileSha256(target)) === dataset.sha256) {
      log(`geo fetch: ${dataset.name} ${dataset.version}: cached (${dataset.file})`);
      results.push({ name: dataset.name, status: 'cached' });
      continue;
    }
    log(`geo fetch: ${dataset.name} ${dataset.version}: downloading ${dataset.url}`);
    await download(dataset, target, fetchImpl, log);
    log(`geo fetch: ${dataset.name} ${dataset.version}: saved (${dataset.file})`);
    results.push({ name: dataset.name, status: 'downloaded' });
  }
  writeFileSync(manifestPath, manifest(datasets));
  return results;
}

/** 直接実行されたときだけ CLI として動く（テストから読み込まれたときは動かない） */
function isMain(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    await fetchGeoDatasets();
    console.log(`geo fetch: done (${join(DEFAULT_GEO_CACHE_DIR, GEO_CACHE_MANIFEST)})`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
