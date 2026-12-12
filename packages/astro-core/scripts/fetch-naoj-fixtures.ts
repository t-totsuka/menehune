// 国立天文台 暦計算室のページを取り込み、照合の fixture（fixtures/naoj/{year}.json）を書く
// （design.md「NaojVerification」、要件 10.1〜10.5）。手で実行するだけで、テストからは呼ばない。
//
// 取り込むページ（年ごと）:
// - 暦要項「朔弦望」     https://eco.mtk.nao.ac.jp/koyomi/yoko/{year}/rekiyou{yy}3.html（Shift_JIS。HTML は 2004 年からあるが、この fixture は 2019 年から）
// - 暦要項「二十四節気」 https://eco.mtk.nao.ac.jp/koyomi/yoko/{year}/rekiyou{yy}2.html（Shift_JIS）
// - 暦象年表「天象」     https://eco.mtk.nao.ac.jp/cgi-bin/koyomi/cande/phenomena_f.cgi に POST（EUC-JP）。
//   留の向きを決めるため、前後の年の天象も読む（fixture には書かない）
// - 東京の日の出入り・月の出入り https://eco.mtk.nao.ac.jp/koyomi/dni/{year}/s13MM.html、m13MM.html（EUC-JP）。
//   TOKYO_RISE_SET_FROM 年以降で、国立天文台が公開している年だけ（1 月のページがなければ飛ばす）
//
// 国立天文台のサーバに負担をかけないよう、要求は 1 つずつ、間を REQUEST_INTERVAL_MS 空けて送る。
//
// 使い方（コンテナの中で。Node 24 が型を除いて実行する）:
//   docker compose run --rm -w /workspace/packages/astro-core api node scripts/fetch-naoj-fixtures.ts [year ...]
// 年を省くと VERIFIED_YEAR_RANGE のすべての年を取り込む。
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { VERIFIED_YEAR_RANGE } from '../src/contract.ts';
import {
  decodeNaojPage,
  mergeTokyoRiseSet,
  parseDniMonth,
  parsePhenomenaRows,
  parseYokoMoonPhases,
  parseYokoSolsticesEquinoxes,
  toFixturePhenomena,
  validateFixtureYear,
  type NaojDniDay,
  type NaojFixtureYear,
  type NaojPhenomenonRow,
  type NaojSource,
} from './naoj-parse.ts';

const BASE = 'https://eco.mtk.nao.ac.jp';
const PHENOMENA_URL = `${BASE}/cgi-bin/koyomi/cande/phenomena_f.cgi`;
/** 東京の毎日の出没を fixture に入れる最初の年（要件 10.2 の照合は 2025〜2027 年のページで行う） */
const TOKYO_RISE_SET_FROM = 2025;
const REQUEST_INTERVAL_MS = 1000;
const FIXTURES_DIR = new URL('../fixtures/naoj/', import.meta.url);

/** 天象の CGI の設定：天体は月と水星〜海王星、現象は合・衝・内合・外合・留・最大離角と月の最北・最南・最近・最遠 */
const PHENOMENA_FORM: readonly [string, string][] = [
  ...['1', '2', '3', '4', '5', '6', '7', '8'].map((body): [string, string] => ['body', body]),
  ...['0', '2', '4', '5', '6', '7', '8', '23', '24', '34', '35'].map((phenom): [string, string] => ['phenom', phenom]),
  ['lst', '9'],
];

let lastRequest = 0;

/** 1 つずつ、間を空けて取る。404 は null */
async function fetchBytes(url: string, init?: RequestInit): Promise<Uint8Array | null> {
  const wait = lastRequest + REQUEST_INTERVAL_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequest = Date.now();
  const response = await fetch(url, { ...init, headers: { 'User-Agent': 'menehune-naoj-fixtures (manual fixture import)', ...init?.headers } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GET ${url}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function fetchPage(url: string, encoding: 'shift_jis' | 'euc-jp'): Promise<string> {
  const bytes = await fetchBytes(url);
  if (!bytes) throw new Error(`${url}: not found`);
  return decodeNaojPage(bytes, encoding);
}

const phenomenaCache = new Map<number, NaojPhenomenonRow[]>();

async function phenomenaRows(year: number): Promise<NaojPhenomenonRow[]> {
  const cached = phenomenaCache.get(year);
  if (cached) return cached;
  const form = new URLSearchParams([['year', String(year)], ...PHENOMENA_FORM]);
  const bytes = await fetchBytes(PHENOMENA_URL, { method: 'POST', body: form, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  if (!bytes) throw new Error(`${PHENOMENA_URL}: not found`);
  const rows = parsePhenomenaRows(decodeNaojPage(bytes, 'euc-jp'), year);
  phenomenaCache.set(year, rows);
  return rows;
}

/** 前後の年の天象（留の向きを決めるためだけ）。国立天文台が公開していない年は空 */
async function contextRows(year: number): Promise<NaojPhenomenonRow[]> {
  const rows: NaojPhenomenonRow[] = [];
  for (const other of [year - 1, year + 1]) {
    try {
      rows.push(...(await phenomenaRows(other)));
    } catch (error) {
      console.warn(`phenomena ${other}: skipped as context (${error instanceof Error ? error.message : String(error)})`);
    }
  }
  return rows;
}

async function tokyoRiseSet(year: number, sources: NaojSource[]): Promise<NaojFixtureYear['tokyoRiseSet']> {
  if (year < TOKYO_RISE_SET_FROM) return undefined;
  const sun: NaojDniDay[] = [];
  const moon: NaojDniDay[] = [];
  for (let month = 1; month <= 12; month += 1) {
    for (const [kind, list] of [['s', sun], ['m', moon]] as const) {
      const url = `${BASE}/koyomi/dni/${year}/${kind}13${String(month).padStart(2, '0')}.html`;
      const bytes = await fetchBytes(url);
      if (!bytes) {
        if (month === 1 && kind === 's') {
          console.warn(`rise/set ${year}: not published, skipped`);
          return undefined;
        }
        throw new Error(`${url}: not found`);
      }
      list.push(...parseDniMonth(decodeNaojPage(bytes, 'euc-jp'), year, month));
      sources.push({ section: 'dni-tokyo', url, fetchedAt: new Date().toISOString() });
    }
  }
  return mergeTokyoRiseSet(sun, moon);
}

async function fetchYear(year: number): Promise<NaojFixtureYear> {
  const yy = String(year % 100).padStart(2, '0');
  const sources: NaojSource[] = [];

  const phasesUrl = `${BASE}/koyomi/yoko/${year}/rekiyou${yy}3.html`;
  const moonPhases = parseYokoMoonPhases(await fetchPage(phasesUrl, 'shift_jis'), year);
  sources.push({ section: 'yoko-phases', url: phasesUrl, fetchedAt: new Date().toISOString() });

  const sekkiUrl = `${BASE}/koyomi/yoko/${year}/rekiyou${yy}2.html`;
  const solsticesEquinoxes = parseYokoSolsticesEquinoxes(await fetchPage(sekkiUrl, 'shift_jis'), year);
  sources.push({ section: 'yoko-sekki', url: sekkiUrl, fetchedAt: new Date().toISOString() });

  const rows = await phenomenaRows(year);
  sources.push({ section: 'phenomena', url: `${PHENOMENA_URL}?year=${year}`, fetchedAt: new Date().toISOString() });
  const phenomena = toFixturePhenomena(rows, await contextRows(year));

  const riseSet = await tokyoRiseSet(year, sources);
  return { year, sources, moonPhases, solsticesEquinoxes, phenomena, ...(riseSet ? { tokyoRiseSet: riseSet } : {}) };
}

async function main(argv: readonly string[]): Promise<void> {
  const years = argv.length > 0 ? argv.map(Number) : Array.from({ length: VERIFIED_YEAR_RANGE.to - VERIFIED_YEAR_RANGE.from + 1 }, (_, i) => VERIFIED_YEAR_RANGE.from + i);
  for (const year of years) {
    if (!Number.isInteger(year) || year < 2019) throw new Error(`year must be 2019 or later (fixture の範囲), got ${String(year)}`);
  }
  for (const year of years) {
    const fixture = await fetchYear(year);
    const problems = validateFixtureYear(fixture, year);
    if (problems.length > 0) throw new Error(`fixture ${year} is invalid:\n${problems.join('\n')}`);
    const file = new URL(`${year}.json`, FIXTURES_DIR);
    writeFileSync(file, `${JSON.stringify(fixture, null, 2)}\n`);
    console.log(
      `${fileURLToPath(file)}: ${fixture.moonPhases.length} phases, ${fixture.solsticesEquinoxes.length} solstices/equinoxes, ${fixture.phenomena.length} phenomena, ${fixture.tokyoRiseSet?.length ?? 0} rise/set days`,
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
