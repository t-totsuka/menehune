// 8.7: web CSS uses tokens only; @media widths equal the breakpoint tokens.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkTokens } from './check-tokens.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const TOKENS = ':root {\n  --bp-sm: 600px;\n  --bp-md: 960px;\n  --space-md: 1rem;\n}\n';

/** A temp root with tokens.css and the given files under src/. */
function fixture(files: Record<string, string>): { root: string; src: string; tokens: string } {
  const root = mkdtempSync(join(tmpdir(), 'check-tokens-'));
  dirs.push(root);
  const tokens = join(root, 'tokens.css');
  writeFileSync(tokens, TOKENS);
  for (const [rel, content] of Object.entries(files)) {
    const path = join(root, 'src', rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return { root, src: join(root, 'src'), tokens };
}

const check = (files: Record<string, string>): string[] => {
  const f = fixture(files);
  return checkTokens(f.src, f.tokens, f.root);
};

describe('checkTokens', () => {
  it('passes on CSS that uses tokens only', () => {
    expect(
      check({
        'a.module.css': [
          '.a { color: var(--color-text); padding: var(--space-md) 0; margin: 0px; width: 100%; }',
          '.b { background: transparent; border-color: currentColor; line-height: 1.5; }',
          '.c { background: url("red.png"); font-family: "white"; } /* #fff 10px */',
          '.d { grid-template-columns: repeat(2, 1fr); color: var(--color-red-ish); }',
          '@media (min-width: 600px) { .e { display: none; } }',
          '@media (max-width: 959.98px), (min-width: 960px) { .f { display: block; } }',
        ].join('\n'),
      }),
    ).toEqual(['src/a.module.css:6 media-breakpoint: 959.98px is not a breakpoint token value (600px, 960px)']);
  });

  it('names literal colors with their place', () => {
    expect(
      check({
        'styles/base.css': '.a {\n  color: #fff;\n  background: rgb(0 0 0 / 0.5);\n  border-color: red;\n  outline-color: hsl(0 0% 0%);\n}\n',
      }),
    ).toEqual([
      'src/styles/base.css:2 color-literal: #fff in "color" (use a color token)',
      'src/styles/base.css:3 color-literal: rgb() in "background" (use a color token)',
      'src/styles/base.css:4 color-literal: red in "border-color" (use a color token)',
      'src/styles/base.css:5 color-literal: hsl() in "outline-color" (use a color token)',
    ]);
  });

  it('names non-zero lengths, also inside calc() and custom properties', () => {
    expect(check({ 'x.module.css': '.a { margin: 8px; padding: calc(var(--space-md) + 0.5rem); --gap: 2em; top: -1px; }' })).toEqual([
      'src/x.module.css:1 length-literal: 8px in "margin" (use a size token)',
      'src/x.module.css:1 length-literal: 0.5rem in "padding" (use a size token)',
      'src/x.module.css:1 length-literal: 2em in "--gap" (use a size token)',
      'src/x.module.css:1 length-literal: -1px in "top" (use a size token)',
    ]);
  });

  it('requires @media widths to be breakpoint token values in px', () => {
    expect(check({ 'm.css': '@media (min-width: 700px) {}\n@media (min-width: 37.5rem) {}\n@media (min-width: 960px) {}\n' })).toEqual([
      'src/m.css:1 media-breakpoint: 700px is not a breakpoint token value (600px, 960px)',
      'src/m.css:2 media-breakpoint: 37.5rem is not a breakpoint token value (600px, 960px)',
    ]);
  });

  it('scans nested directories and skips node_modules and .next', () => {
    expect(
      check({
        'components/shell/Header.module.css': '.a { color: blue; }',
        'node_modules/x/y.css': '.a { color: blue; }',
        '.next/z.css': '.a { color: blue; }',
        'page.tsx': 'const c = "#fff";',
      }),
    ).toEqual(['src/components/shell/Header.module.css:1 color-literal: blue in "color" (use a color token)']);
  });

  it('passes when there is no CSS yet', () => {
    expect(check({})).toEqual([]);
  });

  it('reports a tokens.css without breakpoint tokens', () => {
    const f = fixture({});
    writeFileSync(f.tokens, ':root { --space-md: 1rem; }');
    expect(checkTokens(f.src, f.tokens, f.root)).toEqual(['tokens.css:1 media-breakpoint: no --bp-* breakpoint tokens found']);
  });
});

describe('check-tokens CLI', () => {
  const script = fileURLToPath(new URL('./check-tokens.ts', import.meta.url));
  const run = (args: string[]): { code: number; stdout: string } => {
    try {
      return { code: 0, stdout: execFileSync(process.execPath, [script, ...args], { encoding: 'utf8', stdio: 'pipe' }) };
    } catch (err) {
      const e = err as { status: number; stdout: string };
      return { code: e.status, stdout: e.stdout };
    }
  };

  it('exits 0 on the web CSS of the repository', () => {
    expect(run([])).toEqual({ code: 0, stdout: '' });
  });

  it('exits 1 and prints the literal color of a sample CSS', () => {
    const f = fixture({ 'bad.module.css': '.a { color: #123456; }' });
    const { code, stdout } = run([f.src, f.tokens]);
    expect(code).toBe(1);
    expect(stdout).toContain('bad.module.css:1 color-literal: #123456 in "color" (use a color token)');
  });
});
