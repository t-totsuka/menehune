// サーバの読み込み（design.md「WebLoaders」）(6.1, 7.1, 7.2, 7.5, 11.1, 11.2, 11.3)。
// Server の部品から天文の 2 つの窓口を呼び、データか文言のキーを返す。失敗は例外にせず、
// 部品の場所に警告を出せるようにする（ページ全体を error.tsx にしない）。
// getServerApiClient が next/headers と環境変数を読むので、Server の部品からだけ使う
import type { AstroEventKind, Observer } from '@menehune/astro-core/contract';
import type { MessageKey } from '@menehune/i18n';
import type { ClientResponse, InferResponseType } from 'hono/client';
import type { ApiClient } from '../../platform/api-client';
import { getServerApiClient } from '../../platform/api-client-server';
import { readApiErrorMessageKey } from '../../platform/api-error';

type AstronomyApi = ApiClient['api']['astronomy'];

/** GET /api/astronomy/events の 200 の応答 */
export type EventsData = InferResponseType<AstronomyApi['events']['$get'], 200>;
/** GET /api/astronomy/rise-set の 200 の応答 */
export type RiseSetData = InferResponseType<AstronomyApi['rise-set']['$get'], 200>;

export type LoadResult<T> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly messageKey: MessageKey };

/** 通信の失敗（API に届かない、宛先の設定がない）のキー (11.1) */
const FETCH_FAILED: MessageKey = 'error.fetch';

/**
 * 要求を送り、成功ならデータ、エラーの応答なら readApiErrorMessageKey のキーにする。
 * 429 は 'error.rate-limited'（11.2）、400 は応答のキー（'error.validation'、'error.astro-not-computable'）（11.3）、
 * 500 は 'error.server'。投げられた例外（通信の失敗など）は 'error.fetch' (11.1)
 */
async function load<T>(send: (client: ApiClient) => Promise<ClientResponse<T, number, 'json'>>): Promise<LoadResult<T>> {
  try {
    const res = await send(await getServerApiClient());
    if (!res.ok) return { ok: false, messageKey: await readApiErrorMessageKey(res) };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, messageKey: FETCH_FAILED };
  }
}

/** 天文現象の一覧。kinds を省くとすべての種類 (6.1, 7.1) */
export function loadEvents(query: { from: string; to: string; kinds?: readonly AstroEventKind[] }): Promise<LoadResult<EventsData>> {
  const { from, to, kinds } = query;
  return load<EventsData>((client) =>
    client.api.astronomy.events.$get({ query: kinds === undefined ? { from, to } : { from, to, kinds: kinds.join(',') } }),
  );
}

/**
 * 10 進の度の文字列。API は指数の表記（1e-7）を受け付けないので、小数 6 桁（約 0.1 m）に丸めてから文字列にする
 * （絶対値が 1e-6 以上の数は String で指数にならず、それより小さい数は 0 に丸まる）
 */
function formatDegrees(value: number): string {
  return String(Number(value.toFixed(6)) + 0);
}

/** 日月の出没。timeZone を省くと日本時間。高さは API が受け取らない（0 m で計算する）(7.2, 7.5) */
export function loadRiseSet(query: { date: string; observer: Observer; timeZone?: string }): Promise<LoadResult<RiseSetData>> {
  const { date, observer, timeZone } = query;
  const base = { date, lat: formatDegrees(observer.latitude), lon: formatDegrees(observer.longitude) };
  return load<RiseSetData>((client) =>
    client.api.astronomy['rise-set'].$get({ query: timeZone === undefined ? base : { ...base, tz: timeZone } }),
  );
}
