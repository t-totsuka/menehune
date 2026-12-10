// Message lookup with {name} substitution (no plural or ICU syntax, as in the mockups).
// Use it for fixed copy only: text written by users is shown as it is and never passed to t (4.5).
import type { MessageArgs, MessageKey, Messages } from './messages';

export type Translator = (key: MessageKey, args?: MessageArgs) => string;

const PLACEHOLDER = /\{([^{}]+)\}/g;

const isDevelopment = (): boolean => globalThis.process?.env?.['NODE_ENV'] !== 'production';

/**
 * A key missing at run time (a value that bypassed the MessageKey type) renders as ⟦key⟧ and
 * warns during development. It does not fall back to another language, so gaps stay visible.
 */
export function createTranslator(messages: Messages): Translator {
  return (key, args) => {
    const template = Object.hasOwn(messages, key) ? messages[key] : undefined;
    if (template === undefined) {
      if (isDevelopment()) console.warn(`[i18n] missing message key "${key}"`);
      return `⟦${key}⟧`;
    }
    if (!args) return template;
    return template.replace(PLACEHOLDER, (whole, name: string) => (Object.hasOwn(args, name) ? String(args[name]) : whole));
  };
}
