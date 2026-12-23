// 地点の確かめの呼び出し（design.md「LocationRoute」の POST /api/locations/preview を、ブラウザから呼ぶ部品）(2.5, 13.4)。
// Client の部品から読むので、サーバでしか使えないもの（next/headers、api-client-server、環境変数）を読み込まない。
// preview の経路はまだ API のアプリの型（AppType）にないので、型付きのクライアントではなく fetch で同じ origin の
// /api（Next.js の rewrites が API に転送する）へ送り、応答を下の型に写す。経路が入ったら型付きのクライアントに替えてよい
import type { MessageKey } from '@menehune/i18n';
import { isApiErrorBody, type LocationInput, type LocationPrecision, type PlaceName } from '@menehune/shared';
import { apiErrorMessageKey } from '../../platform/api-error';

/** 確かめの結果（API の PreviewResult と同じ形） */
export interface PreviewResult {
  readonly place: PlaceName;
  /** 国外の読み替えを済ませた精度 */
  readonly effective: LocationPrecision;
  /** 国外の地点か（国として公開する注記に使う。2.5） */
  readonly abroad: boolean;
}

export type PreviewOutcome =
  | { readonly ok: true; readonly value: PreviewResult }
  /** 400：位置の欄の誤り（範囲の外、陸から遠い） */
  | { readonly ok: false; readonly kind: 'field'; readonly messageKey: MessageKey }
  /** 401：ログインが切れている */
  | { readonly ok: false; readonly kind: 'unauthorized'; readonly messageKey: 'error.login-required' }
  /** 403、429、5xx、通信の失敗：欄の外の 1 つの文言 */
  | { readonly ok: false; readonly kind: 'message'; readonly messageKey: MessageKey }
  /** 呼び出した側が取り消した（地点が続けて変わったときなど）。何も出さない */
  | { readonly ok: false; readonly kind: 'aborted' };

/** 400 の fields.location のうち、応答のまま使ってよいキー。ほか（入力の形の検査の誤り）は範囲の外にする */
// 窓口（5.1）が fields.location に入れるキー。精度だけの形の誤りは precision-invalid になる
const LOCATION_FIELD_KEYS: readonly MessageKey[] = [
  'location.error.out-of-range',
  'location.error.far-from-land',
  'location.error.precision-invalid',
];
const FIELD_FALLBACK: MessageKey = 'location.error.out-of-range';
const UNAVAILABLE: MessageKey = 'error.unavailable';

const message = (messageKey: MessageKey) => ({ ok: false, kind: 'message', messageKey }) as const;

async function readBody(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return undefined;
  }
}

async function mapFailure(res: Response): Promise<Exclude<PreviewOutcome, { ok: true }>> {
  if (res.status >= 500) return message(UNAVAILABLE);
  if (res.status === 401) return { ok: false, kind: 'unauthorized', messageKey: 'error.login-required' };
  const body = await readBody(res);
  if (res.status === 400) {
    const raw = isApiErrorBody(body) ? body.error.fields?.['location'] : undefined;
    return { ok: false, kind: 'field', messageKey: LOCATION_FIELD_KEYS.find((key) => key === raw) ?? FIELD_FALLBACK };
  }
  // 403（権限、別の origin）、429（回数の上限は「時間をおいて」）など。辞書にないキーは利用できない旨にする
  const key = apiErrorMessageKey(body);
  return message(key === 'error.fetch' ? UNAVAILABLE : key);
}

/**
 * 地点を確かめ、地名、実際の精度、国外かを受け取る。緯度経度を URL に残さないため POST の本文で送る。
 * 通信の失敗は例外にしない。signal で取り消したときは aborted
 */
export async function previewLocation(input: LocationInput, signal?: AbortSignal): Promise<PreviewOutcome> {
  try {
    const res = await fetch(new URL('/api/locations/preview', globalThis.location.origin), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ latitude: input.latitude, longitude: input.longitude, precision: input.precision }),
      ...(signal === undefined ? {} : { signal }),
    });
    if (!res.ok) return await mapFailure(res);
    return { ok: true, value: (await res.json()) as PreviewResult };
  } catch {
    if (signal?.aborted === true) return { ok: false, kind: 'aborted' };
    return message(UNAVAILABLE);
  }
}
