// 日付の文字列の計算（design.md「CalendarDate」）(5.3, 7.3)。
// YYYY-MM-DD の文字列だけを扱い、Date は内部で UTC としてだけ使う（ローカル時刻のメソッドを使わず、
// 実行環境のタイムゾーンに頼らない）。瞬間から日本時間の日付と時への変換はここだけに置く。
// 引数は呼び出し側が確かめた実在の日付と ISO の時刻であることを前提にする（対象期間は 1900〜2100 年）
// 天文現象（節気・候・雑節の瞬間、朔、月の相）の日と時は、030 の天文現象の窓口と同じく瞬間を分に丸めてから求める
// （eventDateOf、eventHourOf。暦の相の日と 030 の現象の日をそろえる）
import { roundToMinute } from '@menehune/astro-core';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** 日本時間（UTC+9。夏時間は対象期間の暦では扱わない） */
const JST_OFFSET_MS = 9 * HOUR_MS;
/** 1970-01-01 の日の干支の番号（甲子が 0。1970-01-01 は辛巳） */
const EPOCH_SEXAGENARY_INDEX = 17;

/** YYYY-MM-DD を UTC の 0 時の時刻の値にする */
function toUtcMillis(date: string): number {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  return Date.UTC(year, month - 1, day);
}

/** UTC の時刻の値を、その UTC の日の YYYY-MM-DD にする */
function fromUtcMillis(millis: number): string {
  const value = new Date(millis);
  const year = String(value.getUTCFullYear()).padStart(4, '0');
  const month = String(value.getUTCMonth() + 1).padStart(2, '0');
  const day = String(value.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 1970-01-01 からの日数 */
function epochDay(date: string): number {
  return Math.round(toUtcMillis(date) / DAY_MS);
}

/** 日付に日数を足す（負なら引く） */
export function addDays(date: string, days: number): string {
  return fromUtcMillis(toUtcMillis(date) + days * DAY_MS);
}

/** from から to までの日数（to が前なら負） */
export function daysBetween(from: string, to: string): number {
  return epochDay(to) - epochDay(from);
}

/** 曜日（0 が日曜、6 が土曜） */
export function weekdayOf(date: string): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  // 1970-01-01 は木曜（4）
  return (((epochDay(date) + 4) % 7) + 7) % 7 as 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

/** 日の干支の番号（0〜59。0 が甲子。十干は index % 10 で、戊は 4）(5.3) */
export function sexagenaryDayIndex(date: string): number {
  return (((epochDay(date) + EPOCH_SEXAGENARY_INDEX) % 60) + 60) % 60;
}

/** 1 年の全日（1 月 1 日から 12 月 31 日まで昇順） */
export function datesOfYear(year: number): readonly string[] {
  const first = `${String(year).padStart(4, '0')}-01-01`;
  const count = daysBetween(first, `${String(year + 1).padStart(4, '0')}-01-01`);
  return Array.from({ length: count }, (_, i) => addDays(first, i));
}

/** ある瞬間（ISO の時刻）を含む日本時間の日付 */
export function jstDateOf(iso: string): string {
  return fromUtcMillis(Date.parse(iso) + JST_OFFSET_MS);
}

/** ある瞬間（ISO の時刻）の日本時間の時（0〜23） */
export function jstHourOf(iso: string): number {
  return new Date(Date.parse(iso) + JST_OFFSET_MS).getUTCHours();
}

/** 天文現象の瞬間を分に丸めた時刻（030 の roundToMinute と同じ規則）の ISO */
function roundedIso(iso: string): string {
  return roundToMinute(new Date(iso)).toISOString();
}

/** 天文現象の日：瞬間を分に丸めた時刻を含む日本時間の日付（030 の現象の日と同じ規則） */
export function eventDateOf(iso: string): string {
  return jstDateOf(roundedIso(iso));
}

/** 天文現象の時：瞬間を分に丸めた時刻の日本時間の時（社日の午前・午後の判定に使う）(5.3) */
export function eventHourOf(iso: string): number {
  return jstHourOf(roundedIso(iso));
}
