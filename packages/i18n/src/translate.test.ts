import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadMessages, type MessageKey, type Messages } from './messages';
import { createTranslator } from './translate';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('loadMessages', () => {
  it('returns the dictionary of each locale', () => {
    expect(loadMessages('ja')['nav.calendar']).toBe('カレンダー');
    expect(loadMessages('en')['nav.calendar']).toBe('Calendar');
  });
});

describe('createTranslator', () => {
  it('looks up the copy of the given dictionary', () => {
    expect(createTranslator(loadMessages('ja'))('button.close')).toBe('閉じる');
    expect(createTranslator(loadMessages('en'))('button.close')).toBe('Close');
  });

  it('substitutes {name} placeholders and keeps unknown ones', () => {
    const messages = { 'header.signed-in-as': '{name} さん {other}' } as unknown as Messages;
    const t = createTranslator(messages);
    expect(t('header.signed-in-as', { name: '星野' })).toBe('星野 さん {other}');
    expect(t('header.signed-in-as', { name: 3 })).toBe('3 さん {other}');
    expect(t('header.signed-in-as')).toBe('{name} さん {other}');
  });

  it('renders a key missing at run time as ⟦key⟧ and warns (no fallback to another language)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = createTranslator({} as Messages);
    expect(t('nav.calendar')).toBe('⟦nav.calendar⟧');
    expect(t('no.such-key' as MessageKey)).toBe('⟦no.such-key⟧');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('nav.calendar'));
  });

  it('does not warn in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(createTranslator({} as Messages)('nav.calendar')).toBe('⟦nav.calendar⟧');
    expect(warn).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('does not read inherited properties as messages', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(createTranslator({} as Messages)('toString' as MessageKey)).toBe('⟦toString⟧');
  });
});
