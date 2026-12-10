// One-time move of the mock dictionaries into the product dictionaries (design.md "辞書の移し方", 5.5).
//
// Reads mockups/assets/i18n/messages.{ja,en}.js (classic scripts that register
// window.MockMessages.{locale}) with node:vm against a fake window, keeps every key and its copy
// unchanged except the mock-only ones, adds the keys this spec needs, and writes
// messages/{locale}.json. mockups/ is only read.
//
// This was run once and its output is committed. From then on messages/*.json is the source of
// truth: later specs add keys there directly, so running this again would drop them. It
// therefore refuses to overwrite existing files unless --force is given.
//
// Usage: pnpm --filter @menehune/i18n import-mock-messages [--force]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const LANGS = ['ja', 'en'] as const;
type Lang = (typeof LANGS)[number];

export const MOCK_DIR = new URL('../../../mockups/assets/i18n/', import.meta.url);
export const MESSAGES_DIR = new URL('../messages/', import.meta.url);

/** Copy used only by the mockups' review pages (missing sample data, fictional data notice). */
export const EXCLUDED_KEYS: readonly string[] = ['error.missing-sample', 'footer.note'];

/** Keys this spec adds (design.md "本 spec で足すキー"). */
export const ADDED_MESSAGES: Readonly<Record<Lang, Readonly<Record<string, string>>>> = {
  ja: {
    'error.server': 'サーバでエラーが起きました。時間をおいてもう一度お試しください。',
    'error.rate-limited': 'アクセスが集中しています。時間をおいてもう一度お試しください。',
    'error.back-to-top': 'トップページへ',
    'pending.title': '準備中',
    'pending.body': 'このページは準備中です。公開まで、しばらくお待ちください。',
    'pending.section': 'この章の文面は準備中です。',
    'toggle.lang.not-saved': '言語を切り替えるには、ブラウザで Cookie の保存を許可してください。',
    'screen.attribution.field.name': '名前',
    'screen.attribution.field.provider': '提供元',
    'screen.attribution.field.license': 'ライセンス',
    'screen.attribution.field.link': '提供元のページ',
  },
  en: {
    'error.server': 'Something went wrong on the server. Please try again later.',
    'error.rate-limited': 'Too many requests. Please wait a moment and try again.',
    'error.back-to-top': 'Go to the top page',
    'pending.title': 'Coming soon',
    'pending.body': 'This page is not ready yet. Please check back later.',
    'pending.section': 'The text of this section is not ready yet.',
    'toggle.lang.not-saved': 'To switch the language, allow your browser to save cookies.',
    'screen.attribution.field.name': 'Name',
    'screen.attribution.field.provider': 'Provider',
    'screen.attribution.field.license': 'License',
    'screen.attribution.field.link': "Provider's page",
  },
};

/** Evaluates mockups/assets/i18n/messages.{lang}.js and returns its key -> copy entries in order. */
export function readMockMessages(lang: Lang): Record<string, string> {
  const file = new URL(`messages.${lang}.js`, MOCK_DIR);
  const window: { MockMessages?: Record<string, unknown> } = {};
  vm.runInContext(readFileSync(file, 'utf8'), vm.createContext({ window }), { filename: fileURLToPath(file), timeout: 5000 });
  const dict = window.MockMessages?.[lang];
  if (dict === null || typeof dict !== 'object') throw new Error(`${fileURLToPath(file)} does not register window.MockMessages.${lang}`);
  const out: Record<string, string> = {};
  for (const [key, copy] of Object.entries(dict)) {
    if (typeof copy !== 'string') throw new Error(`${fileURLToPath(file)}: "${key}" is not a string`);
    out[key] = copy;
  }
  return out;
}

/** The product dictionary for one language: moved keys (mock order), then the added keys. */
export function buildMessages(lang: Lang): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, copy] of Object.entries(readMockMessages(lang))) {
    if (!EXCLUDED_KEYS.includes(key)) out[key] = copy;
  }
  for (const [key, copy] of Object.entries(ADDED_MESSAGES[lang])) {
    if (key in out) throw new Error(`added key "${key}" already exists in the mock dictionary`);
    out[key] = copy;
  }
  return out;
}

function main(argv: readonly string[]): void {
  const force = argv.includes('--force');
  for (const lang of LANGS) {
    const target = new URL(`${lang}.json`, MESSAGES_DIR);
    if (existsSync(target) && !force) {
      console.error(`${fileURLToPath(target)} exists; messages/*.json is now the source of truth (use --force to overwrite)`);
      process.exitCode = 1;
      return;
    }
  }
  for (const lang of LANGS) {
    const target = new URL(`${lang}.json`, MESSAGES_DIR);
    const messages = buildMessages(lang);
    writeFileSync(target, `${JSON.stringify(messages, null, 2)}\n`);
    console.log(`${fileURLToPath(target)}: ${Object.keys(messages).length} keys`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
