// 地図の設定（design.md「MapConfig」）(5.4, 5.7, 11.4)。
// Web の環境変数 MAP_* をサーバの側だけで読み、サーバの部品から props で地図の部品に渡す（NEXT_PUBLIC_ にしない）。
// 環境変数の検査を読み込むので、Client の部品からは型（MapConfig）だけを import type で読む
import type { EnvSource } from '@menehune/shared';
import { loadWebEnv } from '../../env';

export interface MapConfig {
  /** 地図の画像の URL（{z}、{x}、{y} を含む） */
  readonly tileUrl: string;
  /** 地図の右下に出す出典の文字と、そのリンク (5.7) */
  readonly attribution: string;
  readonly attributionUrl: string;
  /** 国内の最大の縮尺 */
  readonly maxZoom: number;
  /** 国外の最大の縮尺 (5.4) */
  readonly maxZoomAbroad: number;
}

/** Web の環境変数から地図の設定を作る。既定は地理院タイルの標準地図（既定の値は env.ts のスキーマが持つ） */
export function loadMapConfig(source: EnvSource = process.env): MapConfig {
  const env = loadWebEnv(source);
  return {
    tileUrl: env.MAP_TILE_URL,
    attribution: env.MAP_TILE_ATTRIBUTION,
    attributionUrl: env.MAP_TILE_ATTRIBUTION_URL,
    maxZoom: env.MAP_MAX_ZOOM,
    maxZoomAbroad: env.MAP_MAX_ZOOM_ABROAD,
  };
}
