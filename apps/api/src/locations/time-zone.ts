// 公開位置の時刻帯（design.md「TimeZoneLookup」）(6.3)。
// 規則：
//   - 国内は判定せずに Asia/Tokyo を返す。geo-tz は読まない
//   - 国外は geo-tz（既定の入口。1970 年以降で時刻の扱いが異なる時刻帯を区別するデータ）の最初の結果を返す。
//     陸から遠い海の上では geo-tz が経度から Etc/GMT±N を返すので、そのまま使う
//   - geo-tz は読み込んだ時点で索引（約 0.9 MB の JSON）を読むため、このファイルの読み込みでは geo-tz を読まない。
//     timeZoneAt は同期の口なので、国外の最初の呼び出しで createRequire により同期で読み込む（API の起動を遅らせない）。
//     区域の形は geo-tz が必要になったところだけ読み、そのまま手元に残す（geo-tz の既定のふるまい）
// データは timezone-boundary-builder（ODbL）。出典の表示は Web の側で行う
import { createRequire } from 'node:module';
import type { LatLon } from '@menehune/shared';
import type * as GeoTz from 'geo-tz';

/** 緯度と経度から時刻帯の候補を返す関数（geo-tz の find と同じ形） */
export type TimeZoneFinder = (latitude: number, longitude: number) => string[];

export interface TimeZoneLookup {
  /** 公開位置の時刻帯（IANA の名前）。domestic は区域の判定が国内かどうか */
  timeZoneAt(point: LatLon, domestic: boolean): string;
}

export interface TimeZoneLookupOptions {
  /** 時刻帯を引く関数を用意する。最初に必要になったときに 1 回だけ呼ぶ。既定は geo-tz を同期で読み込む */
  readonly loadFinder?: () => TimeZoneFinder;
}

/** 国内の公開位置の時刻帯 */
export const DOMESTIC_TIME_ZONE = 'Asia/Tokyo';

/** geo-tz をその場で同期で読み込み、find を返す */
function loadGeoTzFinder(): TimeZoneFinder {
  const require = createRequire(import.meta.url);
  const geoTz = require('geo-tz') as typeof GeoTz;
  return geoTz.find;
}

export function createTimeZoneLookup(options: TimeZoneLookupOptions = {}): TimeZoneLookup {
  const loadFinder = options.loadFinder ?? loadGeoTzFinder;
  let finder: TimeZoneFinder | undefined;

  return {
    timeZoneAt(point, domestic) {
      if (domestic) return DOMESTIC_TIME_ZONE;
      finder ??= loadFinder();
      const first = finder(point.latitude, point.longitude)[0];
      // geo-tz は海の上でも Etc/GMT±N を返すので、空は起きない前提。起きたらデータの不備として失敗させる
      if (first === undefined) throw new Error('time zone not found');
      return first;
    },
  };
}
