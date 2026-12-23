// Web の環境変数（design.md の「EnvConfig」）。サーバの起動時に instrumentation.ts が 1 度だけ検証し、
// 足りない・不正な変数があれば、その名前を出して止まる (1.5)。next.config.ts の rewrites も読む
import { parseEnv, type EnvSource } from '@menehune/shared';
import { z } from 'zod';

/** 地図の画像の既定（地理院タイルの標準地図。design.md の「MapConfig」） */
const GSI_STD_TILE_URL = 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png';
const GSI_ATTRIBUTION = '地理院タイル';
const GSI_ATTRIBUTION_URL = 'https://maps.gsi.go.jp/development/ichiran.html';

/** 地図の画像の URL の型。http(s) で、{z}、{x}、{y} をすべて含む（Leaflet の TileLayer に渡す） */
const tileUrl = z
  .string()
  .refine(
    (value) => URL.canParse(value) && /^https?:$/.test(new URL(value).protocol) && ['{z}', '{x}', '{y}'].every((part) => value.includes(part)),
    { message: 'expected an http(s) URL template with {z}, {x} and {y}' },
  );

/** 地図の最大の縮尺（Leaflet の zoom。0〜22） */
const zoom = (fallback: number) => z.coerce.number().int().min(0).max(22).default(fallback);

export const webEnvSchema = z
  .object({
    /** Web のサーバから API への URL（Compose の中では http://api:8787）。末尾の / は取り除く */
    API_INTERNAL_URL: z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/+$/, '')),
    /** 地図の画像の URL（11.4）。既定は地理院タイルの標準地図 */
    MAP_TILE_URL: tileUrl.default(GSI_STD_TILE_URL),
    /** 地図の右下に出す出典の文字と、そのリンク（11.4） */
    MAP_TILE_ATTRIBUTION: z.string().default(GSI_ATTRIBUTION),
    MAP_TILE_ATTRIBUTION_URL: z.url({ protocol: /^https?$/ }).default(GSI_ATTRIBUTION_URL),
    /** 国内の最大の縮尺（11.4） */
    MAP_MAX_ZOOM: zoom(18),
    /** 国外の最大の縮尺（5.4）。国内の最大より大きくはできない */
    MAP_MAX_ZOOM_ABROAD: zoom(8),
  })
  .superRefine(
    (env, ctx) => {
      if (env.MAP_MAX_ZOOM_ABROAD > env.MAP_MAX_ZOOM) {
        ctx.addIssue({ code: 'custom', path: ['MAP_MAX_ZOOM_ABROAD'], message: 'expected at most MAP_MAX_ZOOM' });
      }
    },
    { when: ({ issues }) => !issues.some((issue) => issue.path?.[0] === 'MAP_MAX_ZOOM' || issue.path?.[0] === 'MAP_MAX_ZOOM_ABROAD') },
  );

export type WebEnv = z.infer<typeof webEnvSchema>;

export function loadWebEnv(source: EnvSource = process.env): WebEnv {
  return parseEnv(webEnvSchema, source, 'web');
}
