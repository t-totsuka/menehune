import { formatDate, createTranslator, loadMessages, type Locale, type MessageKey } from '@menehune/i18n';
import { describe, expect, it, vi } from 'vitest';
import type { FormatDate } from '../../platform/i18n-client';
import type { AlmanacDayDto, EventDto } from './day-text';

// day-text は Client の部品（DayCell、MonthCalendar）からも使うので、サーバでしか使えない module
// （030 の入口が書き出す DayEventsSection の先の next/headers）を読み込まないことを確かめる
const loaded = vi.hoisted(() => ({ headers: false }));
vi.mock('next/headers', () => {
  loaded.headers = true;
  return { headers: async () => new Headers() };
});

const { dayLabel, lunarText, marksOf, moonAgeText } = await import('./day-text');

const dict = { ja: loadMessages('ja'), en: loadMessages('en') } as const;
const tr = { ja: createTranslator(dict.ja), en: createTranslator(dict.en) } as const;
/** 辞書の文言をそのまま引く（テストに文言を書き写さない） */
const raw = (locale: Locale, key: MessageKey): string => dict[locale][key];
const fmt = (locale: Locale): FormatDate => (value, style) => formatDate(value, style, { locale });
const LOCALES: readonly Locale[] = ['ja', 'en'];

/** 2027-03-21（日）を模した 1 日。春分、候の始まり、彼岸、祝日の予定 */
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

/** 印も祝日もない日（候の 3 日目） */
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

describe('marksOf (7.5, 10.4)', () => {
  it.each(LOCALES)('節気、候の始まり、雑節（契約の順）、その日の天文現象（API の順）の順で、名前は辞書の文言（%s）', (locale) => {
    const t = tr[locale];
    expect(marksOf(springDay, events, t)).toEqual([
      { kind: 'sekki', text: raw(locale, 'sekki.shunbun') },
      { kind: 'kou', text: raw(locale, 'kou.k10') },
      { kind: 'zassetsu', text: raw(locale, 'zassetsu.higan-spring') },
      { kind: 'zassetsu', text: raw(locale, 'zassetsu.shanichi-spring') },
      { kind: 'event', text: raw(locale, 'astro.event.full-moon'), tone: 'moon' },
      {
        kind: 'event',
        text: t('astro.event.conjunction', { body1: raw(locale, 'astro.body.mars'), body2: raw(locale, 'astro.body.saturn') }),
        tone: 'planet',
      },
    ]);
  });

  it('候は始まりの日だけ印にし、ほかの日の現象は入れない', () => {
    expect(marksOf(plainDay, events, tr.ja)).toEqual([]);
    expect(marksOf({ ...plainDay, date: '2027-03-22' }, events, tr.ja)).toEqual([
      { kind: 'event', text: tr.ja('astro.event.opposition', { body: raw('ja', 'astro.body.jupiter') }), tone: 'planet' },
    ]);
  });

  it('現象を出せないとき（空の一覧）は暦の印だけ', () => {
    expect(marksOf(springDay, [], tr.en).map((m) => m.kind)).toEqual(['sekki', 'kou', 'zassetsu', 'zassetsu']);
  });
});

describe('lunarText (7.4, 10.4)', () => {
  it.each(LOCALES)('平月と閏月の旧暦の日付（%s）', (locale) => {
    const t = tr[locale];
    expect(lunarText({ month: 2, day: 14, leap: false, ambiguous: false }, t)).toBe(t('lunar-month.date', { month: 2, day: 14 }));
    expect(lunarText({ month: 6, day: 1, leap: true, ambiguous: false }, t)).toBe(t('lunar-month.date-leap', { month: 6, day: 1 }));
  });

  it('文言の例（辞書の差し込み）', () => {
    expect(lunarText({ month: 11, day: 30, leap: true, ambiguous: true }, tr.ja)).toBe(
      raw('ja', 'lunar-month.date-leap').replace('{month}', '11').replace('{day}', '30'),
    );
  });
});

describe('moonAgeText (3.3, 7.4)', () => {
  it.each(LOCALES)('小数第 1 位まで出す（整数も .0）（%s）', (locale) => {
    const template = raw(locale, 'moon-phase.age');
    expect(moonAgeText(13.4, tr[locale])).toBe(template.replace('{age}', '13.4'));
    expect(moonAgeText(15, tr[locale])).toBe(template.replace('{age}', '15.0'));
    expect(moonAgeText(0, tr[locale])).toBe(template.replace('{age}', '0.0'));
  });
});

describe('dayLabel（狭い幅のマスの読み上げ）(7.4, 7.5, 7.8, 10.4)', () => {
  it.each(LOCALES)('日付、今日、祝日と予定、六曜、旧暦、相、月齢、印の順に区切りでつなぐ（%s）', (locale) => {
    const t = tr[locale];
    const marks = marksOf(springDay, events, t);
    expect(dayLabel(springDay, marks, '2027-03-21', t, fmt(locale))).toBe(
      [
        formatDate('2027-03-21', 'date-long', { locale }),
        raw(locale, 'calendar.today'),
        raw(locale, 'holiday.shunbun-no-hi'),
        raw(locale, 'holiday.provisional'),
        raw(locale, 'rokuyo.taian'),
        lunarText(springDay.lunar, t),
        raw(locale, 'moon-phase.full-moon'),
        moonAgeText(13.4, t),
        ...marks.map((m) => m.text),
      ].join(raw(locale, 'common.list-separator')),
    );
  });

  it.each(LOCALES)('今日でない、祝日・相・印のない日は、日付、六曜、旧暦、月齢だけ（%s）', (locale) => {
    const t = tr[locale];
    expect(dayLabel(plainDay, [], '2027-03-21', t, fmt(locale))).toBe(
      [formatDate('2027-03-23', 'date-long', { locale }), raw(locale, 'rokuyo.shakko'), lunarText(plainDay.lunar, t), moonAgeText(15, t)].join(
        raw(locale, 'common.list-separator'),
      ),
    );
  });

  it('確定した祝日には予定の文言を付けない', () => {
    const day = { ...plainDay, holiday: { id: 'shunbun-no-hi', provisional: false } } satisfies AlmanacDayDto;
    const label = dayLabel(day, [], '2027-03-21', tr.ja, fmt('ja'));
    expect(label).toContain(raw('ja', 'holiday.shunbun-no-hi'));
    expect(label).not.toContain(raw('ja', 'holiday.provisional'));
  });
});

describe('読み込む module', () => {
  it('サーバでしか使えない next/headers を読み込まない', () => {
    expect(loaded.headers).toBe(false);
  });
});
