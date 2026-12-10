// check-tokens: the web app's CSS must use design tokens only (design.md
// "DesignTokens / TokenChecks", 8.7). Moved from mockups/tools/check-tokens.mjs, same rules.
//
// Scope: every *.css (including *.module.css) under apps/web/src, except node_modules and .next.
// Token definitions live in tokens.css of this package, which is not under apps/web.
//
// Rules:
// - color-literal:    #hex, rgb()/rgba(), hsl()/hsla() (and the other CSS color functions),
//                     named colors (red, white, ...). Keywords such as transparent, currentColor,
//                     inherit are allowed.
// - length-literal:   non-zero px / rem / em values, including inside calc(). Zero with a unit (0px)
//                     is still zero and allowed. % and unitless numbers are not lengths here.
// - media-breakpoint: lengths in an @media prelude must be px values equal to a --bp-* token in
//                     tokens.css (CSS variables cannot be used in @media).
//
// Only declaration values and @media preludes are inspected: comments, strings, url() contents,
// selectors and property names are ignored. Custom property definitions (--x: 12px) are checked
// like any other declaration, because a literal there is an undeclared token.
//
// Output: one "file:line message" line per violation on stdout (file relative to the repository
// root); exit code 1 if there is at least one violation.
// Usage: node scripts/check-tokens.ts [cssDir tokens.css]   (run by `pnpm check`)
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP_DIRS = new Set(['node_modules', '.next']);

// CSS named colors (CSS Color 4), lower case. Not included: transparent, currentcolor, system colors.
const NAMED_COLORS = (
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown ' +
  'burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan ' +
  'darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid ' +
  'darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
  'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ' +
  'ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
  'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow ' +
  'lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
  'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine ' +
  'mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise ' +
  'mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab ' +
  'orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru ' +
  'pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown ' +
  'seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan ' +
  'teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
).split(' ');

// An identifier boundary: not part of a longer ident (so --color-red or red-500 do not match).
const IDENT_START = '(?<![\\w-])';
const IDENT_END = '(?![\\w-])';
const LENGTH = `${IDENT_START}(-?(?:\\d+\\.?\\d*|\\.\\d+))(px|rem|em)${IDENT_END}`;

const COLOR_LITERAL = new RegExp(
  `#[0-9a-fA-F]{3,8}${IDENT_END}` +
    `|${IDENT_START}(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\\(` +
    `|${IDENT_START}(?:${NAMED_COLORS.join('|')})${IDENT_END}`,
  'gi',
);
const LENGTH_LITERAL = new RegExp(LENGTH, 'gi');

/** 1-based line number of a character offset in src. */
const lineAt = (src: string, offset: number): number => src.slice(0, offset).split('\n').length;

/** Replaces every non-newline character with a space, so offsets and lines are kept. */
const blank = (s: string): string => s.replace(/[^\n]/g, ' ');

/** Blanks out comments, string contents and url(...) contents, keeping offsets. */
function mask(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, blank)
    .replace(/"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'/g, (s) => s[0] + blank(s.slice(1, -1)) + s.at(-1))
    .replace(/\burl\(([^)]*)\)/gi, (_s, inner: string) => `url(${blank(inner)})`);
}

interface Segment {
  kind: 'prelude' | 'declaration';
  text: string;
  start: number;
}

/** Splits masked CSS into preludes (text before `{`) and declarations (text before `;` or `}`). */
function segments(css: string): Segment[] {
  const out: Segment[] = [];
  let start = 0;
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    if (ch !== '{' && ch !== '}' && ch !== ';') continue;
    const text = css.slice(start, i);
    if (text.trim() !== '') out.push({ kind: ch === '{' ? 'prelude' : 'declaration', text, start });
    start = i + 1;
  }
  return out;
}

/** Every *.css file under dir (sorted), skipping node_modules and .next. */
function cssFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) {
      if (!SKIP_DIRS.has(name)) out.push(...cssFiles(abs));
    } else if (name.endsWith('.css')) {
      out.push(abs);
    }
  }
  return out;
}

/**
 * Returns the violations of the CSS under cssDir, one "file:line message" line each, with file
 * relative to displayRoot.
 */
export function checkTokens(cssDir: string, tokensPath: string, displayRoot: string): string[] {
  const violations: string[] = [];
  const rel = (abs: string): string => relative(displayRoot, abs).split(sep).join('/');
  const report = (file: string, line: number, message: string): void => {
    violations.push(`${file}:${Math.max(1, line)} ${message}`);
  };

  let breakpoints = new Set<number>();
  if (!existsSync(tokensPath)) {
    report(rel(tokensPath), 1, 'media-breakpoint: tokens.css not found (breakpoint tokens are read from it)');
  } else {
    const css = mask(readFileSync(tokensPath, 'utf8'));
    breakpoints = new Set([...css.matchAll(/--bp-[\w-]+\s*:\s*(\d+(?:\.\d+)?)px\s*[;}]/g)].map((m) => Number(m[1])));
    if (breakpoints.size === 0) report(rel(tokensPath), 1, 'media-breakpoint: no --bp-* breakpoint tokens found');
  }
  const shownBreakpoints = [...breakpoints].map((b) => `${b}px`).join(', ');

  for (const path of cssFiles(cssDir)) {
    const file = rel(path);
    const src = readFileSync(path, 'utf8');
    for (const seg of segments(mask(src))) {
      if (seg.kind === 'prelude') {
        // Selectors are not values; only @media preludes carry lengths that need checking.
        if (!/^\s*@media\b/i.test(seg.text)) continue;
        for (const m of seg.text.matchAll(LENGTH_LITERAL)) {
          if (m[2]?.toLowerCase() === 'px' && breakpoints.has(Number(m[1]))) continue;
          report(file, lineAt(src, seg.start + (m.index ?? 0)), `media-breakpoint: ${m[0]} is not a breakpoint token value (${shownBreakpoints})`);
        }
        continue;
      }
      const colon = seg.text.indexOf(':');
      if (colon < 0) continue;
      const valueStart = seg.start + colon + 1;
      const value = seg.text.slice(colon + 1);
      const prop = seg.text.slice(0, colon).trim();
      for (const m of value.matchAll(COLOR_LITERAL)) {
        const literal = m[0].endsWith('(') ? `${m[0]})` : m[0];
        report(file, lineAt(src, valueStart + (m.index ?? 0)), `color-literal: ${literal} in "${prop}" (use a color token)`);
      }
      for (const m of value.matchAll(LENGTH_LITERAL)) {
        if (Number(m[1]) === 0) continue;
        report(file, lineAt(src, valueStart + (m.index ?? 0)), `length-literal: ${m[0]} in "${prop}" (use a size token)`);
      }
    }
  }
  return violations;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const cssDir = process.argv[2] ?? join(repoRoot, 'apps/web/src');
  const tokens = process.argv[3] ?? fileURLToPath(new URL('../tokens.css', import.meta.url));
  const violations = checkTokens(cssDir, tokens, repoRoot);
  for (const v of violations) console.log(v);
  process.exitCode = violations.length > 0 ? 1 : 0;
}
