// sources/ を読み、星表のデータ（data/stars.json、data/constellations.json）を書く前処理のスクリプト
// （design.md「StarCatalogPackage」の Batch、要件 12.1〜12.4）。手で実行する。ネットワークは使わない。
// 組み立ては純粋な関数（catalog-builder.ts）に任せ、ここはファイルの読み書きだけを行う。
// catalog-builder.test.ts が、sources/ から作り直した結果と data/ がバイト単位で一致することを確かめる。
//
// 使い方（Node 24 が型を除いて実行する。依存のパッケージは使わない）:
//   node packages/star-catalog/scripts/build-catalog.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { buildCatalogFiles, type CatalogSources } from './catalog-builder.ts';

const SOURCES_DIR = new URL('../sources/', import.meta.url);
const DATA_DIR = new URL('../data/', import.meta.url);

/** sources/ の元のデータを読む */
export function readCatalogSources(): CatalogSources {
  const readJson = (name: string): unknown => JSON.parse(readFileSync(new URL(name, SOURCES_DIR), 'utf8'));
  return {
    // BSC5 は ASCII だが、念のため 1 バイトを 1 文字として読む
    bscText: gunzipSync(readFileSync(new URL('ybsc5.gz', SOURCES_DIR))).toString('latin1'),
    constellationLines: readJson('constellations.lines.json'),
    constellationNames: readJson('constellations.json'),
  };
}

function main(): void {
  const files = buildCatalogFiles(readCatalogSources());
  mkdirSync(DATA_DIR, { recursive: true });
  for (const [name, content] of [
    ['stars.json', files.stars],
    ['constellations.json', files.constellations],
  ] as const) {
    writeFileSync(new URL(name, DATA_DIR), content);
    console.log(`wrote data/${name} (${Buffer.byteLength(content)} bytes)`);
  }
}

// テストが readCatalogSources を読むときは書かない
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
