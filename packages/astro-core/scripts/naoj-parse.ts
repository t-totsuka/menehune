// 国立天文台 暦計算室のページの解析（design.md「NaojVerification」、要件 10.1〜10.5）。
// 純粋な関数だけを置く。ページの取り込みは fetch-naoj-fixtures.ts が行い、ここはネットワークに出ない。
// 単体テストは fixtures/naoj/snippets/ の保存したページの断片で行う（naoj-parse.test.ts）。
//
// 時刻はすべて日本時間（中央標準時、UT+9h）の 'YYYY-MM-DDTHH:mm'。国立天文台のページの表記のまま持つ。
import type { AstroEventType, BodyId, PlanetId } from '../src/contract.ts';

export type NaojSection = 'yoko-phases' | 'yoko-sekki' | 'phenomena' | 'dni-tokyo';
export type NaojPrecision = 'minute' | 'hour';

export interface NaojSource {
  readonly section: NaojSection;
  readonly url: string;
  /** 取り込んだ時刻（UTC の ISO 8601） */
  readonly fetchedAt: string;
}

export interface NaojMoonPhase {
  readonly type: 'new-moon' | 'first-quarter' | 'full-moon' | 'last-quarter';
  readonly jst: string;
}

export interface NaojSolsticeEquinox {
  readonly longitude: 0 | 90 | 180 | 270;
  readonly jst: string;
}

export interface NaojPhenomenon {
  readonly type: AstroEventType;
  readonly bodies: readonly BodyId[];
  /** precision が 'hour' のときは 'YYYY-MM-DDTHH:00'（国立天文台が最も近い時に丸めた値。真の時刻は ±30 分の中） */
  readonly jst: string;
  readonly precision: NaojPrecision;
}

export interface NaojRiseSetDay {
  /** YYYY-MM-DD（日本時間） */
  readonly date: string;
  /** 'HH:mm'（日本時間）。その日に起こらないときは null（ページの「--:--」） */
  readonly sunrise: string | null;
  readonly sunset: string | null;
  readonly moonrise: string | null;
  readonly moonset: string | null;
}

/** fixtures/naoj/{year}.json の形（design.md「NaojVerification」の NaojFixtureYear） */
export interface NaojFixtureYear {
  readonly year: number;
  readonly sources: readonly NaojSource[];
  readonly moonPhases: readonly NaojMoonPhase[];
  readonly solsticesEquinoxes: readonly NaojSolsticeEquinox[];
  readonly phenomena: readonly NaojPhenomenon[];
  readonly tokyoRiseSet?: readonly NaojRiseSetDay[];
}

/** 天象の 1 行。留は向きを書かないので、classifyStations で向きを決めるまで 'station' にしておく */
export interface NaojPhenomenonRow {
  readonly type: Exclude<AstroEventType, 'station-retrograde' | 'station-prograde' | 'close-approach' | NaojMoonPhase['type']> | 'station';
  readonly bodies: readonly BodyId[];
  readonly jst: string;
  readonly precision: NaojPrecision;
}

export interface NaojDniDay {
  readonly date: string;
  readonly rise: string | null;
  readonly set: string | null;
}

// --- 文字コード ---

/**
 * ページのバイト列を文字列にする。暦要項は Shift_JIS、暦象年表と日の出入りは EUC-JP。
 * ページの先頭の charset の宣言を優先し、ないときは fallback で読む（TextDecoder。Node は ICU つき）
 */
export function decodeNaojPage(bytes: Uint8Array, fallback: 'shift_jis' | 'euc-jp'): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  const declared = /charset=["']?([A-Za-z0-9_-]+)/i.exec(head)?.[1] ?? /encoding="([A-Za-z0-9_-]+)"/i.exec(head)?.[1];
  return new TextDecoder(declared ?? fallback, { fatal: true }).decode(bytes);
}

// --- HTML の小さな道具 ---

function rowsOf(html: string): string[] {
  return html.match(/<tr[\s>][\s\S]*?<\/tr>/g) ?? [];
}

/** 行の <td> の中身（タグを残した生の HTML） */
function cellsOf(row: string): string[] {
  return [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((match) => match[1] ?? '');
}

function text(cell: string): string {
  return cell
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

const pad2 = (value: number): string => String(value).padStart(2, '0');

function jst(year: number, month: number, day: number, hour: number, minute: number): string {
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`invalid NAOJ time: ${year}-${month}-${day} ${hour}:${minute}`);
  }
  return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}`;
}

/** 'M月DD日' と 'H時MM分'（暦要項の表記） */
function yokoTime(year: number, dateCell: string, timeCell: string): string {
  const date = /^(\d{1,2})月(\d{1,2})日$/.exec(text(dateCell));
  const time = /^(\d{1,2})時(\d{1,2})分$/.exec(text(timeCell));
  if (!date || !time) throw new Error(`unexpected 暦要項 cells: "${text(dateCell)}" "${text(timeCell)}"`);
  return jst(year, Number(date[1]), Number(date[2]), Number(time[1]), Number(time[2]));
}

/** 暦要項のページの題（例「令和 9年(2027)暦要項 朔弦望」）の年が year か */
function assertYokoYear(html: string, year: number, title: string): void {
  const match = /<title>[^<]*\((\d{4})\)暦要項\s*([^<-]*?)\s*-/.exec(html);
  if (!match || Number(match[1]) !== year || !match[2]?.startsWith(title)) {
    throw new Error(`expected 暦要項 ${title} of ${year}, got "${match?.[0] ?? 'no title'}"`);
  }
}

// --- 暦要項：朔弦望（10.1） ---

const PHASES: Readonly<Record<string, NaojMoonPhase['type']>> = { 朔: 'new-moon', 上弦: 'first-quarter', 望: 'full-moon', 下弦: 'last-quarter' };

/** 暦要項「朔弦望」（https://eco.mtk.nao.ac.jp/koyomi/yoko/{year}/rekiyou{yy}3.html） */
export function parseYokoMoonPhases(html: string, year: number): NaojMoonPhase[] {
  assertYokoYear(html, year, '朔弦望');
  const phases: NaojMoonPhase[] = [];
  for (const row of rowsOf(html)) {
    const cells = cellsOf(row);
    if (cells.length !== 3) continue;
    const type = PHASES[text(cells[0] ?? '')];
    if (!type) throw new Error(`unexpected 朔弦望 row: ${text(row)}`);
    phases.push({ type, jst: yokoTime(year, cells[1] ?? '', cells[2] ?? '') });
  }
  return phases;
}

// --- 暦要項：二十四節気のうち二至二分（10.3） ---

const SOLSTICES_EQUINOXES: Readonly<Record<string, NaojSolsticeEquinox['longitude']>> = { 春分: 0, 夏至: 90, 秋分: 180, 冬至: 270 };

/** 暦要項「二十四節気および雑節」（rekiyou{yy}2.html）から、春分・夏至・秋分・冬至だけを取る */
export function parseYokoSolsticesEquinoxes(html: string, year: number): NaojSolsticeEquinox[] {
  assertYokoYear(html, year, '二十四節気');
  const result: NaojSolsticeEquinox[] = [];
  for (const row of rowsOf(html)) {
    const cells = cellsOf(row);
    if (cells.length !== 4) continue;
    const longitude = SOLSTICES_EQUINOXES[text(cells[0] ?? '')];
    if (longitude === undefined) continue;
    if (text(cells[1] ?? '') !== `${longitude}度`) throw new Error(`unexpected longitude in row: ${text(row)}`);
    result.push({ longitude, jst: yokoTime(year, cells[2] ?? '', cells[3] ?? '') });
  }
  return result;
}

// --- 暦象年表「天象」（10.4、10.5） ---

const PLANET_NAMES: Readonly<Record<string, PlanetId>> = {
  水星: 'mercury',
  金星: 'venus',
  火星: 'mars',
  木星: 'jupiter',
  土星: 'saturn',
  天王星: 'uranus',
  海王星: 'neptune',
};

const MOON_EVENTS: Readonly<Record<string, NaojPhenomenonRow['type']>> = { 最近: 'perigee', 最遠: 'apogee', 最北: 'max-north', 最南: 'max-south' };

const PLANET_EVENTS: Readonly<Record<string, NaojPhenomenonRow['type']>> = {
  合: 'conjunction',
  衝: 'opposition',
  内合: 'inferior-conjunction',
  外合: 'superior-conjunction',
  東方最大離角: 'greatest-elongation-east',
  西方最大離角: 'greatest-elongation-west',
  留: 'station',
};

/**
 * 暦象年表「天象」（phenomena_f.cgi の結果）の表を読み、本 spec が扱う現象だけを時刻の順に返す。
 * 月：最近・最遠・最北・最南。惑星（水星〜海王星）：合（基準が太陽のもの）・衝・内合・外合・最大離角・留。
 * 月との合、惑星の合、矩、近日点、赤道通過、黄道通過などは読み飛ばす。
 * 時刻が「HH<sup>h</sup>」（最も近い時に丸めた値）のものは precision 'hour'、jst は HH:00（「24h」は翌日の 00:00）。
 * 国立天文台が公開していない年（「該当なし」）は空の配列
 */
export function parsePhenomenaRows(html: string, year: number): NaojPhenomenonRow[] {
  const heading = /<h3>(\d{4})年の天象<\/h3>/.exec(html);
  if (!heading || Number(heading[1]) !== year) throw new Error(`expected 天象 of ${year}, got "${heading?.[0] ?? 'no heading'}"`);
  if (!/<table[^>]*id="phenom"/.test(html)) {
    if (html.includes('該当なし')) return [];
    throw new Error(`no 天象 table for ${year}`);
  }
  if (!/標準時:UT\+9<sup>h<\/sup>/.test(html)) throw new Error('天象 page is not in JST (UT+9h)');
  const rows: NaojPhenomenonRow[] = [];
  for (const row of rowsOf(html)) {
    const cells = cellsOf(row);
    if (cells.length !== 6) continue;
    const [dateCell = '', timeCell = '', bodyCell = '', eventCell = '', baseCell = ''] = cells;
    const body = text(bodyCell);
    const event = text(eventCell);
    let type: NaojPhenomenonRow['type'] | undefined;
    let bodies: BodyId[];
    if (body === '月') {
      type = MOON_EVENTS[event];
      bodies = ['moon'];
    } else {
      const planet = PLANET_NAMES[body];
      if (!planet) continue;
      type = PLANET_EVENTS[event];
      // 合は太陽との合だけ（惑星どうしの合は「惑星の合」で別の現象だが、念のため基準も確かめる）
      if (type === 'conjunction' && text(baseCell) !== '太陽') continue;
      bodies = type === 'conjunction' ? ['sun', planet] : [planet];
    }
    if (!type) continue;
    const date = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(text(dateCell));
    if (!date || Number(date[1]) !== year) throw new Error(`unexpected 天象 date: ${text(row)}`);
    const minute = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(timeCell);
    const hour = /^\s*(\d{1,2})<sup>h<\/sup>\s*$/.exec(timeCell);
    if (!minute && !hour) throw new Error(`unexpected 天象 time: ${text(row)}`);
    const month = Number(date[2]);
    const day = Number(date[3]);
    rows.push({
      type,
      bodies,
      // 時までの値は最も近い時に丸めてあり、「24h」（翌日の 0 時）もある
      jst: hour?.[1] === '24' ? nextDayMidnight(year, month, day) : jst(year, month, day, Number(minute?.[1] ?? hour?.[1]), Number(minute?.[2] ?? 0)),
      precision: minute ? 'minute' : 'hour',
    });
  }
  if (rows.length === 0) throw new Error(`no modeled 天象 rows for ${year}`);
  return rows.sort(byJst);
}

/** 「24h」を翌日の 0 時にする */
function nextDayMidnight(year: number, month: number, day: number): string {
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return jst(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0);
}

function byJst(a: { readonly jst: string }, b: { readonly jst: string }): number {
  return a.jst < b.jst ? -1 : a.jst > b.jst ? 1 : 0;
}

const DAY_MS = 86_400_000;

/** jst の文字列を比べるための数（UTC として読むが、差を取るだけなので日本時間でも同じ） */
function jstMs(value: string): number {
  return Date.parse(`${value}:00Z`);
}

/** 留から、同じ逆行の中心（外惑星は衝、内惑星は内合）までの最大の間隔 */
const PIVOT_WINDOW_DAYS = { inner: 40, outer: 120 } as const;

/**
 * 留の向きを決める。国立天文台の天象は「留」とだけ書き、向き（逆行の始まりか終わりか）を書かない。
 * 逆行は外惑星では衝、内惑星（水星・金星）では内合をはさむので、
 * - 同じ惑星の衝・内合のうち最も近いもの（外惑星 120 日、内惑星 40 日以内）より前の留は 'station-retrograde'
 *   （順行から逆行に変わる）、あとの留は 'station-prograde'（逆行から順行に戻る）
 * - 近くに衝・内合がない（年の境で、それが未公開の翌年にある）留は、同じ惑星の留が交互に来ることを使い、
 *   最も近い向きの決まった留から交互に決める
 * 決まらない留があれば例外にする（fixture に曖昧な値を残さない）。
 * context には前後の年の天象の行を渡す（衝・内合・留を探すためだけに使い、結果には含めない）
 */
export function classifyStations(rows: readonly NaojPhenomenonRow[], context: readonly NaojPhenomenonRow[]): NaojPhenomenon[] {
  const all = [...rows, ...context].sort(byJst);
  const directions = new Map<NaojPhenomenonRow, NaojPhenomenon['type']>();
  const stationsOf = (planet: BodyId): NaojPhenomenonRow[] => all.filter((row) => row.type === 'station' && row.bodies[0] === planet);

  for (const station of all.filter((row) => row.type === 'station')) {
    const planet = station.bodies[0];
    const inner = planet === 'mercury' || planet === 'venus';
    const pivotType = inner ? 'inferior-conjunction' : 'opposition';
    const window = (inner ? PIVOT_WINDOW_DAYS.inner : PIVOT_WINDOW_DAYS.outer) * DAY_MS;
    const at = jstMs(station.jst);
    let nearest: number | undefined;
    for (const row of all) {
      if (row.type !== pivotType || row.bodies[0] !== planet) continue;
      const diff = jstMs(row.jst) - at;
      if (Math.abs(diff) <= window && (nearest === undefined || Math.abs(diff) < Math.abs(nearest))) nearest = diff;
    }
    if (nearest !== undefined) directions.set(station, nearest > 0 ? 'station-retrograde' : 'station-prograde');
  }

  for (const station of all.filter((row) => row.type === 'station' && !directions.has(row))) {
    const planet = station.bodies[0];
    if (!planet) continue;
    const list = stationsOf(planet);
    const index = list.indexOf(station);
    let best: { distance: number; type: NaojPhenomenon['type'] } | undefined;
    list.forEach((other, otherIndex) => {
      const type = directions.get(other);
      if (!type) return;
      const distance = Math.abs(otherIndex - index);
      if (best && best.distance <= distance) return;
      const flipped = type === 'station-retrograde' ? 'station-prograde' : 'station-retrograde';
      best = { distance, type: distance % 2 === 0 ? type : flipped };
    });
    if (best) directions.set(station, best.type);
  }

  return rows.map((row) => {
    const { type: rowType } = row;
    if (rowType !== 'station') return { ...row, type: rowType };
    const type = directions.get(row);
    if (!type) throw new Error(`cannot determine the direction of the station of ${row.bodies.join('-')} at ${row.jst}`);
    return { ...row, type };
  });
}

/** 天象の行を fixture の phenomena にする（留の向きを決める） */
export function toFixturePhenomena(rows: readonly NaojPhenomenonRow[], context: readonly NaojPhenomenonRow[]): NaojPhenomenon[] {
  return classifyStations(rows, context);
}

// --- 日の出入り・月の出入り（東京、毎日。10.2） ---

/** 'H:MM' を 'HH:mm' に、'--:--' を null にする */
function dniTime(cell: string): string | null {
  const value = text(cell);
  if (value === '--:--') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) throw new Error(`unexpected rise/set time: "${value}"`);
  return `${pad2(Number(match[1]))}:${match[2]}`;
}

/**
 * 東京の日の出入り（dni/{year}/s13MM.html）か月の出入り（m13MM.html）の 1 か月。
 * 列は 日・出・方位・南中・高度・入り・方位（月はさらに月齢）
 */
export function parseDniMonth(html: string, year: number, month: number): NaojDniDay[] {
  const caption = /<caption[^>]*>\s*(\d{4})年\s*(\d{1,2})月\s*<\/caption>/.exec(html);
  if (!caption || Number(caption[1]) !== year || Number(caption[2]) !== month) {
    throw new Error(`expected rise/set page of ${year}-${pad2(month)}, got "${caption?.[0] ?? 'no caption'}"`);
  }
  if (!html.includes('東京') || !html.includes('標準時:UT+9')) throw new Error('rise/set page is not for Tokyo in JST');
  const days: NaojDniDay[] = [];
  for (const row of rowsOf(html)) {
    const cells = cellsOf(row);
    if (cells.length < 7) continue;
    const day = Number(text(cells[0] ?? ''));
    if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error(`unexpected rise/set row: ${text(row)}`);
    days.push({ date: `${year}-${pad2(month)}-${pad2(day)}`, rise: dniTime(cells[1] ?? ''), set: dniTime(cells[5] ?? '') });
  }
  return days;
}

/** 日の出入りと月の出入りを日付で合わせる（両方にある日だけ） */
export function mergeTokyoRiseSet(sun: readonly NaojDniDay[], moon: readonly NaojDniDay[]): NaojRiseSetDay[] {
  const moonByDate = new Map(moon.map((day) => [day.date, day]));
  const result: NaojRiseSetDay[] = [];
  for (const day of sun) {
    const moonDay = moonByDate.get(day.date);
    if (!moonDay) continue;
    result.push({ date: day.date, sunrise: day.rise, sunset: day.set, moonrise: moonDay.rise, moonset: moonDay.set });
  }
  return result;
}

// --- fixture の検査 ---

const JST_FORMAT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const HHMM = /^\d{2}:\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function entries(value: unknown, key: string, problems: string[]): Record<string, unknown>[] {
  const list = isRecord(value) ? value[key] : undefined;
  if (!Array.isArray(list) || list.length === 0) {
    problems.push(`${key} must be a non-empty array`);
    return [];
  }
  return list.filter((entry, index): entry is Record<string, unknown> => {
    if (isRecord(entry)) return true;
    problems.push(`${key}[${index}] must be an object`);
    return false;
  });
}

/**
 * fixture の 1 年分を確かめ、問題を文で返す（空なら正しい）。
 * 出典（URL と取り込みの時刻）、朔弦望、二至二分（4 件）、天象がそろい、時刻が year の日本時間の 'YYYY-MM-DDTHH:mm' か
 */
export function validateFixtureYear(value: unknown, year: number): string[] {
  const problems: string[] = [];
  if (!isRecord(value) || value.year !== year) problems.push(`year must be ${year}`);
  const inYear = (key: string, jstValue: unknown): void => {
    if (typeof jstValue !== 'string' || !JST_FORMAT.test(jstValue) || !jstValue.startsWith(`${year}-`) || Number.isNaN(jstMs(jstValue))) {
      problems.push(`${key}: invalid jst ${String(jstValue)}`);
    }
  };

  const sections = new Set<unknown>();
  for (const source of entries(value, 'sources', problems)) {
    sections.add(source.section);
    if (typeof source.url !== 'string' || !source.url.startsWith('https://eco.mtk.nao.ac.jp/')) problems.push(`sources: invalid url ${String(source.url)}`);
    if (typeof source.fetchedAt !== 'string' || Number.isNaN(Date.parse(source.fetchedAt))) problems.push(`sources: invalid fetchedAt ${String(source.fetchedAt)}`);
  }
  for (const section of ['yoko-phases', 'yoko-sekki', 'phenomena'] as const) {
    if (!sections.has(section)) problems.push(`sources: missing section ${section}`);
  }

  for (const phase of entries(value, 'moonPhases', problems)) {
    if (!Object.values(PHASES).includes(phase.type as NaojMoonPhase['type'])) problems.push(`moonPhases: invalid type ${String(phase.type)}`);
    inYear('moonPhases', phase.jst);
  }

  const longitudes = entries(value, 'solsticesEquinoxes', problems).map((entry) => {
    inYear('solsticesEquinoxes', entry.jst);
    return entry.longitude;
  });
  if (longitudes.join(',') !== '0,90,180,270') problems.push(`solsticesEquinoxes must be longitudes 0,90,180,270 in order, got ${longitudes.join(',')}`);

  for (const phenomenon of entries(value, 'phenomena', problems)) {
    inYear('phenomena', phenomenon.jst);
    if (typeof phenomenon.type !== 'string' || phenomenon.type === 'station') problems.push(`phenomena: invalid type ${String(phenomenon.type)}`);
    if (!Array.isArray(phenomenon.bodies) || phenomenon.bodies.length === 0) problems.push(`phenomena: missing bodies at ${String(phenomenon.jst)}`);
    if (phenomenon.precision !== 'minute' && phenomenon.precision !== 'hour') problems.push(`phenomena: invalid precision ${String(phenomenon.precision)}`);
  }

  if (isRecord(value) && value.tokyoRiseSet !== undefined) {
    if (!sections.has('dni-tokyo')) problems.push('sources: missing section dni-tokyo');
    for (const day of entries(value, 'tokyoRiseSet', problems)) {
      if (typeof day.date !== 'string' || !day.date.startsWith(`${year}-`)) problems.push(`tokyoRiseSet: invalid date ${String(day.date)}`);
      for (const key of ['sunrise', 'sunset', 'moonrise', 'moonset'] as const) {
        const time = day[key];
        if (time !== null && (typeof time !== 'string' || !HHMM.test(time))) problems.push(`tokyoRiseSet: invalid ${key} ${String(time)} on ${String(day.date)}`);
      }
    }
  }
  return problems;
}
