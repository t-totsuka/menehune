// 国立天文台の暦要項と内閣府の「国民の祝日」を取り込み、照合の fixture を書く
// （design.md「AlmanacVerification」、要件 11.1〜11.5）。手で実行するだけで、テストからは呼ばない。
//
// 取り込むもの:
// - 暦要項「国民の祝日」           https://eco.mtk.nao.ac.jp/koyomi/yoko/{year}/rekiyou{yy}1.html（Shift_JIS）
// - 暦要項「二十四節気および雑節」 https://eco.mtk.nao.ac.jp/koyomi/yoko/{year}/rekiyou{yy}2.html（Shift_JIS）
// - 暦要項「朔弦望」               https://eco.mtk.nao.ac.jp/koyomi/yoko/{year}/rekiyou{yy}3.html（Shift_JIS）
//   → fixtures/yoko/{year}.json（ALMANAC_VERIFIED_YEAR_RANGE の年。暦要項の HTML は 2004 年から）
// - 内閣府「国民の祝日」の CSV     https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv（Shift_JIS）
//   → fixtures/cao-holidays.json
//
// 正午月齢の標本（moon-age-samples.json）と 2033 年問題の月の並び（lunar-2033.json）は、PDF と暦Wiki の表を
// 書き写したもので、このスクリプトは扱わない（fixtures/README.md を参照）。
//
// サーバに負担をかけないよう、要求は 1 つずつ、間を REQUEST_INTERVAL_MS 空けて送る（GET だけ）。
//
// 使い方（Node 24 が型を除いて実行する。依存のパッケージは使わない）:
//   node packages/almanac-core/scripts/fetch-fixtures.ts            # 暦要項のすべての年と内閣府の CSV
//   node packages/almanac-core/scripts/fetch-fixtures.ts 2026 2027  # 暦要項の指定の年だけ
//   node packages/almanac-core/scripts/fetch-fixtures.ts cao        # 内閣府の CSV だけ
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { ALMANAC_VERIFIED_YEAR_RANGE } from '../src/contract.ts';
import {
  decodeShiftJis,
  parseCaoHolidaysCsv,
  parseYokoHolidays,
  parseYokoNewMoons,
  parseYokoSekkiZassetsu,
  validateCaoFixture,
  validateYokoFixtureYear,
  type CaoFixture,
  type YokoFixtureYear,
  type YokoSection,
  type YokoSource,
} from './yoko-parse.ts';

const YOKO_BASE = 'https://eco.mtk.nao.ac.jp/koyomi/yoko';
const CAO_CSV_URL = 'https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv';
/** 暦要項の HTML がある最初の年（2001〜2003 年は 404。それより前は PDF だけ） */
const YOKO_HTML_FROM = 2004;
const REQUEST_INTERVAL_MS = 1500;
const FIXTURES_DIR = new URL('../fixtures/', import.meta.url);

let lastRequest = 0;

/** 1 つずつ、間を空けて GET する */
async function fetchBytes(url: string): Promise<Uint8Array> {
  const wait = lastRequest + REQUEST_INTERVAL_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequest = Date.now();
  const response = await fetch(url, { headers: { 'User-Agent': 'menehune-almanac-fixtures (manual fixture import)' } });
  if (!response.ok) throw new Error(`GET ${url}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function writeJson(file: URL, value: unknown): void {
  mkdirSync(new URL('./', file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

async function fetchYokoYear(year: number): Promise<YokoFixtureYear> {
  const yy = String(year % 100).padStart(2, '0');
  const sources: YokoSource[] = [];
  const page = async (n: 1 | 2 | 3, section: YokoSection): Promise<string> => {
    const url = `${YOKO_BASE}/${year}/rekiyou${yy}${n}.html`;
    const html = decodeShiftJis(await fetchBytes(url));
    sources.push({ section, url, fetchedAt: new Date().toISOString() });
    return html;
  };
  const holidays = parseYokoHolidays(await page(1, 'yoko-holidays'), year);
  const { sekki, zassetsu } = parseYokoSekkiZassetsu(await page(2, 'yoko-sekki'), year);
  const newMoons = parseYokoNewMoons(await page(3, 'yoko-phases'), year);
  return { year, sources, sekki, zassetsu, newMoons, holidays: holidays.holidays, notedHolidays: holidays.notedHolidays, holidayNotes: holidays.notes };
}

async function fetchCao(): Promise<CaoFixture> {
  const holidays = parseCaoHolidaysCsv(decodeShiftJis(await fetchBytes(CAO_CSV_URL)));
  const years = holidays.map((holiday) => Number(holiday.date.slice(0, 4)));
  return { source: { url: CAO_CSV_URL, fetchedAt: new Date().toISOString() }, from: Math.min(...years), to: Math.max(...years), holidays };
}

async function main(argv: readonly string[]): Promise<void> {
  const withCao = argv.length === 0 || argv.includes('cao');
  const yearArgs = argv.filter((arg) => arg !== 'cao');
  const years =
    argv.length === 0
      ? Array.from({ length: ALMANAC_VERIFIED_YEAR_RANGE.to - ALMANAC_VERIFIED_YEAR_RANGE.from + 1 }, (_, i) => ALMANAC_VERIFIED_YEAR_RANGE.from + i)
      : yearArgs.map(Number);
  for (const year of years) {
    if (!Number.isInteger(year) || year < YOKO_HTML_FROM) throw new Error(`year must be ${YOKO_HTML_FROM} or later (暦要項 HTML), got ${String(year)}`);
  }

  for (const year of years) {
    const fixture = await fetchYokoYear(year);
    const problems = validateYokoFixtureYear(fixture, year);
    if (problems.length > 0) throw new Error(`fixture ${year} is invalid:\n${problems.join('\n')}`);
    const file = new URL(`yoko/${year}.json`, FIXTURES_DIR);
    writeJson(file, fixture);
    console.log(
      `${fileURLToPath(file)}: ${fixture.sekki.length} sekki, ${fixture.zassetsu.length} zassetsu, ${fixture.newMoons.length} new moons, ` +
        `${fixture.holidays.length} holidays + ${fixture.notedHolidays.length} noted`,
    );
  }

  if (withCao) {
    const fixture = await fetchCao();
    const problems = validateCaoFixture(fixture);
    if (problems.length > 0) throw new Error(`CAO fixture is invalid:\n${problems.join('\n')}`);
    const file = new URL('cao-holidays.json', FIXTURES_DIR);
    writeJson(file, fixture);
    console.log(`${fileURLToPath(file)}: ${fixture.holidays.length} rows, ${fixture.from}-${fixture.to}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
