// E2E をネットワークに出さないための支え（080 の 8.1。tasks.md の前提「地図の画像は E2E で 1 px の画像を返す」）。
// 地図の画像（Web の MAP_TILE_URL。既定は地理院タイル https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png）は
// Leaflet が <img> で外の origin から読む。E2E のベースの URL と違う origin への要求のうち、画像は 1 px の透明な PNG で
// 返し、ほかは止める。MAP_TILE_URL を替えても同じように働くよう、URL ではなく origin で見分ける
import type { BrowserContext } from '@playwright/test';

/** 1×1 px の透明な PNG */
export const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=',
  'base64',
);

function baseOrigin(): string {
  const value = process.env['E2E_BASE_URL'];
  if (!value) throw new Error('E2E_BASE_URL is required');
  return new URL(value).origin;
}

/** コンテキストのすべてのページで、外の origin への要求を、画像は 1 px の PNG で返し、ほかは止める */
export async function blockExternalRequests(context: BrowserContext): Promise<void> {
  const own = baseOrigin();
  await context.route(
    (url) => (url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== own,
    (route) =>
      route.request().resourceType() === 'image'
        ? route.fulfill({ status: 200, contentType: 'image/png', body: ONE_PIXEL_PNG })
        : route.abort(),
  );
}
