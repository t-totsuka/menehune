import { createTranslator, loadMessages, type Locale, type MessageKey } from '@menehune/i18n';
import { within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import type { AlmanacDayDto } from './day-text';

// AlmanacSummary は Server の日の詳細から使うが、Client の部品として描くので、
// サーバでしか使えない module（030 の入口の先の next/headers）を読み込まないことを確かめる
const loaded = vi.hoisted(() => ({ headers: false }));
vi.mock('next/headers', () => {
  loaded.headers = true;
  return { headers: async () => new Headers() };
});

const { AlmanacSummary } = await import('./AlmanacSummary');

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

/** 節気も雑節も祝日も相もない火曜日（候の 3 日目、閏月） */
const plainDay: AlmanacDayDto = {
  date: '2027-03-23',
  weekday: 2,
  lunar: { month: 2, day: 16, leap: true, ambiguous: false },
  rokuyo: 'shakko',
  moonAge: 15,
  moonPhase: null,
  sekki: null,
  kou: { id: 'k10', day: 3, start: false },
  zassetsu: [],
  holiday: null,
};

/** 確定した祝日（予定の印なし） */
const fixedHoliday: AlmanacDayDto = { ...plainDay, date: '2026-11-03', holiday: { id: 'bunka-no-hi', provisional: false } };

type ItemId = 'rokuyo' | 'lunar' | 'moon' | 'sekki' | 'kou' | 'zassetsu' | 'holiday';

const listOf = (container: HTMLElement): HTMLElement => {
  const dl = container.querySelector<HTMLElement>('dl');
  if (dl === null) throw new Error('no dl');
  return dl;
};

const itemsOf = (container: HTMLElement): HTMLElement[] => [...listOf(container).querySelectorAll<HTMLElement>('[data-item]')];

const itemOf = (container: HTMLElement, id: ItemId): HTMLElement => {
  const item = listOf(container).querySelector<HTMLElement>(`[data-item="${id}"]`);
  if (item === null) throw new Error(`no item ${id}`);
  return item;
};

/** 項目の見出し（dt）と値（dd）の文 */
const pairOf = (item: HTMLElement): [string | undefined, string | undefined] => [
  item.querySelector('dt')?.textContent ?? undefined,
  item.querySelector('dd')?.textContent ?? undefined,
];

describe('AlmanacSummary（日の詳細の暦の要約）(3.3, 3.4, 4.5, 8.2, 8.3, 10.4)', () => {
  it('next/headers を読み込まない', () => {
    expect(loaded.headers).toBe(false);
  });

  it.each(LOCALES)('値のある日は、六曜、旧暦、月齢、二十四節気、七十二候、雑節、祝日の順に dl で出す（%s）', (locale) => {
    const t = createTranslator(dict[locale]);
    const { container } = renderWithI18n(<AlmanacSummary day={springDay} />, { locale });
    const items = itemsOf(container);
    expect(items.map((item) => item.getAttribute('data-item'))).toEqual(['rokuyo', 'lunar', 'moon', 'sekki', 'kou', 'zassetsu', 'holiday']);
    // 各項目は dl の直下の div に dt と dd を 1 つずつ置く
    for (const item of items) {
      expect(item.tagName).toBe('DIV');
      expect(item.parentElement?.tagName).toBe('DL');
      expect([...item.children].map((child) => child.tagName)).toEqual(['DT', 'DD']);
    }
    expect(pairOf(itemOf(container, 'rokuyo'))).toEqual([raw(locale, 'rokuyo.label'), raw(locale, 'rokuyo.taian')]);
    expect(itemOf(container, 'rokuyo').getAttribute('data-rokuyo')).toBe('taian');
    expect(pairOf(itemOf(container, 'lunar'))).toEqual([raw(locale, 'lunar-month.label'), t('lunar-month.date', { month: 2, day: 14 })]);
    expect(pairOf(itemOf(container, 'sekki'))).toEqual([raw(locale, 'sekki.label'), raw(locale, 'sekki.shunbun')]);
    expect(pairOf(itemOf(container, 'kou'))).toEqual([raw(locale, 'kou.label'), t('almanac.kou-period-day', { name: raw(locale, 'kou.k10'), day: 1 })]);
    expect(pairOf(itemOf(container, 'zassetsu'))).toEqual([
      raw(locale, 'zassetsu.label'),
      [raw(locale, 'zassetsu.higan-spring'), raw(locale, 'zassetsu.shanichi-spring')].join(raw(locale, 'common.list-separator')),
    ]);
  });

  it.each(LOCALES)('相の日の月齢は、相の印（読み上げない）、相の名前、区切り、月齢の文 (3.3)（%s）', (locale) => {
    const t = createTranslator(dict[locale]);
    const { container } = renderWithI18n(<AlmanacSummary day={springDay} />, { locale });
    const moon = itemOf(container, 'moon');
    const dd = moon.querySelector('dd');
    expect(moon.querySelector('dt')?.textContent).toBe(raw(locale, 'almanac.moon'));
    const phase = dd?.querySelector('[data-phase]');
    expect(phase?.getAttribute('data-phase')).toBe('full-moon');
    expect(phase?.getAttribute('aria-hidden')).toBe('true');
    // 読み上げる文（印の記号を除く）は、相の名前、区切り、月齢
    const spoken = [...(dd?.childNodes ?? [])]
      .filter((node) => !(node instanceof Element && node.getAttribute('aria-hidden') === 'true'))
      .map((node) => node.textContent)
      .join('')
      .trim();
    expect(spoken).toBe(`${raw(locale, 'moon-phase.full-moon')}${raw(locale, 'almanac.moon-separator')}${t('moon-phase.age', { age: '13.4' })}`);
  });

  it.each(LOCALES)('相のない日の月齢は、月齢から描く月の形（装飾）と月齢の文 (3.4)（%s）', (locale) => {
    const t = createTranslator(dict[locale]);
    const { container } = renderWithI18n(<AlmanacSummary day={plainDay} />, { locale });
    const dd = itemOf(container, 'moon').querySelector('dd');
    expect(dd?.querySelector('[data-phase]')).toBeNull();
    const svg = dd?.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('data-moon-age')).toBe('15');
    expect(dd?.textContent).toBe(t('moon-phase.age', { age: '15.0' }));
  });

  it.each(LOCALES)('値のない日は、二十四節気、雑節、祝日を見出しごと出さない。七十二候は毎日「名前（n日目）」 (4.5, 8.2, 8.3)（%s）', (locale) => {
    const t = createTranslator(dict[locale]);
    const { container } = renderWithI18n(<AlmanacSummary day={plainDay} />, { locale });
    expect(itemsOf(container).map((item) => item.getAttribute('data-item'))).toEqual(['rokuyo', 'lunar', 'moon', 'kou']);
    const dl = listOf(container);
    expect(within(dl).queryByText(raw(locale, 'sekki.label'))).toBeNull();
    expect(within(dl).queryByText(raw(locale, 'zassetsu.label'))).toBeNull();
    expect(within(dl).queryByText(raw(locale, 'almanac.holiday'))).toBeNull();
    expect(within(dl).queryByText(raw(locale, 'almanac.none'))).toBeNull();
    expect(itemOf(container, 'kou').querySelector('dd')?.textContent).toBe(t('almanac.kou-period-day', { name: raw(locale, 'kou.k10'), day: 3 }));
    // 閏月の旧暦
    expect(itemOf(container, 'lunar').querySelector('dd')?.textContent).toBe(t('lunar-month.date-leap', { month: 2, day: 16 }));
  });

  it.each(LOCALES)('予定の祝日には文字の「予定」の印を付ける (6.3)（%s）', (locale) => {
    const { container } = renderWithI18n(<AlmanacSummary day={springDay} />, { locale });
    const holiday = itemOf(container, 'holiday');
    expect(holiday.querySelector('dt')?.textContent).toBe(raw(locale, 'almanac.holiday'));
    const dd = holiday.querySelector('dd');
    expect(within(dd as HTMLElement).getByText(raw(locale, 'holiday.shunbun-no-hi'))).toBeTruthy();
    const provisional = within(dd as HTMLElement).getByText(raw(locale, 'holiday.provisional'));
    expect(provisional.hasAttribute('data-provisional')).toBe(true);
  });

  it('確定した祝日には「予定」を付けない', () => {
    const { container } = renderWithI18n(<AlmanacSummary day={fixedHoliday} />);
    const dd = itemOf(container, 'holiday').querySelector('dd');
    expect(dd?.textContent).toBe(raw('ja', 'holiday.bunka-no-hi'));
    expect(dd?.querySelector('[data-provisional]')).toBeNull();
  });
});
