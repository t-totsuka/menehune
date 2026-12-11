// 8.6: contrast of every token pair in both themes, and identical dark blocks.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkContrast, contrastRatio, parseColor } from './check-contrast.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Writes tokens.css and contrast-pairs.json into a temp dir and returns their paths. */
function fixture(css: string, pairs: unknown): { tokens: string; pairs: string } {
  const dir = mkdtempSync(join(tmpdir(), 'check-contrast-'));
  dirs.push(dir);
  const files = { tokens: join(dir, 'tokens.css'), pairs: join(dir, 'contrast-pairs.json') };
  writeFileSync(files.tokens, css);
  writeFileSync(files.pairs, typeof pairs === 'string' ? pairs : JSON.stringify(pairs, null, 2));
  return files;
}

const css = (light: string, dark: string, darkAttr = dark): string => `:root {
  --palette-black: #000000;
  --palette-white: #ffffff;
  --palette-grey: #777777;
${light}
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
${dark}
  }
}

:root[data-theme="dark"] {
${darkAttr}
}
`;

const GOOD = css(
  '  --color-text: var(--palette-black);\n  --color-bg: var(--palette-white);',
  '    --color-text: var(--palette-white);\n    --color-bg: var(--palette-black);',
);
const PAIR = { fg: '--color-text', bg: '--color-bg', min: 4.5, themes: ['light', 'dark'] };

describe('color math', () => {
  it('parses hex and rgb() colors', () => {
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('#00000080')?.a).toBeCloseTo(128 / 255);
    expect(parseColor('rgb(11 16 38 / 0.14)')).toEqual({ r: 11, g: 16, b: 38, a: 0.14 });
    expect(parseColor('rgba(255, 0, 0, 0.5)')).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
    expect(parseColor('rgb(100% 0% 0%)')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor('red')).toBeNull();
    expect(parseColor('hsl(0 0% 0%)')).toBeNull();
  });

  it('computes WCAG 2.1 contrast ratios', () => {
    const black = parseColor('#000')!;
    const white = parseColor('#fff')!;
    expect(contrastRatio(black, white)).toBeCloseTo(21);
    expect(contrastRatio(white, black)).toBeCloseTo(21);
    expect(contrastRatio(parseColor('#777')!, white)).toBeCloseTo(4.48, 2);
  });
});

describe('checkContrast', () => {
  it('passes when every pair is above its minimum in both themes', () => {
    const f = fixture(GOOD, [PAIR]);
    expect(checkContrast(f.tokens, f.pairs).violations).toEqual([]);
  });

  it('names a pair that is below its minimum, with the theme', () => {
    const low = css(
      '  --color-text: var(--palette-grey);\n  --color-bg: var(--palette-white);',
      '    --color-text: var(--palette-white);\n    --color-bg: var(--palette-black);',
    );
    const f = fixture(low, [PAIR]);
    expect(checkContrast(f.tokens, f.pairs).violations).toEqual([
      'contrast-pairs.json:2 contrast --color-text on --color-bg (theme light): 4.48:1 is below 4.5:1 (#777777 on #ffffff)',
    ]);
  });

  it('checks the dark theme with the dark values', () => {
    const f = fixture(GOOD.replaceAll('--color-bg: var(--palette-black)', '--color-bg: var(--palette-white)'), [PAIR]);
    expect(checkContrast(f.tokens, f.pairs).violations).toEqual([
      'contrast-pairs.json:2 contrast --color-text on --color-bg (theme dark): 1.00:1 is below 4.5:1 (#ffffff on #ffffff)',
    ]);
  });

  it('reports a difference between the two dark blocks', () => {
    const f = fixture(
      css(
        '  --color-text: var(--palette-black);\n  --color-bg: var(--palette-white);',
        '    --color-text: var(--palette-white);\n    --color-bg: var(--palette-black);',
        '  --color-text: var(--palette-grey);\n  --color-bg: var(--palette-black);\n  --color-extra: var(--palette-grey);',
      ),
      [PAIR],
    );
    expect(checkContrast(f.tokens, f.pairs).violations).toEqual([
      'tokens.css:17 dark-mismatch --color-text: "var(--palette-grey)" here, "var(--palette-white)" in the prefers-color-scheme: dark block (line 11)',
      'tokens.css:19 dark-mismatch --color-extra is in :root[data-theme="dark"] but not in the prefers-color-scheme: dark block',
    ]);
  });

  it('rejects translucent, unknown and circular tokens', () => {
    const f = fixture(
      css(
        '  --color-text: rgb(0 0 0 / 0.5);\n  --color-bg: var(--color-loop);\n  --color-loop: var(--color-bg);',
        '',
      ),
      [PAIR, { fg: '--color-none', bg: '--palette-white', min: 3, themes: ['light'] }],
    );
    const lines = checkContrast(f.tokens, f.pairs).violations;
    expect(lines).toContain('contrast-pairs.json:2 contrast light --color-text on --color-bg: --color-text is translucent (alpha 0.5); contrast needs an opaque color: rgb(0 0 0 / 0.5)');
    expect(lines.some((l) => l.includes('circular var() reference --color-bg -> --color-loop -> --color-bg'))).toBe(true);
    expect(lines).toContain('contrast-pairs.json:11 contrast light --color-none on --palette-white: unknown token --color-none');
  });

  it('rejects malformed pairs', () => {
    const f = fixture(GOOD, [{ fg: 'color-text', bg: '--color-bg', min: 5, themes: ['sepia'] }]);
    expect(checkContrast(f.tokens, f.pairs).violations).toEqual([
      'contrast-pairs.json:2 invalid-pair #1: fg must be a custom property name, got "color-text"',
      'contrast-pairs.json:2 invalid-pair #1: min must be 4.5 or 3, got 5',
      'contrast-pairs.json:2 invalid-pair #1: unknown theme "sepia" (use "light" or "dark")',
    ]);
  });

  it('reports missing theme blocks', () => {
    const f = fixture(':root { --color-text: #000; --color-bg: #fff; }\n', [{ ...PAIR, themes: ['light'] }]);
    expect(checkContrast(f.tokens, f.pairs).violations).toEqual([
      'tokens.css:1 dark block "@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ... } }" not found',
      'tokens.css:1 dark block \':root[data-theme="dark"] { ... }\' not found',
    ]);
  });

  it('passes on the real tokens', () => {
    const tokens = fileURLToPath(new URL('../tokens.css', import.meta.url));
    const pairs = fileURLToPath(new URL('../contrast-pairs.json', import.meta.url));
    const result = checkContrast(tokens, pairs);
    expect(result.violations).toEqual([]);
    expect(result.results).toHaveLength(64 * 2);
  });
});

describe('check-contrast CLI', () => {
  const script = fileURLToPath(new URL('./check-contrast.ts', import.meta.url));
  const run = (args: string[]): { code: number; stdout: string } => {
    try {
      return { code: 0, stdout: execFileSync(process.execPath, [script, ...args], { encoding: 'utf8', stdio: 'pipe' }) };
    } catch (err) {
      const e = err as { status: number; stdout: string };
      return { code: e.status, stdout: e.stdout };
    }
  };

  it('exits 0 on the real tokens', () => {
    expect(run([])).toEqual({ code: 0, stdout: '' });
  });

  it('exits 1 and prints the pair that lacks contrast', () => {
    const f = fixture(GOOD.replace('--color-text: var(--palette-black)', '--color-text: var(--palette-grey)'), [PAIR]);
    const { code, stdout } = run([f.tokens, f.pairs]);
    expect(code).toBe(1);
    expect(stdout).toContain('--color-text on --color-bg (theme light): 4.48:1 is below 4.5:1');
  });
});
