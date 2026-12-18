// 公開の入口（src/index.ts）の単体テスト。API と後続の spec が使う関数と定数を書き出し、
// 内部の探索の部品（各 Search、attempt など）は書き出さないことを確かめる (design.md「File Structure Plan」)
import { describe, expect, it } from 'vitest';
import * as core from './index';

describe('@menehune/astro-core entry', () => {
  it('exports the public functions and constants', () => {
    expect(Object.keys(core).sort()).toEqual(
      [
        'ASTRO_EVENT_KINDS',
        'INNER_PLANETS',
        'OUTER_PLANETS',
        'PLANETS',
        'TOKYO_OBSERVER',
        'VERIFIED_YEAR_RANGE',
        'computeSky',
        'findEvents',
        'findNewMoons',
        'findRiseSet',
        'findSunLongitudeTimes',
        'isCalendarDate',
        'roundToMinute',
        'zonedDate',
        'zonedDateRangeToUtc',
      ].sort(),
    );
  });
});
