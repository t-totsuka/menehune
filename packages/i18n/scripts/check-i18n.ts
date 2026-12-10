// check-i18n: static check of the dictionaries messages/*.json (design.md "I18nCheck", 5.2, 5.3).
//
// Checks:
// - every locale of LOCALES has messages/{locale}.json, and every file belongs to a listed locale
// - each file is a JSON object of non-empty string messages
// - every key matches the key format (dot-separated lowercase letters, digits and hyphens, starting
//   with a category: at least two segments)
// - every language has exactly the key set of the base language (ja.json): keys missing from a
//   language and keys only that language has are both named
// Unused keys are not reported (later specs add keys before they use them); keys used by the code
// are kept in the dictionaries by the MessageKey type.
//
// Output: one "file: message" line per violation on stdout; exit code 1 if there is at least one.
// Usage: node scripts/check-i18n.ts [messagesDir]   (run by `pnpm check`; Node 24 strips the types)
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LOCALE, LOCALES } from '../src/locales.ts';

export const KEY_FORMAT = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

type Dictionary = { file: string; entries: [string, unknown][] };

function load(dir: string, file: string, out: string[]): Dictionary | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  } catch (err) {
    out.push(`${file}: not a JSON object of messages (${err instanceof Error ? err.message : String(err)})`);
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    out.push(`${file}: not a JSON object of messages`);
    return null;
  }
  return { file, entries: Object.entries(parsed) };
}

/** Returns the violations of the dictionaries in `dir`, one "file: message" line each. */
export function checkMessages(dir: string, locales: readonly string[] = LOCALES, base: string = DEFAULT_LOCALE): string[] {
  const out: string[] = [];
  const present = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : [];

  for (const locale of locales) {
    if (!present.includes(`${locale}.json`)) out.push(`${locale}.json: dictionary of locale "${locale}" (LOCALES) does not exist`);
  }
  for (const file of present) {
    const locale = file.slice(0, -'.json'.length);
    if (!locales.includes(locale)) out.push(`${file}: locale "${locale}" is not in LOCALES`);
  }

  const dicts = new Map<string, Dictionary>();
  for (const locale of locales) {
    if (!present.includes(`${locale}.json`)) continue;
    const dict = load(dir, `${locale}.json`, out);
    if (dict) dicts.set(locale, dict);
  }

  for (const { file, entries } of dicts.values()) {
    for (const [key, message] of entries) {
      if (!KEY_FORMAT.test(key)) out.push(`${file}: key "${key}" does not match the key format ${KEY_FORMAT}`);
      if (typeof message !== 'string') out.push(`${file}: key "${key}" has a non-string message`);
      else if (message.trim() === '') out.push(`${file}: key "${key}" has an empty message`);
    }
  }

  const baseDict = dicts.get(base);
  if (baseDict) {
    const baseKeys = new Set(baseDict.entries.map(([key]) => key));
    for (const [locale, { file, entries }] of dicts) {
      if (locale === base) continue;
      const keys = new Set(entries.map(([key]) => key));
      for (const key of baseKeys) if (!keys.has(key)) out.push(`${file}: key "${key}" of ${baseDict.file} is missing`);
      for (const key of keys) if (!baseKeys.has(key)) out.push(`${file}: key "${key}" is not in ${baseDict.file}`);
    }
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? fileURLToPath(new URL('../messages/', import.meta.url));
  const violations = checkMessages(dir);
  for (const line of violations) console.log(line);
  process.exitCode = violations.length > 0 ? 1 : 0;
}
