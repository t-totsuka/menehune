// 暦と月の天文現象の読み込み（design.md「AlmanacLoaders」）(12.1, 12.2, 12.3)。
// データか文言のキーを返し、失敗は例外にしない（カレンダーの場所に警告を出し、表示していた月を残せるようにする）。
// Server の page は getServerApiClient()、Client の部品は getBrowserApiClient() を渡す。
// Client の部品からも読むので、サーバでしか使えないもの（next/headers、環境変数の検査、api-client-server）を読み込まない
import type { MessageKey } from '@menehune/i18n';
import type { ClientResponse, InferResponseType } from 'hono/client';
import type { ApiClient } from '../../platform/api-client';
import { readApiErrorMessageKey } from '../../platform/api-error';

type AlmanacApi = ApiClient['api']['almanac'];
type AstronomyApi = ApiClient['api']['astronomy'];

/** GET /api/almanac/days の 200 の応答 */
export type AlmanacData = InferResponseType<AlmanacApi['days']['$get'], 200>;
/** GET /api/astronomy/events の 200 の応答（月のカレンダーの印に使う） */
export type MonthEventsData = InferResponseType<AstronomyApi['events']['$get'], 200>;

export type LoadResult<T> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly messageKey: MessageKey };

/** 通信の失敗（API に届かない、要求を止めた）のキー (12.1) */
const FETCH_FAILED: MessageKey = 'error.fetch';

/**
 * 要求を送り、成功ならデータ、エラーの応答なら readApiErrorMessageKey のキーにする。
 * 429 は 'error.rate-limited'（12.2）、400 は応答のキー（'error.validation'、'error.almanac-not-computable'）、
 * 500 は 'error.server'。投げられた例外（通信の失敗、止めた要求）は 'error.fetch' (12.1)。
 * 止めた要求の結果を捨てるかどうかは、呼ぶ側が signal.aborted で決める
 */
async function load<T>(send: () => Promise<ClientResponse<T, number, 'json'>>): Promise<LoadResult<T>> {
  try {
    const res = await send();
    if (!res.ok) return { ok: false, messageKey: await readApiErrorMessageKey(res) };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, messageKey: FETCH_FAILED };
  }
}

/** from から to まで（日本時間の YYYY-MM-DD、両端を含む）の暦 (12.1, 12.2) */
export function loadAlmanac(client: ApiClient, from: string, to: string, signal?: AbortSignal): Promise<LoadResult<AlmanacData>> {
  return load<AlmanacData>(() => client.api.almanac.days.$get({ query: { from, to } }, signal === undefined ? undefined : { init: { signal } }));
}

/** from から to までのすべての種類の天文現象（030 の窓口）(12.3) */
export function loadMonthEvents(client: ApiClient, from: string, to: string, signal?: AbortSignal): Promise<LoadResult<MonthEventsData>> {
  return load<MonthEventsData>(() =>
    client.api.astronomy.events.$get({ query: { from, to } }, signal === undefined ? undefined : { init: { signal } }),
  );
}
