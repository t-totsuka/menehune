// 会員の規則（design.md「MemberRules」）(6.3, 6.5, 8.3)。Web と API が同じ規則で表示名を検査し、
// 同じ位置の精度の値を使う。このパッケージは他に依存しないため、zod などは使わない

/** 位置の精度の値。並びは設定の画面の選択の順（8.3）。ラベルは `location.precision.{value}` のキー */
export const LOCATION_PRECISIONS = ['exact', 'fuzzed-1km', 'municipality', 'prefecture', 'country'] as const;

export type LocationPrecision = (typeof LOCATION_PRECISIONS)[number];

export const DEFAULT_LOCATION_PRECISION: LocationPrecision = 'municipality';

export function isLocationPrecision(value: unknown): value is LocationPrecision {
  return typeof value === 'string' && (LOCATION_PRECISIONS as readonly string[]).includes(value);
}

/** 表示名の上限。コードポイントで数える（絵文字や結合文字を含む名前でも、見た目と大きくずれない） */
export const DISPLAY_NAME_MAX_LENGTH = 30;

export type DisplayNameCheck =
  | { ok: true; value: string } // 前後の空白を除いた値
  | { ok: false; reason: 'empty' | 'too-long' };

/** 表示名を、前後の空白（String.prototype.trim）を除いて 1〜30 コードポイントか検査する (6.3, 6.5) */
export function checkDisplayName(raw: string): DisplayNameCheck {
  const value = raw.trim();
  const length = [...value].length;
  if (length === 0) return { ok: false, reason: 'empty' };
  if (length > DISPLAY_NAME_MAX_LENGTH) return { ok: false, reason: 'too-long' };
  return { ok: true, value };
}

/**
 * 先頭から上限までに切る（前後の空白を除いてから）。空なら null。
 * 切った末尾に空白が残るときは除き、結果が checkDisplayName を通る形にする
 */
export function truncateDisplayName(raw: string): string | null {
  const value = [...raw.trim()].slice(0, DISPLAY_NAME_MAX_LENGTH).join('').trimEnd();
  return value === '' ? null : value;
}

/** セッションの Cookie の名前（Better Auth の cookiePrefix 'menehune'。HTTPS では __Secure- が付く） */
export const SESSION_COOKIE_NAMES = ['menehune.session_token', '__Secure-menehune.session_token'] as const;
