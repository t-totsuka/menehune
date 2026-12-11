// 2.3: the dictionary check reports each violation as "file: message" and fails on any.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkMessages } from './check-i18n.ts';

const dirs: string[] = [];

/** A messages/ directory holding the given dictionaries (objects are written as JSON). */
function fixture(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'check-i18n-'));
  dirs.push(dir);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const LOCALES = ['ja', 'en'] as const;

describe('checkMessages', () => {
  it('passes on matching dictionaries', () => {
    const dir = fixture({ 'ja.json': { 'nav.calendar': 'カレンダー' }, 'en.json': { 'nav.calendar': 'Calendar' } });
    expect(checkMessages(dir, LOCALES)).toEqual([]);
  });

  it('names a key that only one language has', () => {
    const dir = fixture({
      'ja.json': { 'nav.calendar': 'カレンダー', 'nav.only-ja': '日本語だけ' },
      'en.json': { 'nav.calendar': 'Calendar', 'nav.only-en': 'English only' },
    });
    expect(checkMessages(dir, LOCALES)).toEqual([
      'en.json: key "nav.only-ja" of ja.json is missing',
      'en.json: key "nav.only-en" is not in ja.json',
    ]);
  });

  it('names a key that breaks the key format', () => {
    const bad = ['Nav.calendar', 'calendar', 'nav..calendar', 'nav.calendar_month', 'nav.カレンダー', '.nav', 'nav.'];
    const dict = Object.fromEntries(bad.map((k) => [k, 'x']));
    const lines = checkMessages(fixture({ 'ja.json': dict, 'en.json': dict }), LOCALES);
    for (const key of bad) {
      expect(lines).toContain(`ja.json: key "${key}" does not match the key format /^[a-z0-9-]+(\\.[a-z0-9-]+)+$/`);
      expect(lines).toContain(`en.json: key "${key}" does not match the key format /^[a-z0-9-]+(\\.[a-z0-9-]+)+$/`);
    }
    expect(lines).toHaveLength(bad.length * 2);
  });

  it('rejects empty and non-string values', () => {
    const dir = fixture({
      'ja.json': { 'nav.a': '', 'nav.b': '  ', 'nav.c': 3 },
      'en.json': { 'nav.a': 'A', 'nav.b': 'B', 'nav.c': 'C' },
    });
    expect(checkMessages(dir, LOCALES)).toEqual([
      'ja.json: key "nav.a" has an empty message',
      'ja.json: key "nav.b" has an empty message',
      'ja.json: key "nav.c" has a non-string message',
    ]);
  });

  it('requires the dictionary files to match the locale list', () => {
    const dir = fixture({ 'ja.json': { 'nav.a': 'A' }, 'fr.json': { 'nav.a': 'A' } });
    expect(checkMessages(dir, LOCALES)).toEqual([
      'en.json: dictionary of locale "en" (LOCALES) does not exist',
      'fr.json: locale "fr" is not in LOCALES',
    ]);
  });

  it('reports a broken file', () => {
    const dir = fixture({ 'ja.json': { 'nav.a': 'A' }, 'en.json': '{ broken', });
    const lines = checkMessages(dir, LOCALES);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^en\.json: not a JSON object of messages \(/);
    expect(checkMessages(fixture({ 'ja.json': { 'nav.a': 'A' }, 'en.json': ['x'] }), LOCALES)).toEqual([
      'en.json: not a JSON object of messages',
    ]);
  });

  it('passes on the real dictionaries', () => {
    expect(checkMessages(fileURLToPath(new URL('../messages/', import.meta.url)), LOCALES)).toEqual([]);
  });
});

describe('check-i18n CLI', () => {
  const script = fileURLToPath(new URL('./check-i18n.ts', import.meta.url));
  const run = (dir?: string): { code: number; stdout: string } => {
    try {
      const stdout = execFileSync(process.execPath, dir ? [script, dir] : [script], { encoding: 'utf8', stdio: 'pipe' });
      return { code: 0, stdout };
    } catch (err) {
      const e = err as { status: number; stdout: string };
      return { code: e.status, stdout: e.stdout };
    }
  };

  it('exits 0 on the real dictionaries', () => {
    expect(run()).toEqual({ code: 0, stdout: '' });
  });

  it('prints one line per violation and exits 1', () => {
    const dir = fixture({ 'ja.json': { 'nav.a': 'A', 'Bad': 'x' }, 'en.json': { 'nav.a': 'A', 'Bad': 'x', 'nav.b': 'B' } });
    const { code, stdout } = run(dir);
    expect(code).toBe(1);
    expect(stdout.trimEnd().split('\n')).toEqual([
      'ja.json: key "Bad" does not match the key format /^[a-z0-9-]+(\\.[a-z0-9-]+)+$/',
      'en.json: key "Bad" does not match the key format /^[a-z0-9-]+(\\.[a-z0-9-]+)+$/',
      'en.json: key "nav.b" is not in ja.json',
    ]);
  });
});
