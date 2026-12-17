// JPL Horizons API から、星図（050）の位置の照合の fixture（fixtures/horizons/sky.json）を取る
// （050 の design.md「AstroSky」の Validation、要件 11.2）。手で実行するだけで、テストからは呼ばない。
// 照合のテスト（src/sky.horizons.test.ts）はこの fixture だけを読み、ネットワークに出ない。
//
// 取るもの：東京と南半球の 1 地点（シドニー）の、照合した年の範囲（VERIFIED_YEAR_RANGE）の 4 時刻について、
// 太陽、月、水星〜海王星の 9 天体の
// - 大気差なし（APPARENT='AIRLESS'）の視位置の方位と高度（QUANTITIES の 4）
// - 地表から見た J2000（ICRF）の astrometric な赤経と赤緯（QUANTITIES の 1。恒星の変換の行列の照合に使う）
// 時刻は TLIST にユリウス日（UT）で渡す。時刻の端数は 2 進で割り切れる値（45 分の倍数）にして、丸めの誤差を避ける。
// Horizons の地球の自転の予測（EOP）は取得日の数か月先までなので、時刻は取得日より前にする。
//
// サーバに負担をかけないよう、要求は 1 つずつ、間を REQUEST_INTERVAL_MS 空けて送る（GET だけ。全部で 18 件）。
//
// 使い方（コンテナの中で。Node 24 が型を除いて実行する）:
//   docker compose run --rm -w /workspace/packages/astro-core api node scripts/fetch-horizons-fixtures.ts
// 取り直したら、README.md の取得日を直し、pnpm test で照合のテストを通す。
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { PLANETS, TOKYO_OBSERVER, type BodyId } from '../src/contract.ts';
import { parseHorizonsResult, toJulianDay, type HorizonsFixture, type HorizonsSeries, type HorizonsSite } from './horizons-parse.ts';

const API_URL = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const REQUEST_INTERVAL_MS = 1500;
const FIXTURE_URL = new URL('../fixtures/horizons/sky.json', import.meta.url);

/** 照合の地点。東京は国立天文台の東京の地点、南半球はシドニー */
const SITES: readonly HorizonsSite[] = [
  { id: 'tokyo', latitude: TOKYO_OBSERVER.latitude, longitude: TOKYO_OBSERVER.longitude, heightMeters: 0 },
  { id: 'sydney', latitude: -33.8688, longitude: 151.2093, heightMeters: 0 },
];

/** 照合の時刻（VERIFIED_YEAR_RANGE の 2019〜2027 年の中で、季節と時刻を散らす） */
const TIMES: readonly string[] = ['2019-03-20T12:00:00Z', '2021-08-15T15:00:00Z', '2024-01-01T00:00:00Z', '2026-11-07T09:45:00Z'];

/** Horizons の天体の ID（主星の中心） */
const HORIZONS_ID: Readonly<Record<BodyId, string>> = {
  sun: '10',
  moon: '301',
  mercury: '199',
  venus: '299',
  mars: '499',
  jupiter: '599',
  saturn: '699',
  uranus: '799',
  neptune: '899',
};

/** 天体と地点と時刻のほかに付ける設定（fixture にも書く） */
const SETTINGS: Readonly<Record<string, string>> = {
  format: 'json',
  OBJ_DATA: "'NO'",
  MAKE_EPHEM: "'YES'",
  EPHEM_TYPE: "'OBSERVER'",
  CENTER: "'coord@399'",
  COORD_TYPE: "'GEODETIC'",
  TLIST_TYPE: "'JD'",
  TIME_TYPE: "'UT'",
  QUANTITIES: "'1,4'",
  APPARENT: "'AIRLESS'",
  ANG_FORMAT: "'DEG'",
  CSV_FORMAT: "'YES'",
  EXTRA_PREC: "'YES'",
};

let lastRequest = 0;

async function fetchSeries(site: HorizonsSite, body: BodyId): Promise<HorizonsSeries> {
  const wait = lastRequest + REQUEST_INTERVAL_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequest = Date.now();
  const params = new URLSearchParams({
    ...SETTINGS,
    COMMAND: `'${HORIZONS_ID[body]}'`,
    // 東経（度）、緯度（度）、標高（km）
    SITE_COORD: `'${site.longitude},${site.latitude},${site.heightMeters / 1000}'`,
    TLIST: TIMES.map((t) => `'${toJulianDay(new Date(t))}'`).join(' '),
  });
  // URLSearchParams は空白を + にするが、TLIST の区切りの空白は %20 で送る（値の中の + は %2B になっている）
  const query = params.toString().replace(/\+/g, '%20');
  const response = await fetch(`${API_URL}?${query}`, { headers: { 'User-Agent': 'menehune-horizons-fixtures (manual fixture import)' } });
  if (!response.ok) throw new Error(`Horizons ${body} at ${site.id}: HTTP ${response.status} ${await response.text()}`);
  const json = (await response.json()) as { result?: unknown; error?: unknown };
  if (typeof json.result !== 'string') throw new Error(`Horizons ${body} at ${site.id}: ${String(json.error ?? 'no result')}`);
  const rows = parseHorizonsResult(json.result);
  const got = rows.map((r) => r.at);
  if (got.join() !== TIMES.join()) throw new Error(`Horizons ${body} at ${site.id}: times ${got.join()} differ from ${TIMES.join()}`);
  return { site: site.id, body, rows };
}

async function main(): Promise<void> {
  const series: HorizonsSeries[] = [];
  for (const site of SITES) {
    for (const body of ['sun', 'moon', ...PLANETS] as const) {
      series.push(await fetchSeries(site, body));
      console.log(`fetched ${body} at ${site.id}`);
    }
  }
  const fixture: HorizonsFixture = {
    source: `NASA/JPL Horizons API (${API_URL})`,
    retrieved: new Date().toISOString().slice(0, 10),
    settings: SETTINGS,
    sites: SITES,
    times: TIMES,
    series,
  };
  mkdirSync(new URL('.', FIXTURE_URL), { recursive: true });
  writeFileSync(FIXTURE_URL, `${JSON.stringify(fixture, null, 2)}\n`);
  console.log(`wrote fixtures/horizons/sky.json (${series.length} series)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
