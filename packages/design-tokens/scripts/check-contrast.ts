// check-contrast: WCAG 2.1 contrast ratios of the token pairs in contrast-pairs.json, in both
// themes, and identical values in the two dark blocks of tokens.css (design.md
// "DesignTokens / TokenChecks", 8.6). Moved from mockups/tools/check-contrast.mjs.
//
// tokens.css has three theme blocks:
//   light      :root { ... }
//   dark       @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ... } }
//   dark-attr  :root[data-theme="dark"] { ... }
// The two dark blocks must declare exactly the same properties with the same values.
// A theme's values are the light block overlaid with its dark block (palette values live in :root
// only). var(--x[, fallback]) is resolved recursively within that theme; cycles are violations.
//
// Colors: #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba() (comma or space syntax, % allowed).
// A translucent color (alpha < 1) is a violation: its contrast depends on what lies beneath, so a
// pair must use opaque tokens. Anything else (gradients, named colors, hsl()) is reported as
// unparsable rather than guessed.
//
// contrast-pairs.json: an array of { fg, bg, min: 4.5 | 3, themes: ('light' | 'dark')[] }.
// 4.5 for body text, 3 for large text, icons, borders and focus indicators.
//
// Output: one "file:line message" line per violation on stdout (pair violations point at the
// pair's line in contrast-pairs.json, dark-block mismatches at tokens.css). The result of every
// pair and theme ("OK|NG theme fg on bg ratio (min N)") goes to stderr. Exit code 1 if there is at
// least one violation.
// Usage: node scripts/check-contrast.ts [tokens.css contrast-pairs.json]   (run by `pnpm check`)
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

type Theme = 'light' | 'dark';
const THEMES: readonly Theme[] = ['light', 'dark'];
const MINS: readonly number[] = [4.5, 3];

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

interface ContrastPair {
  fg: string;
  bg: string;
  min: number;
  themes: Theme[];
}

// ---------------------------------------------------------------- color math

const NUMBER = /^(-?\d*\.?\d+)(%?)$/;

export function parseColor(raw: string): Rgba | null {
  const s = raw.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (hex?.[1]) {
    let h = hex[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join('');
    const n = (i: number): number => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  const fn = /^rgba?\(\s*([^)]*)\)$/.exec(s);
  if (!fn) return null;
  const body = (fn[1] ?? '').trim();
  let parts: string[];
  let alpha: string | undefined;
  if (body.includes(',')) {
    parts = body.split(',').map((p) => p.trim());
    if (parts.length === 4) alpha = parts.pop();
  } else {
    const [main = '', a, ...rest] = body.split('/');
    if (rest.length > 0) return null;
    parts = main.trim().split(/\s+/);
    alpha = a?.trim();
  }
  if (parts.length !== 3) return null;
  const channel = (p: string): number => {
    const m = NUMBER.exec(p);
    if (!m?.[1]) return NaN;
    const v = m[2] ? (parseFloat(m[1]) * 255) / 100 : parseFloat(m[1]);
    return Math.min(255, Math.max(0, v));
  };
  const [r = NaN, g = NaN, b = NaN] = parts.map(channel);
  let a = 1;
  if (alpha !== undefined) {
    const m = NUMBER.exec(alpha);
    if (!m?.[1]) return null;
    a = Math.min(1, Math.max(0, m[2] ? parseFloat(m[1]) / 100 : parseFloat(m[1])));
  }
  if ([r, g, b].some(Number.isNaN)) return null;
  return { r, g, b, a };
}

/** WCAG 2.1 relative luminance. */
export function relativeLuminance(c: Rgba): number {
  const lin = (v: number): number => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** WCAG 2.1 contrast ratio (1..21), order independent. */
export function contrastRatio(a: Rgba, b: Rgba): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// ---------------------------------------------------------------- tokens.css parsing

interface Decl {
  value: string;
  line: number;
}
interface Block {
  line: number;
  decls: Map<string, Decl>;
}
type BlockKind = 'light' | 'darkMedia' | 'darkAttr';

/** Replaces comments with spaces, keeping newlines (so offsets and line numbers stay valid). */
const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));

const norm = (s: string): string => s.replace(/\s+/g, ' ').replace(/'/g, '"').trim();

/** Finds the light, dark (media) and dark (attribute) blocks. */
function parseThemeBlocks(css: string): Partial<Record<BlockKind, Block>> {
  const src = stripComments(css);
  const lineAt = (i: number): number => src.slice(0, i).split('\n').length;
  const out: Partial<Record<BlockKind, Block>> = {};
  const stack: string[] = [];
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') {
      const prelude = norm(src.slice(start, i).split(/[;}]/).pop() ?? '');
      stack.push(prelude);
      const bodyStart = i + 1;
      const parent = stack.length >= 2 ? (stack[stack.length - 2] ?? '') : '';
      let kind: BlockKind | null = null;
      if (stack.length === 1 && prelude === ':root') kind = 'light';
      else if (stack.length === 1 && prelude === ':root[data-theme="dark"]') kind = 'darkAttr';
      else if (stack.length === 2 && prelude === ':root:not([data-theme="light"])' && /^@media\b.*prefers-color-scheme\s*:\s*dark/.test(parent)) kind = 'darkMedia';
      if (kind) {
        const end = src.indexOf('}', bodyStart);
        const body = src.slice(bodyStart, end < 0 ? src.length : end);
        const block = out[kind] ?? { line: lineAt(i), decls: new Map<string, Decl>() };
        let offset = bodyStart;
        for (const piece of body.split(';')) {
          const m = /^(\s*)([-\w]+)\s*:([\s\S]*)$/.exec(piece);
          if (m?.[2] && m[3] !== undefined) block.decls.set(m[2], { value: norm(m[3]), line: lineAt(offset + (m[1]?.length ?? 0)) });
          offset += piece.length + 1;
        }
        out[kind] = block;
      }
      start = i + 1;
    } else if (ch === '}') {
      stack.pop();
      start = i + 1;
    } else if (ch === ';' && stack.length === 0) {
      start = i + 1;
    }
  }
  return out;
}

type Resolved = { value: string } | { error: string };

/** Resolves a token to an opaque color within one theme. */
function resolveToken(name: string, theme: Map<string, Decl>): { color: Rgba; value: string } | { error: string } {
  const seen: string[] = [];
  const expand = (value: string): Resolved => {
    let out = '';
    let rest = value;
    for (;;) {
      const i = rest.indexOf('var(');
      if (i < 0) return { value: out + rest };
      out += rest.slice(0, i);
      let depth = 0;
      let j = i + 3;
      for (; j < rest.length; j++) {
        if (rest[j] === '(') depth++;
        else if (rest[j] === ')' && --depth === 0) break;
      }
      const inner = rest.slice(i + 4, j);
      const comma = inner.indexOf(',');
      const ref = (comma < 0 ? inner : inner.slice(0, comma)).trim();
      const fallback = comma < 0 ? undefined : inner.slice(comma + 1).trim();
      const r = lookup(ref, fallback);
      if ('error' in r) return r;
      out += r.value;
      rest = rest.slice(j + 1);
    }
  };
  const lookup = (ref: string, fallback: string | undefined): Resolved => {
    if (seen.includes(ref)) return { error: `circular var() reference ${[...seen, ref].join(' -> ')}` };
    const d = theme.get(ref);
    if (!d) {
      if (fallback !== undefined) return expand(fallback);
      return { error: ref === name ? `unknown token ${ref}` : `unknown token ${ref} (referenced from ${name})` };
    }
    seen.push(ref);
    const r = expand(d.value);
    seen.pop();
    return r;
  };
  const r = lookup(name, undefined);
  if ('error' in r) return r;
  const color = parseColor(r.value);
  if (!color) return { error: `${name} is not a parsable color: ${r.value}` };
  if (color.a < 1) return { error: `${name} is translucent (alpha ${+color.a.toFixed(3)}); contrast needs an opaque color: ${r.value}` };
  return { color, value: r.value };
}

// ---------------------------------------------------------------- contrast-pairs.json

/** Line number of the start of each top-level array element. */
function elementLines(text: string): number[] {
  const lines: number[] = [];
  let depth = 0;
  let line = 1;
  let inString = false;
  let expectElement = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    if (ch === '\n') line++;
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (depth === 1 && expectElement && !/\s/.test(ch)) {
      lines.push(line);
      expectElement = false;
    }
    if (ch === '"') inString = true;
    else if (ch === '[' || ch === '{') {
      depth++;
      if (depth === 1) expectElement = true;
    } else if (ch === ']' || ch === '}') depth--;
    else if (ch === ',' && depth === 1) expectElement = true;
  }
  return lines;
}

// ---------------------------------------------------------------- check

export interface ContrastResult {
  /** "file:line message" lines (file is the base name). */
  violations: string[];
  /** "OK|NG theme fg on bg ..." per pair and theme. */
  results: string[];
}

export function checkContrast(tokensPath: string, pairsPath: string): ContrastResult {
  const violations: string[] = [];
  const results: string[] = [];
  const tokensFile = basename(tokensPath);
  const pairsFile = basename(pairsPath);
  const report = (file: string, line: number, message: string): void => {
    violations.push(`${file}:${Math.max(1, line)} ${message}`);
  };

  if (!existsSync(tokensPath)) report(tokensFile, 1, 'file not found');
  if (!existsSync(pairsPath)) report(pairsFile, 1, 'file not found');
  if (violations.length > 0) return { violations, results };

  const blocks = parseThemeBlocks(readFileSync(tokensPath, 'utf8'));
  if (!blocks.light) report(tokensFile, 1, 'light block ":root { ... }" not found');
  if (!blocks.darkMedia) report(tokensFile, 1, 'dark block "@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ... } }" not found');
  if (!blocks.darkAttr) report(tokensFile, 1, 'dark block \':root[data-theme="dark"] { ... }\' not found');

  // The two dark blocks must be identical.
  if (blocks.darkMedia && blocks.darkAttr) {
    const media = blocks.darkMedia;
    const attr = blocks.darkAttr;
    for (const [prop, d] of attr.decls) {
      const m = media.decls.get(prop);
      if (!m) report(tokensFile, d.line, `dark-mismatch ${prop} is in :root[data-theme="dark"] but not in the prefers-color-scheme: dark block`);
      else if (m.value !== d.value) report(tokensFile, d.line, `dark-mismatch ${prop}: "${d.value}" here, "${m.value}" in the prefers-color-scheme: dark block (line ${m.line})`);
    }
    for (const [prop, m] of media.decls) {
      if (!attr.decls.has(prop)) report(tokensFile, m.line, `dark-mismatch ${prop} is in the prefers-color-scheme: dark block but not in :root[data-theme="dark"]`);
    }
  }

  const light = new Map(blocks.light?.decls ?? []);
  const dark = new Map([...light, ...((blocks.darkMedia ?? blocks.darkAttr)?.decls ?? [])]);
  const themes: Record<Theme, Map<string, Decl>> = { light, dark };

  const text = readFileSync(pairsPath, 'utf8');
  let pairs: unknown;
  try {
    pairs = JSON.parse(text);
  } catch (e) {
    report(pairsFile, 1, `invalid JSON: ${e instanceof Error ? e.message : String(e)}`);
    return { violations, results };
  }
  if (!Array.isArray(pairs)) {
    report(pairsFile, 1, 'must be an array of { fg, bg, min, themes }');
    return { violations, results };
  }
  const lines = elementLines(text);
  pairs.forEach((raw: unknown, i: number) => {
    const line = lines[i] ?? 1;
    const p = (raw ?? {}) as Partial<Record<keyof ContrastPair, unknown>>;
    let ok = true;
    const bad = (msg: string): void => {
      report(pairsFile, line, `invalid-pair #${i + 1}: ${msg}`);
      ok = false;
    };
    if (typeof p.fg !== 'string' || !p.fg.startsWith('--')) bad(`fg must be a custom property name, got ${JSON.stringify(p.fg)}`);
    if (typeof p.bg !== 'string' || !p.bg.startsWith('--')) bad(`bg must be a custom property name, got ${JSON.stringify(p.bg)}`);
    if (typeof p.min !== 'number' || !MINS.includes(p.min)) bad(`min must be 4.5 or 3, got ${JSON.stringify(p.min)}`);
    if (!Array.isArray(p.themes) || p.themes.length === 0) bad('themes must be a non-empty array of "light" | "dark"');
    else for (const t of p.themes as unknown[]) if (!THEMES.includes(t as Theme)) bad(`unknown theme ${JSON.stringify(t)} (use "light" or "dark")`);
    if (!ok) return;
    const pair = p as ContrastPair;
    for (const theme of pair.themes) {
      const fg = resolveToken(pair.fg, themes[theme]);
      const bg = resolveToken(pair.bg, themes[theme]);
      const label = `${theme} ${pair.fg} on ${pair.bg}`;
      if ('error' in fg || 'error' in bg) {
        for (const r of [fg, bg]) if ('error' in r) report(pairsFile, line, `contrast ${label}: ${r.error}`);
        results.push(`NG ${label} unresolved (min ${pair.min})`);
        continue;
      }
      const ratio = contrastRatio(fg.color, bg.color);
      const shown = ratio.toFixed(2);
      if (ratio >= pair.min) {
        results.push(`OK ${label} ${shown} (min ${pair.min}) ${fg.value} / ${bg.value}`);
      } else {
        results.push(`NG ${label} ${shown} (min ${pair.min}) ${fg.value} / ${bg.value}`);
        report(pairsFile, line, `contrast ${pair.fg} on ${pair.bg} (theme ${theme}): ${shown}:1 is below ${pair.min}:1 (${fg.value} on ${bg.value})`);
      }
    }
  });
  return { violations, results };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tokens = process.argv[2] ?? fileURLToPath(new URL('../tokens.css', import.meta.url));
  const pairs = process.argv[3] ?? fileURLToPath(new URL('../contrast-pairs.json', import.meta.url));
  const { violations, results } = checkContrast(tokens, pairs);
  for (const r of results) console.error(r);
  for (const v of violations) console.log(v);
  console.error(`check-contrast: ${results.length} pair/theme results, ${violations.length} violation(s)`);
  process.exitCode = violations.length > 0 ? 1 : 0;
}
