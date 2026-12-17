// JPL Horizons API の観測者の表（EPHEM_TYPE='OBSERVER'、QUANTITIES='1,4'、ANG_FORMAT='DEG'、CSV_FORMAT='YES'）を読む
// 純粋な関数と、照合の fixture（fixtures/horizons/sky.json）の型（050 の design.md「AstroSky」の Validation、要件 11.2）。
// 取得のスクリプト（fetch-horizons-fixtures.ts）が使い、照合のテスト（src/sky.horizons.test.ts）は fixture の型を使う

/** fixture の地点 */
export interface HorizonsSite {
  readonly id: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly heightMeters: number;
}

/** Horizons の表の 1 行（ある時刻のある天体） */
export interface HorizonsRow {
  /** UTC の ISO 8601（秒まで） */
  readonly at: string;
  /** 地表から見た J2000（ICRF）の astrometric な赤経と赤緯（度） */
  readonly raJ2000Deg: number;
  readonly decJ2000Deg: number;
  /** 大気差なし（AIRLESS）の視位置の方位（北が 0、東が 90）と高度（度） */
  readonly azimuthDeg: number;
  readonly altitudeDeg: number;
}

/** fixture の 1 件：地点と天体の組の、時刻ごとの値 */
export interface HorizonsSeries {
  readonly site: string;
  /** astro-core の BodyId */
  readonly body: string;
  readonly rows: readonly HorizonsRow[];
}

export interface HorizonsFixture {
  readonly source: string;
  /** 取得日（YYYY-MM-DD） */
  readonly retrieved: string;
  /** 要求に付けた設定（天体と地点と時刻のほか） */
  readonly settings: Readonly<Record<string, string>>;
  readonly sites: readonly HorizonsSite[];
  /** 要求した時刻（UTC の ISO 8601） */
  readonly times: readonly string[];
  readonly series: readonly HorizonsSeries[];
}

const MONTHS: Readonly<Record<string, string>> = {
  Jan: '01',
  Feb: '02',
  Mar: '03',
  Apr: '04',
  May: '05',
  Jun: '06',
  Jul: '07',
  Aug: '08',
  Sep: '09',
  Oct: '10',
  Nov: '11',
  Dec: '12',
};

/** Horizons の時刻（例 `2019-Mar-20 12:00:00.000`）を UTC の ISO 8601（秒まで）にする */
function toIso(text: string): string {
  const match = /^(\d{4})-([A-Z][a-z]{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(?:\.\d+)?$/.exec(text);
  const month = match ? MONTHS[match[2] ?? ''] : undefined;
  if (!match || month === undefined) throw new Error(`Horizons: unexpected time '${text}'`);
  return `${match[1]}-${month}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`;
}

function toNumber(text: string | undefined, name: string, line: string): number {
  const value = Number(text);
  if (text === undefined || text.trim() === '' || !Number.isFinite(value)) throw new Error(`Horizons: ${name} is not a number in '${line.trim()}'`);
  return value;
}

/**
 * Horizons の JSON の `result`（文字列）から、$$SOE と $$EOE の間の行を読む。
 * 列は「時刻, 太陽の印, 月の印, 赤経, 赤緯, 方位, 高度,」。表がなければ例外にする（Horizons のエラーの文を付ける）
 */
export function parseHorizonsResult(result: string): HorizonsRow[] {
  const start = result.indexOf('$$SOE');
  const end = result.indexOf('$$EOE');
  if (start === -1 || end === -1 || end < start) throw new Error(`Horizons: no ephemeris table in the result: ${result.slice(0, 500)}`);
  return result
    .slice(start + '$$SOE'.length, end)
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const fields = line.split(',').map((field) => field.trim());
      return {
        at: toIso(fields[0] ?? ''),
        raJ2000Deg: toNumber(fields[3], 'R.A.', line),
        decJ2000Deg: toNumber(fields[4], 'DEC', line),
        azimuthDeg: toNumber(fields[5], 'Azimuth', line),
        altitudeDeg: toNumber(fields[6], 'Elevation', line),
      };
    });
}

/** UTC の時刻を、Horizons の TLIST に渡すユリウス日（UT）の文字列にする */
export function toJulianDay(at: Date): string {
  const jd = at.getTime() / 86_400_000 + 2_440_587.5;
  return jd.toFixed(9).replace(/0+$/, '').replace(/\.$/, '.0');
}
