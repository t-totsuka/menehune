// 47 地点のプリセット（design.md「Presets」）(1.1, 3.2)。都道府県庁の庁舎の緯度経度（世界測地系、度）。
// 出典：国土地理院「地理院地図」（https://maps.gsi.go.jp/）を加工して作成。
// 国土地理院が公表していた都道府県庁の経緯度の値を、2026-12-13 に地理院地図（逆ジオコーダ）で照らし、
// 47 地点すべてが該当する都道府県の庁舎の町丁（例：13 は新宿区西新宿二丁目）に入ることを確かめた。
// 小数 4 桁（約 10 m）に丸めた値。名前は辞書の `place.capital.{code}`。
// 東京（13）は都庁の地点で、astro-core の TOKYO_OBSERVER（030 の出没の基準）とは別の値。星図では使わない

/** JIS の都道府県コード（01〜47） */
export type PrefectureCode =
  '01' | '02' | '03' | '04' | '05' | '06' | '07' | '08' | '09' | '10' | '11' | '12' | '13' | '14' | '15' | '16' | '17' | '18' | '19' | '20' | '21' | '22' | '23' | '24' | '25' | '26' | '27' | '28' | '29' | '30' | '31' | '32' | '33' | '34' | '35' | '36' | '37' | '38' | '39' | '40' | '41' | '42' | '43' | '44' | '45' | '46' | '47';

export interface PrefectureCapital {
  readonly code: PrefectureCode;
  /** 北緯（度） */
  readonly latitude: number;
  /** 東経（度） */
  readonly longitude: number;
}

/** コードの昇順 */
export const PREFECTURE_CAPITALS: readonly PrefectureCapital[] = Object.freeze(
  (
    [
      { code: '01', latitude: 43.0642, longitude: 141.3469 },
      { code: '02', latitude: 40.8244, longitude: 140.74 },
      { code: '03', latitude: 39.7036, longitude: 141.1527 },
      { code: '04', latitude: 38.2689, longitude: 140.8721 },
      { code: '05', latitude: 39.7186, longitude: 140.1024 },
      { code: '06', latitude: 38.2404, longitude: 140.3633 },
      { code: '07', latitude: 37.75, longitude: 140.4678 },
      { code: '08', latitude: 36.3418, longitude: 140.4468 },
      { code: '09', latitude: 36.5657, longitude: 139.8836 },
      { code: '10', latitude: 36.3911, longitude: 139.0608 },
      { code: '11', latitude: 35.857, longitude: 139.6489 },
      { code: '12', latitude: 35.6047, longitude: 140.1233 },
      { code: '13', latitude: 35.6895, longitude: 139.6917 },
      { code: '14', latitude: 35.4478, longitude: 139.6425 },
      { code: '15', latitude: 37.9026, longitude: 139.0236 },
      { code: '16', latitude: 36.6953, longitude: 137.2113 },
      { code: '17', latitude: 36.5947, longitude: 136.6256 },
      { code: '18', latitude: 36.0652, longitude: 136.2216 },
      { code: '19', latitude: 35.6642, longitude: 138.5684 },
      { code: '20', latitude: 36.6513, longitude: 138.181 },
      { code: '21', latitude: 35.3912, longitude: 136.7223 },
      { code: '22', latitude: 34.9769, longitude: 138.3831 },
      { code: '23', latitude: 35.1802, longitude: 136.9066 },
      { code: '24', latitude: 34.7303, longitude: 136.5086 },
      { code: '25', latitude: 35.0045, longitude: 135.8686 },
      { code: '26', latitude: 35.0214, longitude: 135.7556 },
      { code: '27', latitude: 34.6863, longitude: 135.52 },
      { code: '28', latitude: 34.6913, longitude: 135.183 },
      { code: '29', latitude: 34.6851, longitude: 135.8329 },
      { code: '30', latitude: 34.226, longitude: 135.1675 },
      { code: '31', latitude: 35.5039, longitude: 134.2377 },
      { code: '32', latitude: 35.4723, longitude: 133.0505 },
      { code: '33', latitude: 34.6617, longitude: 133.935 },
      { code: '34', latitude: 34.3966, longitude: 132.4596 },
      { code: '35', latitude: 34.1859, longitude: 131.4714 },
      { code: '36', latitude: 34.0657, longitude: 134.5593 },
      { code: '37', latitude: 34.3401, longitude: 134.0434 },
      { code: '38', latitude: 33.8416, longitude: 132.7657 },
      { code: '39', latitude: 33.5597, longitude: 133.5311 },
      { code: '40', latitude: 33.6064, longitude: 130.4181 },
      { code: '41', latitude: 33.2494, longitude: 130.2988 },
      { code: '42', latitude: 32.7448, longitude: 129.8737 },
      { code: '43', latitude: 32.7898, longitude: 130.7417 },
      { code: '44', latitude: 33.2382, longitude: 131.6126 },
      { code: '45', latitude: 31.9111, longitude: 131.4239 },
      { code: '46', latitude: 31.5602, longitude: 130.5581 },
      { code: '47', latitude: 26.2124, longitude: 127.6809 },
    ] as const satisfies readonly PrefectureCapital[]
  ).map((p) => Object.freeze(p)),
);

/** 01〜47 の順 */
export const PREFECTURE_CODES: readonly PrefectureCode[] = Object.freeze(PREFECTURE_CAPITALS.map((p) => p.code));

/** 初期の地点（東京都庁）のコード (1.1) */
export const TOKYO_PRESET_CODE: PrefectureCode = '13';

/** コードのプリセット。知らないコードなら undefined */
export function prefectureCapital(code: string): PrefectureCapital | undefined {
  return PREFECTURE_CAPITALS.find((p) => p.code === code);
}
