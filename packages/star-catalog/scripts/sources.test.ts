// 元のデータ（sources/、design.md「StarCatalogPackage」の Batch）の単体テスト (12.1, 12.2, 12.4)。
// 取得のスクリプト（fetch-sources.ts）が保存したファイルを読むだけで、ネットワークに出ない
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { SOURCE_FILES } from './fetch-sources';

const SOURCES_DIR = new URL('../sources/', import.meta.url);

function sourceText(name: string): string {
  return readFileSync(new URL(name, SOURCES_DIR), 'utf8');
}

describe('star-catalog sources', () => {
  it('has the five source files (12.4)', () => {
    expect(SOURCE_FILES.map((f) => f.name).sort()).toEqual(
      ['LICENSE.d3-celestial', 'bsc5.readme', 'constellations.json', 'constellations.lines.json', 'ybsc5.gz'].sort(),
    );
    for (const { name } of SOURCE_FILES) {
      expect(existsSync(new URL(name, SOURCES_DIR)), name).toBe(true);
    }
  });

  it('holds the 9,110 fixed-width lines of BSC5 (12.1)', () => {
    const lines = gunzipSync(readFileSync(new URL('ybsc5.gz', SOURCES_DIR))).toString('latin1').split('\n');
    if (lines.at(-1) === '') lines.pop();
    expect(lines).toHaveLength(9110);
    // 1 行目は HR 1、最後の行は HR 9110（HR は 1〜4 桁目）
    expect(Number(lines[0]?.slice(0, 4))).toBe(1);
    expect(Number(lines.at(-1)?.slice(0, 4))).toBe(9110);
  });

  it('holds the 89 MultiLineString constellation lines of d3-celestial (12.2)', () => {
    const lines = JSON.parse(sourceText('constellations.lines.json')) as { type: string; features: { id: string; geometry: { type: string } }[] };
    expect(lines.type).toBe('FeatureCollection');
    expect(lines.features).toHaveLength(89);
    expect(lines.features.every((f) => f.geometry.type === 'MultiLineString')).toBe(true);
  });

  it('holds the 89 constellation label points of d3-celestial (12.2)', () => {
    const names = JSON.parse(sourceText('constellations.json')) as { features: { id: string; geometry: { type: string } }[] };
    expect(names.features).toHaveLength(89);
    expect(names.features.every((f) => f.geometry.type === 'Point')).toBe(true);
  });

  it('keeps the BSD-3-Clause license and copyright line of d3-celestial (12.5)', () => {
    const license = sourceText('LICENSE.d3-celestial');
    expect(license).toContain('Copyright (c) 2015, Olaf Frohn');
    expect(license).toMatch(/Redistribution and use in source and binary forms/);
  });
});
