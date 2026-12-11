// 8.5: tokens.css and contrast-pairs.json are the mockups' files, unchanged.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

/** The header comment this package puts before the copied file. */
const HEADER = /^\/\*[\s\S]*?\*\/\n\n/;

describe('tokens.css', () => {
  it('starts with a header comment that names packages/ as the source of truth', () => {
    const own = read('../tokens.css');
    expect(own).toMatch(HEADER);
    expect(HEADER.exec(own)?.[0]).toContain('mockups/assets/css/tokens.css');
  });

  it('is byte for byte the mockups tokens.css after the header comment', () => {
    expect(read('../tokens.css').replace(HEADER, '')).toBe(read('../../../mockups/assets/css/tokens.css'));
  });

  it('has no wireframe stage rules', () => {
    expect(read('../tokens.css')).not.toContain('data-stage');
  });
});

describe('contrast-pairs.json', () => {
  it('holds the same pairs as the mockups', () => {
    expect(JSON.parse(read('../contrast-pairs.json'))).toEqual(JSON.parse(read('../../../mockups/tools/contrast-pairs.json')));
  });
});
