// 公開の入口（src/index.ts）の単体テスト。契約のすべてと、1 年と期間の関数、範囲の判定を書き出し、
// 各計算のファイルの部品（holidaysOfYear、buildLunarMonths など）は書き出さないことを確かめる (design.md「File Structure Plan」)
import { describe, expect, it } from 'vitest';
import * as contract from './contract';
import * as core from './index';

describe('@menehune/almanac-core entry', () => {
  it('exports the contract and the year, period and range functions only', () => {
    expect(Object.keys(core).sort()).toEqual([...Object.keys(contract), 'computeAlmanacYear', 'findAlmanacDays', 'isInAlmanacRange'].sort());
  });

  it('exports the same contract values as the contract entry', () => {
    for (const [key, value] of Object.entries(contract)) expect(core[key as keyof typeof core]).toBe(value);
  });
});
