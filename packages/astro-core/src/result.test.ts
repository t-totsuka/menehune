// 計算の失敗の型（design.md「AstroResult と ZonedTime」）の単体テスト。astronomy-engine は Error でなく
// 文字列を投げるので、attempt() がどの例外も not-computable に包むことを確かめる (9.3)
import { Body, EclipticLongitude, MakeTime, SearchMoonPhase } from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { attempt } from './result';

describe('attempt', () => {
  it('returns the value when the computation succeeds', () => {
    expect(attempt(() => 42)).toEqual({ ok: true, value: 42 });
  });

  it('wraps a thrown string into not-computable', () => {
    const result = attempt(() => {
      throw 'Invalid date';
    });
    expect(result).toEqual({ ok: false, error: { code: 'not-computable', detail: 'Invalid date' } });
  });

  it('wraps a thrown Error into not-computable with its message', () => {
    const result = attempt(() => {
      throw new RangeError('out of range');
    });
    expect(result).toEqual({ ok: false, error: { code: 'not-computable', detail: 'RangeError: out of range' } });
  });

  it('wraps a string thrown by astronomy-engine itself', () => {
    // 太陽の日心黄経は定義がないので、EclipticLongitude は Error でなく文字列を投げる
    const result = attempt(() => EclipticLongitude(Body.Sun, new Date('2027-01-01T00:00:00Z')));
    expect(result).toEqual({
      ok: false,
      error: { code: 'not-computable', detail: 'Cannot calculate heliocentric longitude of the Sun.' },
    });
  });
});

describe('astronomy-engine under Vitest on Node 24', () => {
  it('loads and finds the first new moon of 2027 (NAOJ: 2027-01-08 05:24 JST)', () => {
    const t = SearchMoonPhase(0, MakeTime(new Date('2027-01-01T00:00:00Z')), 40);
    expect(t).not.toBeNull();
    // 暦要項の朔は 2027-01-07T20:24Z。読み込めて計算が合うことだけを、分の単位で確かめる
    expect(Math.abs((t?.date.getTime() ?? 0) - Date.parse('2027-01-07T20:24:00Z'))).toBeLessThan(2 * 60_000);
  });
});
