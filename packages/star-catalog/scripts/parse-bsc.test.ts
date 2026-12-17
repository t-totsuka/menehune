// BSC5 の固定長の行を読む関数（design.md「StarCatalogPackage」の Batch）の単体テスト (12.1)。
// sources/ybsc5.gz を読むだけで、ネットワークに出ない
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseBsc, parseBscLine } from './parse-bsc';

const BSC_TEXT = gunzipSync(readFileSync(new URL('../sources/ybsc5.gz', import.meta.url))).toString('latin1');

/** シリウス（HR 2491）の実際の行（末尾の空白は配布のファイルでも削られている） */
const SIRIUS_LINE =
  '2491  9Alp CMaBD-16 1591  48915151881 257I   5423           064044.6-163444064508.9-164258227.22-08.88-1.46   0.00 -0.05 -0.03   A1Vm               -0.553-1.205 +.375-008SBO    13 10.3  11.2AB   4*$';

/** 1〜197 桁の空白の行の、指定の桁（1 始まり）に文字を書く */
function lineWith(fields: Record<number, string>): string {
  const chars = Array.from({ length: 197 }, () => ' ');
  for (const [start, text] of Object.entries(fields)) {
    for (let i = 0; i < text.length; i += 1) chars[Number(start) - 1 + i] = text[i] ?? ' ';
  }
  return chars.join('');
}

describe('parseBscLine', () => {
  it('reads the HR number, J2000 position and V magnitude of Sirius (12.1)', () => {
    const record = parseBscLine(SIRIUS_LINE, 2491);
    expect(record).toEqual({
      hr: 2491,
      ra: { hours: 6, minutes: 45, seconds: 8.9 },
      dec: { sign: -1, degrees: 16, minutes: 42, seconds: 58 },
      vmag: -1.46,
    });
  });

  it('reads the J2000 columns and ignores the B1900 columns', () => {
    // B1900 の列（61〜75 桁）に Sirius の J2000 と違う値を入れても、J2000 の列（76〜90 桁）だけを読む
    const line = lineWith({ 1: '  12', 61: '235959.9+895959', 76: '012345.6+012345', 103: ' 4.50' });
    expect(parseBscLine(line, 12)).toEqual({
      hr: 12,
      ra: { hours: 1, minutes: 23, seconds: 45.6 },
      dec: { sign: 1, degrees: 1, minutes: 23, seconds: 45 },
      vmag: 4.5,
    });
  });

  it('skips a line without a J2000 position, even when it has a B1900 position', () => {
    const line = lineWith({ 1: '  92', 61: '012345.6+012345', 103: ' 6.00' });
    expect(parseBscLine(line, 92)).toBeNull();
  });

  it('stops with the line number and the reason when a positioned line is malformed', () => {
    expect(() => parseBscLine(lineWith({ 1: '  12', 76: '012345.6+012345' }), 12)).toThrow(/line 12: .*Vmag/);
    expect(() => parseBscLine(lineWith({ 1: '  12', 76: '0123xx.6+012345', 103: ' 4.50' }), 12)).toThrow(/line 12: .*RAs/);
    expect(() => parseBscLine(lineWith({ 1: '  12', 76: '012345.6*012345', 103: ' 4.50' }), 12)).toThrow(/line 12: .*DE-/);
    expect(() => parseBscLine(lineWith({ 1: '    ', 76: '012345.6+012345', 103: ' 4.50' }), 12)).toThrow(/line 12: .*HR/);
  });
});

describe('parseBsc', () => {
  it('reads the 9,096 stars with a position and drops the 14 lines without one (12.1)', () => {
    const records = parseBsc(BSC_TEXT);
    expect(records).toHaveLength(9096);
    expect(records.find((r) => r.hr === 2491)?.vmag).toBe(-1.46);
    // 位置のない行（新星や星団など）は HR の番号ごと抜ける
    const hrs = new Set(records.map((r) => r.hr));
    expect(Array.from({ length: 9110 }, (_, i) => i + 1).filter((hr) => !hrs.has(hr))).toHaveLength(14);
  });

  it('ignores a final empty line and accepts CRLF line ends', () => {
    expect(parseBsc(`${SIRIUS_LINE}\r\n`)).toHaveLength(1);
  });
});
