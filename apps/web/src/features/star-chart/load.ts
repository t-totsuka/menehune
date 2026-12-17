// 空の様子の Server の初期の読み込み（design.md「StarChartPage」、「Error Handling」）(2.5, 14.1, 14.3)。
// ページ（Server の部品）が URL の条件で初期の空を読み込む。失敗は例外にせず文言のキーで返し、
// StarChart が全天図の区画に警告を出す（ページ全体を error.tsx にしない）。
// getServerApiClient が next/headers と環境変数を読むので、Server の部品からだけ使う
import { getServerApiClient } from '../../platform/api-client-server';
import { requestSky, type LoadResult, type SkyData, type SkyQuery } from './fetch-sky';

export type { LoadResult, SkyData, SkyQuery } from './fetch-sky';

/** 日本時間の日時と緯度経度の空の様子 */
export function loadSky(query: SkyQuery): Promise<LoadResult<SkyData>> {
  return requestSky(getServerApiClient, query);
}
