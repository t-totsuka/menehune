import { loadMessages, type Locale, type MessageKey } from '@menehune/i18n';
import { describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';

// AlmanacNotes は Client の部品（MonthCalendar）からも使うので、サーバでしか使えない module を読み込まないことを確かめる
const loaded = vi.hoisted(() => ({ headers: false }));
vi.mock('next/headers', () => {
  loaded.headers = true;
  return { headers: async () => new Headers() };
});

const { AlmanacNotes } = await import('./AlmanacNotes');

const dict = { ja: loadMessages('ja'), en: loadMessages('en') } as const;
const raw = (locale: Locale, key: MessageKey): string => dict[locale][key];
const LOCALES: readonly Locale[] = ['ja', 'en'];

const lunar = (ambiguous: boolean) => ({ lunar: { month: 11, day: 1, leap: ambiguous, ambiguous } });

const notesOf = (container: HTMLElement): (string | null)[] => [...container.querySelectorAll('[data-note]')].map((note) => note.getAttribute('data-note'));

describe('AlmanacNotes（照合した範囲の外と 2033 年問題の注記）(10.1, 10.2, 10.4)', () => {
  it('next/headers を読み込まない（Client の部品から使える）', () => {
    expect(loaded.headers).toBe(false);
  });

  it('照合した範囲の中で、2033 年問題の期間の日もなければ何も描かない', () => {
    const { container } = renderWithI18n(<AlmanacNotes accuracy={{ verified: true }} days={[lunar(false), lunar(false)]} />);
    expect(container.innerHTML).toBe('');
  });

  it.each(LOCALES)('照合した範囲の外（verified: false）なら確かめていない注記を出す (10.1)（%s）', (locale) => {
    const { container } = renderWithI18n(<AlmanacNotes accuracy={{ verified: false }} days={[lunar(false)]} />, { locale });
    expect(notesOf(container)).toEqual(['unverified']);
    expect(container.querySelector('[data-note="unverified"]')?.textContent).toBe(raw(locale, 'almanac.note.unverified'));
  });

  it.each(LOCALES)('表示する日に 2033 年問題の期間の日（lunar.ambiguous）があれば注記を出す (10.2)（%s）', (locale) => {
    // 月のカレンダーのように、期間の一部の日だけが該当するときも出す
    const { container } = renderWithI18n(<AlmanacNotes accuracy={{ verified: true }} days={[lunar(false), lunar(true), lunar(false)]} />, {
      locale,
    });
    expect(notesOf(container)).toEqual(['lunar-2033']);
    expect(container.querySelector('[data-note="lunar-2033"]')?.textContent).toBe(raw(locale, 'almanac.note.lunar-2033'));
  });

  it.each(LOCALES)('両方に当たるときは、範囲の外、2033 年問題の順に 2 つの注記を出す（%s）', (locale) => {
    const { container } = renderWithI18n(<AlmanacNotes accuracy={{ verified: false }} days={[lunar(true)]} />, { locale });
    expect(notesOf(container)).toEqual(['unverified', 'lunar-2033']);
    const texts = [...container.querySelectorAll('[data-note]')].map((note) => note.textContent);
    expect(texts).toEqual([raw(locale, 'almanac.note.unverified'), raw(locale, 'almanac.note.lunar-2033')]);
    for (const note of container.querySelectorAll('[data-note]')) expect(note.tagName).toBe('P');
  });
});
