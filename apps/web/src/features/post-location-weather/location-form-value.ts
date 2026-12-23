// フォームの位置の欄の値（design.md「LocationField / PrecisionField」の LocationFieldValue と toLocationInput）
// (1.2, 1.9, 1.10, 1.11, 1.13, 2.2)。
// 欄の値は投稿のフォーム（070 の PostForm）が持ち、送るときに toLocationInput で投稿の本文の location にする。
// React に依存しないので、Client とサーバのどちらの部品からも読める
import type { MessageKey } from '@menehune/i18n';
import { isValidLatLon, type LatLon, type LocationInput, type LocationPrecision } from '@menehune/shared';

export interface LocationFieldValue {
  /** 「投稿に位置情報を付ける」 */
  readonly enabled: boolean;
  /** 地点。まだ置いていなければ null */
  readonly point: LatLon | null;
  /** 選んだ公開精度 */
  readonly precision: LocationPrecision;
}

/**
 * 欄の初期値。作成（saved なし）はオフで、精度は会員の既定 (1.2, 2.2)。
 * 編集で位置があれば（本人の詳細の own）、オンにして保存した地点と精度にする (1.11)
 */
export function initialLocationValue(defaultPrecision: LocationPrecision, saved?: LocationInput | null): LocationFieldValue {
  if (saved === undefined || saved === null) return { enabled: false, point: null, precision: defaultPrecision };
  return { enabled: true, point: { latitude: saved.latitude, longitude: saved.longitude }, precision: saved.precision };
}

export type LocationInputResult =
  | { readonly ok: true; readonly input: LocationInput | null }
  | { readonly ok: false; readonly error: MessageKey };

/** フォームが送る値にする。オフなら位置なし（null。1.10）、オンで地点がなければ地点を指定する誤り (1.9) */
export function toLocationInput(value: LocationFieldValue): LocationInputResult {
  if (!value.enabled) return { ok: true, input: null };
  if (value.point === null) return { ok: false, error: 'location.error.point-required' };
  // 地図と現在地は範囲の中の値を渡すが、念のため送る前にも確かめる（サーバも確かめる。1.13）
  if (!isValidLatLon(value.point)) return { ok: false, error: 'location.error.out-of-range' };
  return { ok: true, input: { latitude: value.point.latitude, longitude: value.point.longitude, precision: value.precision } };
}
