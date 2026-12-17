// 契約（design.md「AstroContract」）の単体テスト。契約は Web からも読むので、計算ライブラリも
// src/ のほかのファイルも import しないこと（ESLint でなく、このテストで守る）と、定数の値を確かめる
import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { BodyId, EqjToHorMatrix, SkyBody, SkySnapshot } from './contract';
import { ASTRO_EVENT_KINDS, INNER_PLANETS, OUTER_PLANETS, PLANETS, TOKYO_OBSERVER, VERIFIED_YEAR_RANGE } from './contract';

describe('contract', () => {
  it('has no imports (no astronomy-engine, no other src file)', () => {
    const source = readFileSync(new URL('./contract.ts', import.meta.url), 'utf8');
    // import 文、export ... from、動的な import()、require() のどれもない
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/\bfrom\s+['"]/);
    expect(source).not.toMatch(/\bimport\s*\(/);
    expect(source).not.toMatch(/\brequire\s*\(/);
  });

  it('lists the seven planets from Mercury to Neptune (2.5, 3.3)', () => {
    expect(PLANETS).toEqual(['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']);
    expect([...INNER_PLANETS, ...OUTER_PLANETS]).toEqual([...PLANETS]);
  });

  it('lists the eight event kinds in filter order', () => {
    expect(ASTRO_EVENT_KINDS).toEqual([
      'moon-phase',
      'moon-apsis',
      'moon-declination',
      'planet-conjunction',
      'planet-opposition',
      'planet-elongation',
      'planet-station',
      'close-approach',
    ]);
  });

  it('places Tokyo at the NAOJ observer and verifies 2019..2027 initially', () => {
    expect(TOKYO_OBSERVER).toEqual({ latitude: 35.6581, longitude: 139.7414, heightMeters: 0 });
    expect(VERIFIED_YEAR_RANGE).toEqual({ from: 2019, to: 2027 });
  });

  it('freezes the constants so callers cannot change them', () => {
    expect(Object.isFrozen(PLANETS)).toBe(true);
    expect(Object.isFrozen(ASTRO_EVENT_KINDS)).toBe(true);
    expect(Object.isFrozen(TOKYO_OBSERVER)).toBe(true);
    expect(Object.isFrozen(VERIFIED_YEAR_RANGE)).toBe(true);
  });

  it('describes a sky snapshot: 9 bodies, a row-major 3×3 matrix and the daytime flag (050)', () => {
    expectTypeOf<SkyBody>().toEqualTypeOf<{ readonly id: BodyId; readonly altitudeDeg: number; readonly azimuthDeg: number }>();
    expectTypeOf<EqjToHorMatrix>().toEqualTypeOf<readonly [number, number, number, number, number, number, number, number, number]>();
    expectTypeOf<SkySnapshot>().toEqualTypeOf<{
      readonly at: string;
      readonly bodies: readonly SkyBody[];
      readonly eqjToHor: EqjToHorMatrix;
      readonly daytime: boolean;
    }>();
  });
});
