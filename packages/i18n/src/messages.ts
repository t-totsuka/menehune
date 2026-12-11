// Dictionaries (messages/{locale}.json: flat dot-separated key -> copy). ja.json is the base
// language, so MessageKey is built from its keys; every other dictionary must have the same keys
// (checked here by the type of MESSAGES and at `pnpm check` by scripts/check-i18n.ts).
import en from '../messages/en.json' with { type: 'json' };
import ja from '../messages/ja.json' with { type: 'json' };
import type { Locale } from './locales';

export type MessageKey = keyof typeof ja;
export type Messages = Readonly<Record<MessageKey, string>>;
export type MessageArgs = Readonly<Record<string, string | number>>;

const MESSAGES: Readonly<Record<Locale, Messages>> = { ja, en };

export function loadMessages(locale: Locale): Messages {
  return MESSAGES[locale];
}
