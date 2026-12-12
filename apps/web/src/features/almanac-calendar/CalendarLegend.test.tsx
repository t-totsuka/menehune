import { loadMessages, type Locale, type MessageKey } from '@menehune/i18n';
import { within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { CalendarLegend } from './CalendarLegend';

const dict = { ja: loadMessages('ja'), en: loadMessages('en') } as const;
const raw = (locale: Locale, key: MessageKey): string => dict[locale][key];
const LOCALES: readonly Locale[] = ['ja', 'en'];

describe('CalendarLegend (7.3, 7.5)', () => {
  it.each(LOCALES)('祝日、予定の祝日、4 種類の印、4 つの相を、見本と名前（文字）で並べる（%s）', (locale) => {
    const { container } = renderWithI18n(<CalendarLegend />, { locale });
    const legend = container.firstElementChild as HTMLElement;
    expect(within(legend).getByText(raw(locale, 'calendar.legend.label'))).toBeTruthy();
    const items = within(legend).getAllByRole('listitem');
    const keys: readonly MessageKey[] = [
      'calendar.legend.holiday',
      'calendar.legend.provisional',
      'sekki.label',
      'calendar.legend.kou-start',
      'zassetsu.label',
      'calendar.legend.event',
      'moon-phase.new-moon',
      'moon-phase.first-quarter',
      'moon-phase.full-moon',
      'moon-phase.last-quarter',
    ];
    expect(items.map((item) => item.lastElementChild?.textContent)).toEqual(keys.map((key) => raw(locale, key)));
    expect(items.map((item) => item.firstElementChild?.textContent)).toEqual([
      raw(locale, 'calendar.holiday-short'),
      raw(locale, 'calendar.holiday-short'),
      '◆',
      '◇',
      '■',
      '★',
      '●',
      '◐',
      '○',
      '◑',
    ]);
  });

  it('予定の祝日の見本は予定の属性、印の見本は種類の属性、相の見本は相の属性と読み上げない月の形', () => {
    const { container } = renderWithI18n(<CalendarLegend />);
    const marks = [...container.querySelectorAll('[data-holiday-mark]')];
    expect(marks.map((mark) => mark.hasAttribute('data-provisional'))).toEqual([false, true]);
    expect([...container.querySelectorAll('[data-mark]')].map((mark) => mark.getAttribute('data-mark'))).toEqual(['sekki', 'kou', 'zassetsu', 'event']);
    const phases = [...container.querySelectorAll('[data-phase]')];
    expect(phases.map((phase) => phase.getAttribute('data-phase'))).toEqual(['new-moon', 'first-quarter', 'full-moon', 'last-quarter']);
    for (const phase of phases) expect(phase.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    // 見えない相の記号（● など）は読み上げない。名前は隣の文字で読む
    for (const phase of phases) expect(phase.getAttribute('aria-hidden')).toBe('true');
  });
});
