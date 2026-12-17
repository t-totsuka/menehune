// BSC5（Yale Bright Star Catalogue, 5th Revised Ed.）の固定長の行を読む純粋な関数
// （design.md「StarCatalogPackage」の Batch、要件 12.1）。列の定義は sources/bsc5.readme。
// 読むのは HR 番号、J2000 の赤経と赤緯、V 等級だけで、B1900 の列（61〜75 桁）は読まない。
// J2000 の赤経の時（76〜77 桁）が空白の行は、位置のない天体（新星や星団など 14 行）として捨てる。
// 配布のファイルは行末の空白が削られているので、足りない桁は空白として読む。

/** J2000 の赤経（時、分、秒） */
export interface BscRightAscension {
  readonly hours: number;
  readonly minutes: number;
  readonly seconds: number;
}

/** J2000 の赤緯（符号、度、分、秒） */
export interface BscDeclination {
  readonly sign: 1 | -1;
  readonly degrees: number;
  readonly minutes: number;
  readonly seconds: number;
}

export interface BscRecord {
  readonly hr: number;
  readonly ra: BscRightAscension;
  readonly dec: BscDeclination;
  readonly vmag: number;
}

/** 列の位置（readme の 1 始まりの桁、両端を含む） */
const COLUMNS = {
  HR: [1, 4],
  RAh: [76, 77],
  RAm: [78, 79],
  RAs: [80, 83],
  'DE-': [84, 84],
  DEd: [85, 86],
  DEm: [87, 88],
  DEs: [89, 90],
  Vmag: [103, 107],
} as const satisfies Record<string, readonly [number, number]>;

type ColumnName = keyof typeof COLUMNS;

const INTEGER = /^\d+$/;
const DECIMAL = /^-?\d*\.?\d+$/;

function column(line: string, name: ColumnName): string {
  const [start, end] = COLUMNS[name];
  return line.slice(start - 1, end).trim();
}

function fail(lineNumber: number, name: ColumnName, value: string): never {
  throw new Error(`BSC5 line ${lineNumber}: ${name} (columns ${COLUMNS[name].join('-')}) is not a number: '${value}'`);
}

function integer(line: string, name: ColumnName, lineNumber: number): number {
  const value = column(line, name);
  if (!INTEGER.test(value)) fail(lineNumber, name, value);
  return Number(value);
}

function decimal(line: string, name: ColumnName, lineNumber: number): number {
  const value = column(line, name);
  if (!DECIMAL.test(value)) fail(lineNumber, name, value);
  return Number(value);
}

/**
 * BSC5 の 1 行を読む。J2000 の位置がない行は null。位置がある行の値が読めなければ、行番号と列の名前を付けて例外にする
 * @param lineNumber エラーの表示に使う 1 始まりの行番号
 */
export function parseBscLine(line: string, lineNumber: number): BscRecord | null {
  const hr = integer(line, 'HR', lineNumber);
  if (column(line, 'RAh') === '') return null;
  const sign = column(line, 'DE-');
  if (sign !== '+' && sign !== '-') {
    throw new Error(`BSC5 line ${lineNumber}: DE- (column ${COLUMNS['DE-'][0]}) is not '+' or '-': '${sign}'`);
  }
  return {
    hr,
    ra: {
      hours: integer(line, 'RAh', lineNumber),
      minutes: integer(line, 'RAm', lineNumber),
      seconds: decimal(line, 'RAs', lineNumber),
    },
    dec: {
      sign: sign === '-' ? -1 : 1,
      degrees: integer(line, 'DEd', lineNumber),
      minutes: integer(line, 'DEm', lineNumber),
      seconds: integer(line, 'DEs', lineNumber),
    },
    vmag: decimal(line, 'Vmag', lineNumber),
  };
}

/** BSC5 の全体（ybsc5 を展開した文字列）を読み、位置のある恒星をファイルの順に返す */
export function parseBsc(text: string): BscRecord[] {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  const records: BscRecord[] = [];
  lines.forEach((line, index) => {
    const record = parseBscLine(line, index + 1);
    if (record !== null) records.push(record);
  });
  return records;
}
