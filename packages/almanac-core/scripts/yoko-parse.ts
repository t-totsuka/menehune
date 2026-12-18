// 国立天文台の暦要項と内閣府の「国民の祝日」の CSV の解析（design.md「AlmanacVerification」、要件 11.1〜11.5、11.7）。
// 純粋な関数だけを置く。ページの取り込みは fetch-fixtures.ts が行い、ここはネットワークに出ない。
// 単体テストは fixtures/yoko/snippets/ の保存したページの断片で行う（yoko-parse.test.ts）。
//
// 時刻はすべて日本時間（中央標準時、UT+9h）の 'YYYY-MM-DDTHH:mm'、日付は 'YYYY-MM-DD'。国立天文台の表記のまま持つ。
// astro-core の scripts/naoj-parse.ts も同じ暦要項の朔弦望と二十四節気を読むが、パッケージの境界を越えて
// import しない（almanac-core は astro-core の公開の入口だけに依存する）ので、ここで改めて読む。
import { daysBetween } from '../src/calendar-date.ts';
import { SEKKI_IDS, type HolidayId, type SekkiId, type ZassetsuId } from '../src/contract.ts';

export type YokoSection = 'yoko-holidays' | 'yoko-sekki' | 'yoko-phases';

export interface YokoSource {
  readonly section: YokoSection;
  readonly url: string;
  /** 取り込んだ時刻（UTC の ISO 8601） */
  readonly fetchedAt: string;
}

export interface YokoSekki {
  readonly id: SekkiId;
  /** 太陽黄経（度） */
  readonly longitude: number;
  readonly jst: string;
}

export interface YokoZassetsu {
  readonly id: ZassetsuId;
  readonly date: string;
  /** 黄経で決まる雑節（土用の入り、入梅、半夏生）だけ時刻がある。ほかは null */
  readonly jst: string | null;
}

export interface YokoNewMoon {
  readonly jst: string;
}

export interface YokoHoliday {
  readonly date: string;
  /** 暦要項の表の名称のまま */
  readonly name: string;
  readonly id: HolidayId;
}

/** fixtures/yoko/{year}.json の形 */
export interface YokoFixtureYear {
  readonly year: number;
  readonly sources: readonly YokoSource[];
  /** 二十四節気（24 個、時刻の順） */
  readonly sekki: readonly YokoSekki[];
  /** 暦要項にある雑節（11 個、日付の順）。社日と二百二十日は暦要項にない */
  readonly zassetsu: readonly YokoZassetsu[];
  /** 朔（時刻の順） */
  readonly newMoons: readonly YokoNewMoon[];
  /** 「国民の祝日」の表の祝日（日付の順） */
  readonly holidays: readonly YokoHoliday[];
  /** 注記の文章で「休日」とされる日（振替休日、国民の休日、2019 年の法律による休日。日付の順） */
  readonly notedHolidays: readonly string[];
  /** 休日を述べる注記の文（そのまま。照合では使わず、取り込みの確かめのために残す） */
  readonly holidayNotes: readonly string[];
}

export interface CaoHoliday {
  readonly date: string;
  /** 内閣府の CSV の名称のまま（振替休日と国民の休日は「休日」、2019 年の 2 日は「休日（祝日扱い）」） */
  readonly name: string;
}

/** fixtures/cao-holidays.json の形 */
export interface CaoFixture {
  readonly source: { readonly url: string; readonly fetchedAt: string };
  readonly from: number;
  readonly to: number;
  readonly holidays: readonly CaoHoliday[];
}

/** 暦要項に載る雑節（社日と二百二十日を除く 11 個） */
export const YOKO_ZASSETSU_IDS: readonly ZassetsuId[] = Object.freeze([
  'setsubun',
  'higan-spring',
  'higan-autumn',
  'hachijuhachiya',
  'nyubai',
  'hangesho',
  'doyo-spring',
  'doyo-summer',
  'doyo-autumn',
  'doyo-winter',
  'nihyakutoka',
] as const);

// --- 文字コード ---

/**
 * Shift_JIS のバイト列を文字列にする（暦要項のページと内閣府の CSV）。
 * Node の TextDecoder（ICU つき）を使い、読めないバイトがあれば推測せずに失敗する
 */
export function decodeShiftJis(bytes: Uint8Array): string {
  return new TextDecoder('shift_jis', { fatal: true }).decode(bytes);
}

// --- HTML の小さな道具 ---

function rowsOf(html: string): string[] {
  return html.match(/<tr[\s>][\s\S]*?<\/tr>/g) ?? [];
}

/** 行の <td> の中身（タグを残した生の HTML） */
function cellsOf(row: string): string[] {
  return [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((match) => match[1] ?? '');
}

function text(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const pad2 = (value: number): string => String(value).padStart(2, '0');

/** 実在の日付なら YYYY-MM-DD、そうでなければ例外 */
function isoDate(year: number, month: number, day: number): string {
  const value = new Date(Date.UTC(year, month - 1, day));
  if (value.getUTCFullYear() !== year || value.getUTCMonth() !== month - 1 || value.getUTCDate() !== day) {
    throw new Error(`invalid date: ${year}-${month}-${day}`);
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** 'M月DD日'（暦要項の表記） */
function yokoDate(year: number, cell: string): string {
  const match = /^(\d{1,2})月\s*(\d{1,2})日$/.exec(text(cell));
  if (!match) throw new Error(`unexpected 暦要項 date: "${text(cell)}"`);
  return isoDate(year, Number(match[1]), Number(match[2]));
}

/** 'M月DD日' と 'H時MM分'（暦要項の表記） */
function yokoTime(year: number, dateCell: string, timeCell: string): string {
  const time = /^(\d{1,2})時(\d{1,2})分$/.exec(text(timeCell));
  if (!time || Number(time[1]) > 23 || Number(time[2]) > 59) throw new Error(`unexpected 暦要項 time: "${text(timeCell)}"`);
  return `${yokoDate(year, dateCell)}T${pad2(Number(time[1]))}:${pad2(Number(time[2]))}`;
}

/** 暦要項のページの題（例「平成16年(2004)暦要項 国民の祝日 - 国立天文台暦計算室」）の年と項が合うか */
function assertYokoPage(html: string, year: number, title: string): void {
  const match = /<title>[^<]*\((\d{4})\)暦要項\s*([^<]*?)\s*-\s*国立天文台/.exec(html);
  if (!match || Number(match[1]) !== year || match[2] !== title) {
    throw new Error(`expected 暦要項 ${title} of ${year}, got "${match?.[0] ?? 'no title'}"`);
  }
}

// --- 暦要項：国民の祝日（11.4） ---

const HOLIDAY_NAMES: Readonly<Record<string, HolidayId>> = {
  元日: 'ganjitsu',
  成人の日: 'seijin-no-hi',
  建国記念の日: 'kenkoku-kinen-no-hi',
  天皇誕生日: 'tenno-tanjobi',
  春分の日: 'shunbun-no-hi',
  昭和の日: 'showa-no-hi',
  憲法記念日: 'kenpo-kinenbi',
  みどりの日: 'midori-no-hi',
  こどもの日: 'kodomo-no-hi',
  海の日: 'umi-no-hi',
  山の日: 'yama-no-hi',
  敬老の日: 'keiro-no-hi',
  秋分の日: 'shubun-no-hi',
  体育の日: 'taiiku-no-hi',
  スポーツの日: 'sports-no-hi',
  文化の日: 'bunka-no-hi',
  勤労感謝の日: 'kinro-kansha-no-hi',
};

/** 年を前に持たない「M月D日」（「平成30年12月14日」のような法律の日付は読まない）と「翌D日」 */
const NOTE_DATE = /(?<![年\d])(\d{1,2})月\s*(\d{1,2})日|翌(\d{1,2})日/g;

/**
 * 暦要項「国民の祝日」（https://eco.mtk.nao.ac.jp/koyomi/yoko/{year}/rekiyou{yy}1.html）。
 * 表の祝日（名称と月日）と、表のあとの注記で「休日」とされる日を読む。注記は文章なので、
 * 「休日」と「なる」を含む文の日付のうち、表の祝日でないものを休日とする（「翌9日」は直前の月の日）。
 * 休日の種類（振替休日、国民の休日など）は注記に書かれないので、日付だけを持つ
 */
export function parseYokoHolidays(html: string, year: number): { holidays: YokoHoliday[]; notedHolidays: string[]; notes: string[] } {
  assertYokoPage(html, year, '国民の祝日');
  const tables = html.match(/<table[^>]*\ssummary="国民の祝日"[^>]*>[\s\S]*?<\/table>/g) ?? [];
  if (tables.length === 0) throw new Error(`no 国民の祝日 table for ${year}`);

  const holidays: YokoHoliday[] = [];
  for (const row of tables.flatMap(rowsOf)) {
    const cells = cellsOf(row);
    if (cells.length === 0) continue; // 見出しの行
    const [nameCell = '', dateCell = ''] = cells;
    if (cells.length !== 2) throw new Error(`unexpected 国民の祝日 row: ${text(row)}`);
    const name = text(nameCell);
    if (name === '' && text(dateCell) === '') continue; // 表の高さをそろえる空の行
    const id = HOLIDAY_NAMES[name];
    if (!id) throw new Error(`unknown holiday name in ${year}: "${name}"`);
    holidays.push({ date: yokoDate(year, dateCell), name, id });
  }
  holidays.sort((a, b) => a.date.localeCompare(b.date));

  // 注記：最後の祝日の表から「日曜表」の見出しまで
  const lastTable = tables.at(-1) ?? '';
  const afterTables = html.slice(html.lastIndexOf(lastTable) + lastTable.length);
  const end = afterTables.search(/<h2>\s*日曜表/);
  if (end < 0) throw new Error(`no 日曜表 heading after the 国民の祝日 table of ${year}`);
  const sentences = text(afterTables.slice(0, end))
    .split('。')
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== '');

  const tableDates = new Set(holidays.map((holiday) => holiday.date));
  const noted = new Set<string>();
  const notes: string[] = [];
  for (const sentence of sentences) {
    if (!/休日/.test(sentence) || !/(?:に|と)なる$/.test(sentence)) continue;
    notes.push(`${sentence}。`);
    let month = 0;
    let found = 0;
    for (const match of sentence.matchAll(NOTE_DATE)) {
      if (match[3] !== undefined) {
        if (month === 0) throw new Error(`「翌${match[3]}日」 without a month in: ${sentence}`);
        const date = isoDate(year, month, Number(match[3]));
        if (!tableDates.has(date)) noted.add(date);
      } else {
        month = Number(match[1]);
        const date = isoDate(year, month, Number(match[2]));
        if (!tableDates.has(date)) noted.add(date);
      }
      found += 1;
    }
    if (found === 0) throw new Error(`no date in the 休日 note of ${year}: ${sentence}`);
  }
  return { holidays, notedHolidays: [...noted].sort(), notes };
}

// --- 暦要項：二十四節気および雑節（11.1、11.2） ---

const SEKKI_NAMES: Readonly<Record<string, SekkiId>> = {
  立春: 'risshun',
  雨水: 'usui',
  啓蟄: 'keichitsu',
  春分: 'shunbun',
  清明: 'seimei',
  穀雨: 'kokuu',
  立夏: 'rikka',
  小満: 'shoman',
  芒種: 'boshu',
  夏至: 'geshi',
  小暑: 'shousho',
  大暑: 'taisho',
  立秋: 'risshu',
  処暑: 'shosho',
  白露: 'hakuro',
  秋分: 'shubun',
  寒露: 'kanro',
  霜降: 'soko',
  立冬: 'ritto',
  小雪: 'shosetsu',
  大雪: 'taisetsu',
  冬至: 'toji',
  小寒: 'shokan',
  大寒: 'daikan',
};

/** 節気の太陽黄経（立春 315° から 15° ごと） */
function sekkiLongitude(id: SekkiId): number {
  return (315 + 15 * SEKKI_IDS.indexOf(id)) % 360;
}

/** 土用の入りの黄経と季節（冬の土用は 1 月の 297°） */
const DOYO_LONGITUDES: Readonly<Record<string, ZassetsuId>> = { '297': 'doyo-winter', '27': 'doyo-spring', '117': 'doyo-summer', '207': 'doyo-autumn' };
/** 黄経で決まる雑節の黄経（暦要項の表と照らす） */
const ZASSETSU_LONGITUDES: Readonly<Partial<Record<ZassetsuId, number>>> = { nyubai: 80, hangesho: 100 };

function longitudeOf(cell: string): number | null {
  const value = text(cell);
  if (value === '') return null;
  const match = /^(\d{1,3})度$/.exec(value);
  if (!match) throw new Error(`unexpected longitude: "${value}"`);
  return Number(match[1]);
}

/** 暦要項「二十四節気および雑節」（rekiyou{yy}2.html） */
export function parseYokoSekkiZassetsu(html: string, year: number): { sekki: YokoSekki[]; zassetsu: YokoZassetsu[] } {
  assertYokoPage(html, year, '二十四節気および雑節');
  const sekki: YokoSekki[] = [];
  const zassetsu: YokoZassetsu[] = [];
  for (const row of rowsOf(html)) {
    const cells = cellsOf(row);
    if (cells.length !== 4) continue; // 見出しと区切りの行
    const [nameCell = '', longitudeCell = '', dateCell = '', timeCell = ''] = cells;
    const name = text(nameCell);
    const longitude = longitudeOf(longitudeCell);
    const sekkiId = SEKKI_NAMES[name];
    if (sekkiId) {
      if (longitude !== sekkiLongitude(sekkiId)) throw new Error(`unexpected longitude of ${name} in ${year}: ${String(longitude)}`);
      sekki.push({ id: sekkiId, longitude, jst: yokoTime(year, dateCell, timeCell) });
      continue;
    }
    const date = yokoDate(year, dateCell);
    let id: ZassetsuId;
    if (name === '土用') {
      const doyo = DOYO_LONGITUDES[String(longitude)];
      if (!doyo) throw new Error(`unexpected longitude of 土用 in ${year}: ${String(longitude)}`);
      id = doyo;
    } else if (name === '彼岸') {
      const month = Number(date.slice(5, 7));
      if (month !== 3 && month !== 9) throw new Error(`unexpected 彼岸 in ${year}: ${date}`);
      id = month === 3 ? 'higan-spring' : 'higan-autumn';
    } else {
      const named: Readonly<Record<string, ZassetsuId>> = { 節分: 'setsubun', 八十八夜: 'hachijuhachiya', 入梅: 'nyubai', 半夏生: 'hangesho', 二百十日: 'nihyakutoka' };
      const found = named[name];
      if (!found) throw new Error(`unknown 二十四節気および雑節 row in ${year}: ${text(row)}`);
      id = found;
      const expected = ZASSETSU_LONGITUDES[id] ?? null;
      if (longitude !== expected) throw new Error(`unexpected longitude of ${name} in ${year}: ${String(longitude)}`);
    }
    zassetsu.push({ id, date, jst: longitude === null ? null : yokoTime(year, dateCell, timeCell) });
  }
  sekki.sort((a, b) => a.jst.localeCompare(b.jst));
  zassetsu.sort((a, b) => a.date.localeCompare(b.date));
  return { sekki, zassetsu };
}

// --- 暦要項：朔弦望（11.3、11.5） ---

const PHASE_NAMES = new Set(['朔', '上弦', '望', '下弦']);

/** 暦要項「朔弦望」（rekiyou{yy}3.html）から朔だけを取る。ほかの相の行も名前を確かめる */
export function parseYokoNewMoons(html: string, year: number): YokoNewMoon[] {
  assertYokoPage(html, year, '朔弦望');
  const newMoons: YokoNewMoon[] = [];
  for (const row of rowsOf(html)) {
    const cells = cellsOf(row);
    if (cells.length !== 3) continue;
    const [phaseCell = '', dateCell = '', timeCell = ''] = cells;
    const phase = text(phaseCell);
    if (!PHASE_NAMES.has(phase)) throw new Error(`unexpected 朔弦望 row in ${year}: ${text(row)}`);
    if (phase === '朔') newMoons.push({ jst: yokoTime(year, dateCell, timeCell) });
  }
  return newMoons.sort((a, b) => a.jst.localeCompare(b.jst));
}

// --- 内閣府「国民の祝日」の CSV（11.4） ---

const CAO_HEADER = '国民の祝日・休日月日,国民の祝日・休日名称';

/** 内閣府の syukujitsu.csv（「YYYY/M/D,名称」。先頭は見出しの行） */
export function parseCaoHolidaysCsv(csv: string): CaoHoliday[] {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines[0] !== CAO_HEADER) throw new Error(`unexpected CAO CSV header: "${lines[0] ?? ''}"`);
  return lines.slice(1).map((line) => {
    const match = /^(\d{4})\/(\d{1,2})\/(\d{1,2}),([^,]+)$/.exec(line);
    if (!match) throw new Error(`unexpected CAO CSV row: "${line}"`);
    return { date: isoDate(Number(match[1]), Number(match[2]), Number(match[3])), name: match[4] ?? '' };
  });
}

// --- 取り込んだ値の確かめ（スクリプトが書く前と、fixture のテストで使う） ---

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const JST_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

function isAscending(values: readonly string[]): boolean {
  return values.every((value, i) => i === 0 || (values[i - 1] ?? '') < value);
}

/** 1 年の fixture に、二十四節気、雑節、朔、祝日がそろっているか。問題の一覧（なければ空） */
export function validateYokoFixtureYear(fixture: YokoFixtureYear, year: number): string[] {
  const problems: string[] = [];
  const inYear = (value: string): boolean => value.startsWith(`${year}-`);
  if (fixture.year !== year) problems.push(`year is ${fixture.year}, expected ${year}`);

  const sekkiIds = new Set(fixture.sekki.map((term) => term.id));
  if (fixture.sekki.length !== 24 || sekkiIds.size !== 24) problems.push(`sekki: expected the 24 solar terms, got ${fixture.sekki.length} (${sekkiIds.size} distinct)`);
  for (const term of fixture.sekki) {
    if (!JST_PATTERN.test(term.jst) || !inYear(term.jst)) problems.push(`sekki: ${term.id} at ${term.jst} is not in ${year}`);
    if (term.longitude !== sekkiLongitude(term.id)) problems.push(`sekki: ${term.id} has longitude ${term.longitude}`);
  }
  if (!isAscending(fixture.sekki.map((term) => term.jst))) problems.push('sekki: not in time order');

  const zassetsuIds = fixture.zassetsu.map((item) => item.id).sort();
  if (zassetsuIds.join() !== [...YOKO_ZASSETSU_IDS].sort().join()) problems.push(`zassetsu: expected ${YOKO_ZASSETSU_IDS.join(', ')}, got ${zassetsuIds.join(', ')}`);
  for (const item of fixture.zassetsu) {
    if (!DATE_PATTERN.test(item.date) || !inYear(item.date)) problems.push(`zassetsu: ${item.id} on ${item.date} is not in ${year}`);
    const timed = item.id.startsWith('doyo-') || item.id === 'nyubai' || item.id === 'hangesho';
    if (timed !== (item.jst !== null)) problems.push(`zassetsu: ${item.id} ${timed ? 'needs' : 'must not have'} a time`);
    if (item.jst !== null && !item.jst.startsWith(item.date)) problems.push(`zassetsu: ${item.id} time ${item.jst} is not on ${item.date}`);
  }

  const moons = fixture.newMoons.map((moon) => moon.jst);
  if (moons.length < 12 || moons.length > 13) problems.push(`new moons: expected 12 or 13, got ${moons.length}`);
  if (!moons.every((jst) => JST_PATTERN.test(jst) && inYear(jst))) problems.push(`new moons: not all in ${year}`);
  if (!isAscending(moons)) problems.push('new moons: not in time order');
  for (let i = 1; i < moons.length; i += 1) {
    const gap = daysBetween((moons[i - 1] ?? '').slice(0, 10), (moons[i] ?? '').slice(0, 10));
    if (gap < 29 || gap > 30) problems.push(`new moons: ${moons[i - 1]} to ${moons[i]} is ${gap} days`);
  }

  if (fixture.holidays.length < 14) problems.push(`holidays: expected at least 14, got ${fixture.holidays.length}`);
  const holidayDates = fixture.holidays.map((holiday) => holiday.date);
  if (!holidayDates.every((date) => DATE_PATTERN.test(date) && inYear(date)) || !isAscending(holidayDates)) problems.push(`holidays: dates are not ascending dates of ${year}`);
  if (!fixture.holidays.some((holiday) => holiday.id === 'ganjitsu' && holiday.date === `${year}-01-01`)) problems.push('holidays: no 元日');
  for (const date of fixture.notedHolidays) {
    if (!DATE_PATTERN.test(date) || !inYear(date)) problems.push(`holidays: noted holiday ${date} is not in ${year}`);
    if (holidayDates.includes(date)) problems.push(`holidays: noted holiday ${date} is also a named holiday`);
  }
  if (!isAscending(fixture.notedHolidays)) problems.push('holidays: noted holidays are not ascending');
  return problems;
}

/** 内閣府の表が from〜to 年のすべての年を日付の順に持つか。問題の一覧（なければ空） */
export function validateCaoFixture(fixture: CaoFixture): string[] {
  const problems: string[] = [];
  const dates = fixture.holidays.map((holiday) => holiday.date);
  if (!dates.every((date) => DATE_PATTERN.test(date)) || !isAscending(dates)) problems.push('CAO holidays are not ascending dates');
  const years = new Set(dates.map((date) => Number(date.slice(0, 4))));
  for (let year = fixture.from; year <= fixture.to; year += 1) {
    if (!years.has(year)) problems.push(`CAO holidays: no row in ${year}`);
    if (!fixture.holidays.some((holiday) => holiday.date === `${year}-01-01` && holiday.name === '元日')) problems.push(`CAO holidays: no 元日 in ${year}`);
  }
  if ([...years].some((year) => year < fixture.from || year > fixture.to)) problems.push(`CAO holidays: rows outside ${fixture.from}-${fixture.to}`);
  return problems;
}
