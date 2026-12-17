// 空の様子の Client の取り直し（design.md「StarChart」の State Management、「Error Handling」）(2.5, 14.1, 14.3)。
// GET /api/astronomy/sky を同じ origin へ送り、データか文言のキーを返す。失敗は例外にしない。
// 止めた要求（新しい確定が来た）は結果を返さない（null）。
// Client の部品から読むので、サーバでしか使えないもの（next/headers、環境変数の検査、api-client-server）を読み込まない。
// Server の初期の読み込み（load.ts）も、ここの要求の組み立てと結果の読み方を使う
import type { MessageKey } from '@menehune/i18n';
import type { ClientResponse, InferResponseType } from 'hono/client';
import { getBrowserApiClient, type ApiClient } from '../../platform/api-client';
import { readApiErrorMessageKey } from '../../platform/api-error';

/** GET /api/astronomy/sky の 200 の応答（design.md「SkyRoute」の SkyResponse） */
export type SkyData = InferResponseType<ApiClient['api']['astronomy']['sky']['$get'], 200>;

export type LoadResult<T> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly messageKey: MessageKey };

/** 空の様子の要求：日本時間の日時（YYYY-MM-DDTHH:mm）と緯度経度 */
export interface SkyQuery {
  readonly at: string;
  readonly latitude: number;
  readonly longitude: number;
}

/** 通信の失敗（API に届かない、宛先の設定がない）のキー (14.1) */
const FETCH_FAILED: MessageKey = 'error.fetch';

/**
 * 10 進の度の文字列。API は指数の表記（1e-7）を受け付けないので、小数 6 桁に丸めてから文字列にする。
 * 条件の緯度経度は小数 4 桁までなので、ふつうは丸めで値が変わらない
 */
function formatDegrees(value: number): string {
  return String(Number(value.toFixed(6)) + 0);
}

/**
 * client で空の様子を要求し、成功ならデータ、エラーの応答なら readApiErrorMessageKey のキーにする。
 * 429 は 'error.rate-limited'（14.3）、400 は応答のキー（'error.validation'、'error.astro-not-computable'、2.5）、
 * 500 は 'error.server'。投げられた例外（通信の失敗、止めた要求、宛先の設定がない）は 'error.fetch' (14.1)
 */
export async function requestSky(getClient: () => ApiClient | Promise<ApiClient>, query: SkyQuery, signal?: AbortSignal): Promise<LoadResult<SkyData>> {
  try {
    const client = await getClient();
    const res: ClientResponse<SkyData, number, 'json'> = await client.api.astronomy.sky.$get(
      { query: { at: query.at, lat: formatDegrees(query.latitude), lon: formatDegrees(query.longitude) } },
      signal === undefined ? undefined : { init: { signal } },
    );
    if (!res.ok) return { ok: false, messageKey: await readApiErrorMessageKey(res) };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, messageKey: FETCH_FAILED };
  }
}

/** 確定した条件の空の様子を取り直す。signal で止めた要求は、応答が届いていても null を返す */
export async function fetchSky(query: SkyQuery, signal: AbortSignal): Promise<LoadResult<SkyData> | null> {
  const result = await requestSky(getBrowserApiClient, query, signal);
  return signal.aborted ? null : result;
}
