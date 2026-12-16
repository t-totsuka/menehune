// 星表と星座の元のデータを取得して sources/ に保存する（design.md「StarCatalogPackage」の Batch、要件 12.1、12.2、12.4）。
// 手で実行するだけで、テストからは呼ばない。ネットワークを使うのはこのスクリプトだけで、前処理（build-catalog.ts）と
// テストは sources/ だけを読む。
//
// 取得するもの:
// - BSC5（Yale Bright Star Catalogue, 5th Revised Ed.、Hoffleit & Warren 1991）の Harvard CfA TDC のミラー
//   ybsc5.gz（197 バイトの固定長 × 9,110 行）と ReadMe。CDS の配布（V/50）は 404 なので使わない（research.md）。
//   TDC は HTTPS に応じないので HTTP で取る
// - d3-celestial（BSD-3-Clause、Copyright (c) 2015, Olaf Frohn）の星座線、星座の名前の位置、LICENSE。
//   同じデータを取り直せるよう、コミットを D3_CELESTIAL_COMMIT に固定する
//
// サーバに負担をかけないよう、要求は 1 つずつ、間を REQUEST_INTERVAL_MS 空けて送る（GET だけ）。
// 取り直したら、README.md の取得日を直し、build-catalog.ts で data/ を作り直す。
//
// 使い方（Node 24 が型を除いて実行する。依存のパッケージは使わない）:
//   node packages/star-catalog/scripts/fetch-sources.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const TDC_BASE = 'http://tdc-www.harvard.edu/catalogs';
/** d3-celestial の master の 2026-12-13 の時点のコミット */
export const D3_CELESTIAL_COMMIT = '7e720a3de062059d4c5400a379146a601d9010e0';
const D3_CELESTIAL_BASE = `https://raw.githubusercontent.com/ofrohn/d3-celestial/${D3_CELESTIAL_COMMIT}`;
const REQUEST_INTERVAL_MS = 1500;
const SOURCES_DIR = new URL('../sources/', import.meta.url);

/** 保存するファイルの名前と取得元。名前は sources/ の中の名前 */
export const SOURCE_FILES: readonly { readonly name: string; readonly url: string }[] = Object.freeze([
  { name: 'ybsc5.gz', url: `${TDC_BASE}/ybsc5.gz` },
  { name: 'bsc5.readme', url: `${TDC_BASE}/bsc5.readme` },
  { name: 'constellations.lines.json', url: `${D3_CELESTIAL_BASE}/data/constellations.lines.json` },
  { name: 'constellations.json', url: `${D3_CELESTIAL_BASE}/data/constellations.json` },
  { name: 'LICENSE.d3-celestial', url: `${D3_CELESTIAL_BASE}/LICENSE` },
]);

let lastRequest = 0;

/** 1 つずつ、間を空けて GET する */
async function fetchBytes(url: string): Promise<Uint8Array> {
  const wait = lastRequest + REQUEST_INTERVAL_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequest = Date.now();
  const response = await fetch(url, { headers: { 'User-Agent': 'menehune-star-catalog (manual source import)' } });
  if (!response.ok) throw new Error(`GET ${url}: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length === 0) throw new Error(`GET ${url}: empty body`);
  return bytes;
}

async function main(): Promise<void> {
  mkdirSync(SOURCES_DIR, { recursive: true });
  for (const { name, url } of SOURCE_FILES) {
    const bytes = await fetchBytes(url);
    writeFileSync(new URL(name, SOURCES_DIR), bytes);
    console.log(`wrote sources/${name} (${bytes.length} bytes) from ${url}`);
  }
}

// テストが SOURCE_FILES を読むときは取得しない
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
