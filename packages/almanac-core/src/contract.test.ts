// 暦の契約（design.md「AlmanacContract」）の単体テスト。契約は Web からも読むので何も import しないこと
// （astro-core も src/ のほかのファイルも）と、ID が辞書のキーの末尾とそろうこと、定数の値を確かめる。
// 辞書は @menehune/i18n を import せず（本パッケージは astro-core 以外に依存しない）、ファイルとして読む
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ALMANAC_RANGE,
  ALMANAC_VERIFIED_YEAR_RANGE,
  HOLIDAY_IDS,
  HOLIDAY_LAW_START,
  KOU_IDS,
  LUNAR_2033_PERIOD,
  MOON_PHASE_IDS,
  ROKUYO_IDS,
  SEKKI_IDS,
  ZASSETSU_IDS,
} from './contract';

const ja = JSON.parse(readFileSync(new URL('../../i18n/messages/ja.json', import.meta.url), 'utf8')) as Record<string, string>;

/** 辞書の `{prefix}.` のキーの末尾を辞書の順に返す（`label` などの ID でないキーは除く） */
function dictionaryIds(prefix: string, exclude: readonly string[] = ['label']): string[] {
  return Object.keys(ja)
    .filter((key) => key.startsWith(`${prefix}.`))
    .map((key) => key.slice(prefix.length + 1))
    .filter((id) => !exclude.includes(id));
}

describe('contract', () => {
  it('has no imports (no astro-core, no other src file)', () => {
    const source = readFileSync(new URL('./contract.ts', import.meta.url), 'utf8');
    // import 文、export ... from、動的な import()、require() のどれもない
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/\bfrom\s+['"]/);
    expect(source).not.toMatch(/\bimport\s*\(/);
    expect(source).not.toMatch(/\brequire\s*\(/);
  });

  // ID は辞書のキーの末尾とそろえる（design.md「Data Contracts & Integration」）。祝日は 1.4 のキーを待って 2.6 で比べる
  it.each([
    ['rokuyo', ROKUYO_IDS, ['label']],
    ['sekki', SEKKI_IDS, ['label']],
    ['kou', KOU_IDS, ['label']],
    ['zassetsu', ZASSETSU_IDS, ['label']],
    ['moon-phase', MOON_PHASE_IDS, ['label', 'age']],
  ] as const)('matches the %s.* keys of the dictionary in order', (prefix, ids, exclude) => {
    expect([...ids]).toEqual(dictionaryIds(prefix, exclude));
  });

  it('orders rokuyo from sensho to shakko (2.1)', () => {
    expect(ROKUYO_IDS).toEqual(['sensho', 'tomobiki', 'sakimake', 'butsumetsu', 'taian', 'shakko']);
  });

  it('lists 24 sekki from risshun to daikan and 72 kou from k01 to k72 (4.1, 4.2)', () => {
    expect(SEKKI_IDS).toHaveLength(24);
    expect(SEKKI_IDS[0]).toBe('risshun');
    expect(SEKKI_IDS[3]).toBe('shunbun');
    expect(SEKKI_IDS[23]).toBe('daikan');
    expect(KOU_IDS).toEqual(Array.from({ length: 72 }, (_, i) => `k${String(i + 1).padStart(2, '0')}`));
  });

  it('lists the holidays, including taiiku-no-hi and the one-time holidays (6.1)', () => {
    expect(HOLIDAY_IDS).toHaveLength(24);
    expect(new Set(HOLIDAY_IDS).size).toBe(HOLIDAY_IDS.length);
    expect(HOLIDAY_IDS).toEqual(
      expect.arrayContaining([
        'ganjitsu',
        'kinro-kansha-no-hi',
        'taiiku-no-hi',
        'furikae-kyujitsu',
        'kokumin-no-kyujitsu',
        'kekkon-no-gi-1959',
        'taiso-no-rei',
        'sokuirei-seiden-no-gi',
        'kekkon-no-gi-1993',
        'sokui-no-hi',
      ]),
    );
  });

  it('holds the range, the holiday law date, the verified years and the 2033 period (1.6, 10.1, 10.2)', () => {
    expect(ALMANAC_RANGE).toEqual({ from: '1900-01-01', to: '2100-12-31' });
    expect(HOLIDAY_LAW_START).toBe('1948-07-20');
    expect(ALMANAC_VERIFIED_YEAR_RANGE).toEqual({ from: 2004, to: 2027 });
    expect(LUNAR_2033_PERIOD).toEqual({ from: '2033-08-25', to: '2034-03-19' });
  });

  it('freezes the constants so callers cannot change them', () => {
    for (const value of [ROKUYO_IDS, SEKKI_IDS, KOU_IDS, ZASSETSU_IDS, HOLIDAY_IDS, MOON_PHASE_IDS, ALMANAC_RANGE, ALMANAC_VERIFIED_YEAR_RANGE, LUNAR_2033_PERIOD]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
  });
});
