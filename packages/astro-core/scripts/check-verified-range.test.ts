// check-verified-range（design.md「NaojVerification」、要件 9.2）：照合で確かめた範囲の終わりが
// 「今年の翌年」より前なら取り込みを促す警告を出し、終了コードはいつも 0。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { VERIFIED_YEAR_RANGE } from '../src/contract.ts';
import { verifiedRangeWarning } from './check-verified-range.ts';

const RANGE = { from: 2019, to: 2027 } as const;

describe('verifiedRangeWarning', () => {
  it('stays silent while the range reaches next year', () => {
    expect(verifiedRangeWarning(new Date('2026-12-12T00:00:00Z'), RANGE)).toBeNull();
    // 日本時間の 2026-12-31 23:59（UTC では 14:59）はまだ 2026 年
    expect(verifiedRangeWarning(new Date('2026-12-31T14:59:00Z'), RANGE)).toBeNull();
  });

  it('warns once the range ends before next year, counting the year in Japan time', () => {
    // UTC 2026-12-31T15:00 は日本時間の 2027-01-01 00:00。翌年 2028 は範囲の外
    const warning = verifiedRangeWarning(new Date('2026-12-31T15:00:00Z'), RANGE);
    expect(warning).toContain('2019-2027');
    expect(warning).toContain('2028');
    expect(warning).toContain('fetch-naoj-fixtures');
    expect(verifiedRangeWarning(new Date('2030-06-01T00:00:00Z'), RANGE)).toContain('2031');
  });

  it('uses VERIFIED_YEAR_RANGE by default', () => {
    const lastQuietDay = new Date(Date.UTC(VERIFIED_YEAR_RANGE.to - 1, 11, 31, 14, 59));
    expect(verifiedRangeWarning(lastQuietDay)).toBeNull();
    expect(verifiedRangeWarning(new Date(Date.UTC(VERIFIED_YEAR_RANGE.to, 0, 1, 15)))).not.toBeNull();
  });
});

describe('check-verified-range CLI', () => {
  const script = fileURLToPath(new URL('./check-verified-range.ts', import.meta.url));
  const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

  it('prints the warning on stderr and still exits 0', () => {
    const result = run(`${VERIFIED_YEAR_RANGE.to}-06-01`);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('fetch-naoj-fixtures');
    expect(result.stdout).toBe('');
  });

  it('prints nothing when the range reaches next year', () => {
    const result = run(`${VERIFIED_YEAR_RANGE.to - 1}-06-01`);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
  });

  it('rejects a malformed date with exit code 1', () => {
    const result = run('not-a-date');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('not-a-date');
  });
});
