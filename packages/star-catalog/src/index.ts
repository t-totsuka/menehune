// @menehune/star-catalog の公開の入口（Web が使う。API は使わない）。契約の型と定数と、星表の読み込みを書き出す。
// 説明は README.md
import { assembleStarCatalog } from './catalog';
import type { StarCatalog } from './contract';

export * from './contract';

let cached: Promise<StarCatalog> | undefined;

/**
 * data/*.json を動的に import して星表に組み立てる（Web の束では別の束になる）。1 度読めば同じ星表を返す。
 * 読み込みや形の確かめに失敗したときは拒否し、次の呼び出しで読み直す（14.1 の再試行）
 */
export function loadStarCatalog(): Promise<StarCatalog> {
  if (cached !== undefined) return cached;
  const loading = Promise.all([
    import('../data/stars.json', { with: { type: 'json' } }),
    import('../data/constellations.json', { with: { type: 'json' } }),
  ]).then(([stars, constellations]) => assembleStarCatalog(stars.default as unknown, constellations.default as unknown));
  loading.catch(() => {
    if (cached === loading) cached = undefined;
  });
  cached = loading;
  return loading;
}
