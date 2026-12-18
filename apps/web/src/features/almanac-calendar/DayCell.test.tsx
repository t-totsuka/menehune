import { createTranslator, formatDate, loadMessages, type Locale, type MessageKey } from '@menehune/i18n';
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import type { AlmanacDayDto, EventDto } from './day-text';

// DayCell は Client の部品（MonthCalendar）から使うので、サーバでしか使えない module
// （030 の入口が書き出す DayEventsSection の先の next/headers）を読み込まないことを確かめる
const loaded = vi.hoisted(() => ({ headers: false }));
vi.mock('next/headers', () => {
  loaded.headers = true;
  return { headers: async () => new Headers() };
});

const { DayCell } = await import('./DayCell');
const { dayLabel, marksOf } = await import('./day-text');

const dict = { ja: loadMessages('ja'), en: loadMessages('en') } as const;
/** 辞書の文言をそのまま引く（テストに文言を書き写さない） */
const raw = (locale: Locale, key: MessageKey): string => dict[locale][key];
const LOCALES: readonly Locale[] = ['ja', 'en'];

/** 2027-03-21（日）。春分、候の始まり、彼岸と社日、祝日の予定、満月 */
const springDay: AlmanacDayDto = {
  date: '2027-03-21',
  weekday: 0,
  lunar: { month: 2, day: 14, leap: false, ambiguous: false },
  rokuyo: 'taian',
  moonAge: 13.4,
  moonPhase: 'full-moon',
  sekki: 'shunbun',
  kou: { id: 'k10', day: 1, start: true },
  zassetsu: ['higan-spring', 'shanichi-spring'],
  holiday: { id: 'shunbun-no-hi', provisional: true },
};

/** 印も祝日も相もない火曜日（候の 3 日目） */
const plainDay: AlmanacDayDto = {
  date: '2027-03-23',
  weekday: 2,
  lunar: { month: 2, day: 16, leap: false, ambiguous: false },
  rokuyo: 'shakko',
  moonAge: 15,
  moonPhase: null,
  sekki: null,
  kou: { id: 'k10', day: 3, start: false },
  zassetsu: [],
  holiday: null,
};

/** 確定した祝日の火曜日（閏月） */
const tuesdayHoliday: AlmanacDayDto = {
  ...plainDay,
  date: '2026-11-03',
  weekday: 2,
  lunar: { month: 9, day: 15, leap: true, ambiguous: false },
  holiday: { id: 'bunka-no-hi', provisional: false },
};

const ev = (type: EventDto['type'], kind: EventDto['kind'], bodies: EventDto['bodies'], date: string): EventDto => ({
  id: `${type}:${bodies.join('-')}:${date}`,
  kind,
  type,
  at: `${date}T03:00:00Z`,
  date,
  bodies,
});

const events: readonly EventDto[] = [
  ev('full-moon', 'moon-phase', ['moon'], '2027-03-21'),
  ev('conjunction', 'planet-conjunction', ['mars', 'saturn'], '2027-03-21'),
  ev('opposition', 'planet-opposition', ['jupiter'], '2027-03-22'),
];

const cellOf = (container: HTMLElement): HTMLElement => {
  const cell = container.querySelector<HTMLElement>('[data-day-cell]');
  if (cell === null) throw new Error('no day cell');
  return cell;
};

describe('DayCell（PC の形）(3.3, 4.4, 6.3, 6.5, 7.3, 7.4, 7.5, 7.7)', () => {
  it('next/headers を読み込まない（Client の部品から使える）', () => {
    expect(loaded.headers).toBe(false);
  });

  it.each(LOCALES)('日付は日の詳細へのリンクで、名前は長い日付。曜日、六曜、旧暦、相の名前、月齢を出す（%s）', (locale) => {
    // 天文現象の「満月」の印と相の名前が重ならないよう、現象は渡さない
    const { container } = renderWithI18n(<DayCell day={springDay} events={[]} today="2027-03-01" />, { locale });
    const cell = cellOf(container);
    const link =within(cell).getByRole('link', { name: formatDate('2027-03-21', 'date-long', { locale }) });
    expect(link.getAttribute('href')).toBe('/calendar/2027-03-21');
    expect(link.textContent).toContain('21');
    expect(link.textContent).toContain(formatDate('2027-03-21', 'weekday', { locale }));
    expect(within(cell).getByText(raw(locale, 'rokuyo.taian')).getAttribute('data-rokuyo')).toBe('taian');
    expect(within(cell).getByText(createTranslator(dict[locale])('lunar-month.date', { month: 2, day: 14 }))).toBeTruthy();
    expect(within(cell).getByText(raw(locale, 'moon-phase.full-moon'))).toBeTruthy();
    expect(within(cell).getByText(createTranslator(dict[locale])('moon-phase.age', { age: '13.4' }))).toBeTruthy();
    // 今日でなければ「今日」の印はない
    expect(within(cell).queryByText(raw(locale, 'calendar.today'))).toBeNull();
  });

  it.each(LOCALES)('祝日の名前を選んでいる言語で出し、予定の祝日は文字の「予定」を付ける (6.3, 6.5)（%s）', (locale) => {
    const { container } = renderWithI18n(<DayCell day={springDay} events={[]} today="2026-12-12" />, { locale });
    const cell = cellOf(container);
    expect(within(cell).getByText(raw(locale, 'holiday.shunbun-no-hi'))).toBeTruthy();
    const provisional = within(cell).getByText(raw(locale, 'holiday.provisional'));
    expect(provisional.closest('[data-holiday-name]')?.textContent).toContain(raw(locale, 'holiday.shunbun-no-hi'));
  });

  it('確定した祝日には「予定」を付けない。閏月の旧暦は閏の文 (6.3)', () => {
    const { container } = renderWithI18n(<DayCell day={tuesdayHoliday} events={[]} today="2026-12-12" />);
    const cell = cellOf(container);
    expect(within(cell).getByText(raw('ja', 'holiday.bunka-no-hi'))).toBeTruthy();
    expect(within(cell).queryByText(raw('ja', 'holiday.provisional'))).toBeNull();
    expect(within(cell).getByText(createTranslator(dict.ja)('lunar-month.date-leap', { month: 9, day: 15 }))).toBeTruthy();
  });

  it('今日のマスには文字の「今日」の印と data-today を付ける (7.4)', () => {
    const { container } = renderWithI18n(<DayCell day={plainDay} events={[]} today="2027-03-23" />);
    const cell = cellOf(container);
    expect(within(cell).getByText(raw('ja', 'calendar.today'))).toBeTruthy();
    expect(cell.hasAttribute('data-today')).toBe(true);
  });

  it('土日と祝日は属性を付け、曜日の文字と祝日の名前でも示す（色だけによらない）(7.3)', () => {
    const sunday = cellOf(renderWithI18n(<DayCell day={springDay} events={[]} today="2027-03-01" />).container);
    expect(sunday.getAttribute('data-weekday')).toBe('sun');
    expect(sunday.hasAttribute('data-holiday')).toBe(true);
    expect(within(sunday).getByText(formatDate('2027-03-21', 'weekday', { locale: 'ja' }))).toBeTruthy();

    const saturday = cellOf(renderWithI18n(<DayCell day={{ ...plainDay, date: '2027-03-20', weekday: 6 }} events={[]} today="2027-03-01" />).container);
    expect(saturday.getAttribute('data-weekday')).toBe('sat');
    expect(saturday.hasAttribute('data-holiday')).toBe(false);

    const tuesday = cellOf(renderWithI18n(<DayCell day={plainDay} events={[]} today="2027-03-01" />).container);
    expect(tuesday.getAttribute('data-weekday')).toBe('tue');
    expect(tuesday.hasAttribute('data-holiday')).toBe(false);
  });

  it.each(LOCALES)('印を節気、候の始まり、雑節、天文現象の順に、記号（読み上げない）と名前で出す (4.4, 7.5)（%s）', (locale) => {
    const { container } = renderWithI18n(<DayCell day={springDay} events={events} today="2027-03-01" />, { locale });
    const cell = cellOf(container);
    const items = within(cell).getAllByRole('listitem');
    const expected = marksOf(springDay, events, createTranslator(dict[locale]));
    expect(items.map((item) => item.getAttribute('data-mark'))).toEqual(['sekki', 'kou', 'zassetsu', 'zassetsu', 'event', 'event']);
    expect(items.map((item) => item.getAttribute('data-tone'))).toEqual([null, null, null, null, 'moon', 'planet']);
    expect(items.map((item) => item.querySelector('[aria-hidden="true"]')?.textContent)).toEqual(['◆', '◇', '■', '■', '★', '★']);
    expect(items.map((item) => item.textContent)).toEqual(expected.map((mark, i) => `${['◆', '◇', '■', '■', '★', '★'][i]}${mark.text}`));
    // 別の日の天文現象は出さない
    expect(within(cell).queryByText(createTranslator(dict[locale])('astro.event.opposition', { body: raw(locale, 'astro.body.jupiter') }))).toBeNull();
  });

  it('印も祝日も相もない日は、その項目を出さない', () => {
    const { container } = renderWithI18n(<DayCell day={plainDay} events={events} today="2027-03-01" />);
    const cell = cellOf(container);
    expect(within(cell).queryByRole('list')).toBeNull();
    expect(cell.querySelector('[data-holiday-name]')).toBeNull();
    expect(cell.querySelector('[data-phase]')).toBeNull();
    expect(within(cell).getByText(createTranslator(dict.ja)('moon-phase.age', { age: '15.0' }))).toBeTruthy();
  });

  it('相の印（記号と月の形）は読み上げず、相の名前を文字で出す (3.3)', () => {
    const { container } = renderWithI18n(<DayCell day={springDay} events={[]} today="2027-03-01" />);
    const cell = cellOf(container);
    const phase = cell.querySelector('[data-phase]');
    expect(phase?.getAttribute('data-phase')).toBe('full-moon');
    expect(phase?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(phase?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('DayCell（狭い幅の形）(3.3, 6.3, 7.3, 7.5, 7.8)', () => {
  it.each(LOCALES)('全体を dayLabel の文で読み上げる画像にし、日付、「祝」、相の印、印の記号だけを出す（%s）', (locale) => {
    const t = createTranslator(dict[locale]);
    const fmt = (value: string, style: Parameters<typeof formatDate>[1]) => formatDate(value, style, { locale });
    const { container } = renderWithI18n(<DayCell day={springDay} events={events} today="2027-03-21" variant="compact" />, { locale });
    const cell = cellOf(container);
    expect(cell.getAttribute('role')).toBe('img');
    expect(cell.getAttribute('aria-label')).toBe(dayLabel(springDay, marksOf(springDay, events, t), '2027-03-21', t, fmt));
    expect(screen.getByRole('img', { name: cell.getAttribute('aria-label') ?? '' })).toBe(cell);
    expect(cell.hasAttribute('data-compact')).toBe(true);
    // リンクも長い文もない
    expect(within(cell).queryByRole('link')).toBeNull();
    expect(cell.textContent).not.toContain(raw(locale, 'holiday.shunbun-no-hi'));
    expect(cell.textContent).not.toContain(raw(locale, 'rokuyo.taian'));

    const short = cell.querySelector('[data-holiday-mark]');
    expect(short?.textContent).toBe(raw(locale, 'calendar.holiday-short'));
    expect(short?.hasAttribute('data-provisional')).toBe(true);
    expect(cell.querySelector('[data-phase]')?.textContent).toBe('○');
    const symbols = [...cell.querySelectorAll('[data-mark]')];
    expect(symbols.map((symbol) => symbol.textContent)).toEqual(['◆', '◇', '■', '■', '★', '★']);
    expect(symbols.map((symbol) => symbol.getAttribute('data-mark'))).toEqual(['sekki', 'kou', 'zassetsu', 'zassetsu', 'event', 'event']);
    expect(cell.textContent?.startsWith('21')).toBe(true);
  });

  it('土日と祝日の属性。確定した祝日の「祝」には予定の属性を付けない。印のない日は記号を出さない (7.3)', () => {
    const holiday = cellOf(renderWithI18n(<DayCell day={tuesdayHoliday} events={[]} today="2026-12-12" variant="compact" />).container);
    expect(holiday.getAttribute('data-weekday')).toBe('tue');
    expect(holiday.hasAttribute('data-holiday')).toBe(true);
    expect(holiday.querySelector('[data-holiday-mark]')?.hasAttribute('data-provisional')).toBe(false);

    const plain = cellOf(renderWithI18n(<DayCell day={{ ...plainDay, date: '2027-03-20', weekday: 6 }} events={[]} today="2026-12-12" variant="compact" />).container);
    expect(plain.getAttribute('data-weekday')).toBe('sat');
    expect(plain.hasAttribute('data-holiday')).toBe(false);
    expect(plain.querySelector('[data-holiday-mark]')).toBeNull();
    expect(plain.querySelector('[data-phase]')).toBeNull();
    expect(plain.querySelector('[data-mark]')).toBeNull();
    expect(plain.textContent).toBe('20');
  });
});
