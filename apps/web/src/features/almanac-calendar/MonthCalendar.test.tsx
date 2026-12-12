import { formatDate, loadMessages, type Locale, type MessageKey } from '@menehune/i18n';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import type { AlmanacData, LoadResult, MonthEventsData } from './load';
import { monthDays } from './month';

// MonthCalendar は Client の部品なので、サーバでしか使えない module（030 の入口が書き出す
// DayEventsSection の先の next/headers）を読み込まないことを確かめる
const loaded = vi.hoisted(() => ({ headers: false }));
vi.mock('next/headers', () => {
  loaded.headers = true;
  return { headers: async () => new Headers() };
});

const { MonthCalendar } = await import('./MonthCalendar');
type MonthCalendarProps = Parameters<typeof MonthCalendar>[0];

const dict = { ja: loadMessages('ja'), en: loadMessages('en') } as const;
/** 辞書の文言をそのまま引く（テストに文言を書き写さない） */
const raw = (locale: Locale, key: MessageKey): string => dict[locale][key];
const monthYear = (month: string, locale: Locale = 'ja'): string => formatDate(`${month}-01`, 'month-year', { locale });

interface AlmanacOptions {
  readonly verified?: boolean;
  /** 旧暦 2033 年問題の期間の日（lunar.ambiguous）にする日 */
  readonly ambiguousDate?: string;
}

/** 月の全日の暦の応答（祝日も印もない日） */
function almanacOf(month: string, { verified = true, ambiguousDate }: AlmanacOptions = {}): AlmanacData {
  const { to } = monthDays(month);
  const last = Number(to.slice(8, 10));
  const days = Array.from({ length: last }, (_, index) => {
    const date = `${month}-${String(index + 1).padStart(2, '0')}`;
    return {
      date,
      weekday: new Date(`${date}T00:00:00Z`).getUTCDay(),
      rokuyo: 'taian',
      lunar: { month: 2, day: 1, leap: false, ambiguous: date === ambiguousDate },
      moonAge: 3.2,
      moonPhase: null,
      sekki: null,
      kou: { id: 'k10', day: 2, start: false },
      zassetsu: [],
      holiday: null,
    };
  });
  return { days, accuracy: { verified } } as AlmanacData;
}

/** 月の 10 日に満月の天文現象が 1 件ある応答 */
function eventsOf(month: string): MonthEventsData {
  const { from, to } = monthDays(month);
  const date = `${month}-10`;
  return {
    from,
    to,
    events: [{ id: `full-moon:moon:${date}`, kind: 'moon-phase', type: 'full-moon', at: `${date}T03:00:00Z`, date, bodies: ['moon'] }],
    accuracy: { verified: true },
  } as MonthEventsData;
}

const ok = <T,>(data: T): LoadResult<T> => ({ ok: true, data });

function renderCalendar(props: Partial<MonthCalendarProps> = {}, locale: Locale = 'ja') {
  const month = props.initialMonth ?? '2027-03';
  return renderWithI18n(
    <MonthCalendar
      initialMonth={month}
      initialAlmanac={ok(almanacOf(month))}
      initialEvents={ok(eventsOf(month))}
      today="2027-03-15"
      notice={null}
      {...props}
    />,
    { locale },
  );
}

// ---- fetch の代わり：窓口ごとに応答を決める ----

type Responder = (query: URLSearchParams, signal: AbortSignal | undefined) => Promise<Response> | Response;

const fetchMock = vi.fn<typeof fetch>();
let almanacResponder: Responder;
let eventsResponder: Responder;

const json = (body: unknown, status = 200): Response => Response.json(body, { status });
const errorBody = (code: string, messageKey: string) => ({ error: { code, messageKey } });

/** 信号が止められるまで応答しない。止めると本物の fetch と同じく AbortError で失敗する */
const untilAborted = (signal: AbortSignal | undefined): Promise<Response> =>
  new Promise<Response>((_resolve, reject) => {
    const abort = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort);
  });

/** 送った要求（窓口のパスとクエリ）の一覧 */
const requests = (): { path: string; from: string | null; to: string | null }[] =>
  fetchMock.mock.calls.map(([input, init]) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    return { path: url.pathname, from: url.searchParams.get('from'), to: url.searchParams.get('to') };
  });

beforeEach(() => {
  window.history.replaceState(null, '', '/calendar?lang=en&theme=dark');
  almanacResponder = (query) => json(almanacOf(query.get('from')?.slice(0, 7) ?? ''));
  eventsResponder = (query) => json(eventsOf(query.get('from')?.slice(0, 7) ?? ''));
  fetchMock.mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const signal = init?.signal ?? undefined;
    if (url.pathname === '/api/almanac/days') return almanacResponder(url.searchParams, signal);
    if (url.pathname === '/api/astronomy/events') return eventsResponder(url.searchParams, signal);
    throw new Error(`unexpected request ${url.pathname}`);
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

const table = (): HTMLTableElement => screen.getByRole('table');
const caption = (): string => table().querySelector('caption')?.textContent ?? '';
const status = (container: HTMLElement): string => container.querySelector('[data-calendar-status]')?.textContent ?? '';
const navButton = (name: RegExp): HTMLButtonElement => screen.getByRole('button', { name });
const PREV = /^前の月/;
const NEXT = /^次の月/;
const THIS = /^今月/;

describe('MonthCalendar（PC の表）(7.3, 7.4, 7.5, 7.7, 10.1, 10.2)', () => {
  it('next/headers を読み込まない（Client の部品から使える）', () => {
    expect(loaded.headers).toBe(false);
  });

  it.each<Locale>(['ja', 'en'])('表示中の年月の見出し、見えない表題、月曜始まりの曜日の見出しの表を出す（%s）(7.3)', (locale) => {
    renderCalendar({}, locale);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(monthYear('2027-03', locale));
    const captionEl = table().querySelector('caption');
    expect(captionEl?.textContent).toBe(monthYear('2027-03', locale));
    expect(captionEl?.className).toContain('visually-hidden');
    const headers = within(table()).getAllByRole('columnheader');
    // 2024-01-01 は月曜日
    const expected = Array.from({ length: 7 }, (_, i) => formatDate(`2024-01-0${i + 1}`, 'weekday', { locale }));
    expect(headers.map((th) => th.textContent)).toEqual(expected);
    expect(headers.map((th) => th.getAttribute('scope'))).toEqual(Array(7).fill('col'));
    expect(headers.map((th) => th.getAttribute('data-weekday'))).toEqual(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
  });

  it('週の行に 1 日のマスを並べ、月の外は空のマスにする。今日の td に aria-current="date" を付ける (7.3, 7.4)', () => {
    renderCalendar();
    const rows = within(table()).getAllByRole('row').slice(1);
    // 2027-03-01 は月曜日、31 日は水曜日 → 5 週
    expect(rows).toHaveLength(5);
    const cells = rows.flatMap((row) => within(row).getAllByRole('cell'));
    expect(cells).toHaveLength(35);
    expect(cells[0]?.querySelector('[data-day-cell]')).not.toBeNull();
    expect(cells.slice(31).every((td) => td.querySelector('[data-day-cell]') === null)).toBe(true);
    const current = cells.filter((td) => td.getAttribute('aria-current') === 'date');
    expect(current).toHaveLength(1);
    expect(current[0]).toBe(cells[14]);
    expect(within(current[0] as HTMLElement).getByText(raw('ja', 'calendar.today'))).toBeTruthy();
  });

  it('各日のマスは日の詳細へのリンクを持ち、天文現象の印と凡例を出す (7.5, 7.7)', () => {
    renderCalendar();
    const link = within(table()).getByRole('link', { name: formatDate('2027-03-10', 'date-long', { locale: 'ja' }) });
    expect(link.getAttribute('href')).toBe('/calendar/2027-03-10');
    expect(table().querySelectorAll('[data-mark="event"]')).toHaveLength(1);
    expect(screen.getByText(raw('ja', 'calendar.legend.label'))).toBeTruthy();
  });

  it('照合した範囲の外と 2033 年問題の期間の注記を出す (10.1, 10.2)', () => {
    const almanac = almanacOf('2033-12', { verified: false, ambiguousDate: '2033-12-20' });
    const { container } = renderCalendar({ initialMonth: '2033-12', initialAlmanac: ok(almanac), initialEvents: ok(eventsOf('2033-12')) });
    expect(container.querySelector('[data-note="unverified"]')?.textContent).toBe(raw('ja', 'almanac.note.unverified'));
    expect(container.querySelector('[data-note="lunar-2033"]')?.textContent).toBe(raw('ja', 'almanac.note.lunar-2033'));
  });

  it('照合した範囲の中なら注記を出さない', () => {
    const { container } = renderCalendar();
    expect(container.querySelector('[data-note]')).toBeNull();
  });
});

describe('MonthCalendar（月の移動）(7.6, 7.10)', () => {
  it('初めの表示では URL を書き換えず、要求も送らない', () => {
    const { container } = renderCalendar();
    expect(window.location.search).toBe('?lang=en&theme=dark');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(status(container)).toBe('');
  });

  it('移動のボタンの名前は、見える文字と移る先の年月', () => {
    renderCalendar({ initialMonth: '2027-05', initialAlmanac: ok(almanacOf('2027-05')) });
    expect(navButton(PREV).getAttribute('aria-label')).toBe(`前の月${raw('ja', 'calendar.nav.target').replace('{month}', monthYear('2027-04'))}`);
    expect(navButton(NEXT).getAttribute('aria-label')).toBe(`次の月${raw('ja', 'calendar.nav.target').replace('{month}', monthYear('2027-06'))}`);
    expect(navButton(THIS).getAttribute('aria-label')).toBe(`今月${raw('ja', 'calendar.nav.target').replace('{month}', monthYear('2027-03'))}`);
    expect(screen.getByRole('navigation', { name: raw('ja', 'calendar.nav.label') })).toBeTruthy();
  });

  it('「次の月」で、暦と天文現象を並行して取り直し、描き直し、URL の月を書き（ほかのパラメータは残す）、表示中の月を読み上げる', async () => {
    const { container } = renderCalendar();
    fireEvent.click(navButton(NEXT));
    // 応答を待つ前に、2 つの要求がそろって送られている（並行）
    expect(requests()).toEqual([
      { path: '/api/almanac/days', from: '2027-04-01', to: '2027-04-30' },
      { path: '/api/astronomy/events', from: '2027-04-01', to: '2027-04-30' },
    ]);
    await waitFor(() => expect(caption()).toBe(monthYear('2027-04')));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(monthYear('2027-04'));
    const params = new URLSearchParams(window.location.search);
    expect(params.get('month')).toBe('2027-04');
    expect(params.get('lang')).toBe('en');
    expect(params.get('theme')).toBe('dark');
    expect(window.location.pathname).toBe('/calendar');
    expect(status(container)).toBe(raw('ja', 'calendar.nav.shown').replace('{month}', monthYear('2027-04')));
    expect(container.querySelector('[data-calendar-status]')?.getAttribute('aria-live')).toBe('polite');
    expect(within(table()).getByRole('link', { name: formatDate('2027-04-10', 'date-long', { locale: 'ja' }) })).toBeTruthy();
    // 今日（3 月 15 日）は 4 月にないので、aria-current の td はない
    expect(table().querySelector('[aria-current="date"]')).toBeNull();
  });

  it('「前の月」「今月」も移る。「今月」は今日の月に戻る', async () => {
    renderCalendar({ initialMonth: '2027-05', initialAlmanac: ok(almanacOf('2027-05')), initialEvents: ok(eventsOf('2027-05')) });
    fireEvent.click(navButton(PREV));
    await waitFor(() => expect(caption()).toBe(monthYear('2027-04')));
    expect(new URLSearchParams(window.location.search).get('month')).toBe('2027-04');
    fireEvent.click(navButton(THIS));
    await waitFor(() => expect(caption()).toBe(monthYear('2027-03')));
    expect(new URLSearchParams(window.location.search).get('month')).toBe('2027-03');
    expect(table().querySelector('[aria-current="date"]')).not.toBeNull();
  });

  it('続けて押すと前の要求を止め、最後に選んだ月だけを描く', async () => {
    let first = true;
    const signals: (AbortSignal | undefined)[] = [];
    almanacResponder = (query, signal) => {
      signals.push(signal);
      if (first) {
        first = false;
        return untilAborted(signal);
      }
      return json(almanacOf(query.get('from')?.slice(0, 7) ?? ''));
    };
    renderCalendar();
    fireEvent.click(navButton(NEXT));
    fireEvent.click(navButton(NEXT));
    expect(signals[0]?.aborted).toBe(true);
    // 2 回目は表示中の 3 月から数えた次の月（まだ移っていない）
    await waitFor(() => expect(caption()).toBe(monthYear('2027-04')));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(new URLSearchParams(window.location.search).get('month')).toBe('2027-04');
  });

  it('部品を外すと、送っている要求を止める', () => {
    const signals: (AbortSignal | undefined)[] = [];
    almanacResponder = (_query, signal) => {
      signals.push(signal);
      return untilAborted(signal);
    };
    const { unmount } = renderCalendar();
    fireEvent.click(navButton(NEXT));
    unmount();
    expect(signals[0]?.aborted).toBe(true);
  });

  it('描いたとき URL の月がサーバの月と違えば（ブラウザの「戻る」で、移る前の月のページが戻ったとき）、URL の月を取り直す', async () => {
    window.history.replaceState(null, '', '/calendar?month=2027-04&lang=en');
    const { container } = renderCalendar();
    expect(requests()).toEqual([
      { path: '/api/almanac/days', from: '2027-04-01', to: '2027-04-30' },
      { path: '/api/astronomy/events', from: '2027-04-01', to: '2027-04-30' },
    ]);
    await waitFor(() => expect(caption()).toBe(monthYear('2027-04')));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(monthYear('2027-04'));
    expect(status(container)).toBe(raw('ja', 'calendar.nav.shown').replace('{month}', monthYear('2027-04')));
    expect(window.location.search).toBe('?month=2027-04&lang=en');
  });

  it('URL の月がサーバの月と同じか、不正な月なら、描いたときに要求を送らない', () => {
    window.history.replaceState(null, '', '/calendar?month=2027-03');
    const { unmount } = renderCalendar();
    unmount();
    window.history.replaceState(null, '', '/calendar?month=2027-13');
    renderCalendar({ notice: 'invalid' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('移ったあとでサーバから新しい月の props が届いたら（同じページへの遷移）、その月を描き直す', async () => {
    const view = (month: string, notice: MonthCalendarProps['notice'] = null) => (
      <MonthCalendar
        initialMonth={month}
        initialAlmanac={ok(almanacOf(month))}
        initialEvents={ok(eventsOf(month))}
        today="2027-03-15"
        notice={notice}
      />
    );
    const { rerender, container } = renderCalendar();
    fireEvent.click(navButton(NEXT));
    await waitFor(() => expect(caption()).toBe(monthYear('2027-04')));
    // ヘッダーの「/calendar」などで移ると、App Router は部品を作り直さずに新しい props を渡す
    rerender(view('2027-03', 'invalid'));
    expect(caption()).toBe(monthYear('2027-03'));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(monthYear('2027-03'));
    expect(table().querySelector('[aria-current="date"]')).not.toBeNull();
    expect(container.textContent).toContain(raw('ja', 'calendar.month-invalid'));
    expect(status(container)).toBe('');
  });

  it('移動の要求を送っている間にサーバから新しい props が届いたら、その要求を止めて結果を使わない', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    almanacResponder = (_query, signal) => {
      signals.push(signal);
      return untilAborted(signal);
    };
    const { rerender } = renderCalendar();
    fireEvent.click(navButton(NEXT));
    rerender(
      <MonthCalendar initialMonth="2027-05" initialAlmanac={ok(almanacOf('2027-05'))} initialEvents={ok(eventsOf('2027-05'))} today="2027-03-15" notice={null} />,
    );
    await waitFor(() => expect(signals[0]?.aborted).toBe(true));
    expect(caption()).toBe(monthYear('2027-05'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('1900-01 では「前の月」を、2100-12 では「次の月」を選べない (7.10)', () => {
    const { unmount } = renderCalendar({ initialMonth: '1900-01', initialAlmanac: ok(almanacOf('1900-01')), initialEvents: ok(eventsOf('1900-01')) });
    expect(navButton(PREV).disabled).toBe(true);
    expect(navButton(NEXT).disabled).toBe(false);
    unmount();
    renderCalendar({ initialMonth: '2100-12', initialAlmanac: ok(almanacOf('2100-12')), initialEvents: ok(eventsOf('2100-12')) });
    expect(navButton(PREV).disabled).toBe(false);
    expect(navButton(NEXT).disabled).toBe(true);
  });

  it('範囲の端に移ると、その向きのボタンを選べなくなる (7.10)', async () => {
    renderCalendar({ initialMonth: '2100-11', initialAlmanac: ok(almanacOf('2100-11')), initialEvents: ok(eventsOf('2100-11')) });
    expect(navButton(NEXT).disabled).toBe(false);
    fireEvent.click(navButton(NEXT));
    await waitFor(() => expect(caption()).toBe(monthYear('2100-12')));
    expect(navButton(NEXT).disabled).toBe(true);
  });
});

describe('MonthCalendar（取得の失敗と案内）(7.9, 12.1, 12.2, 12.3)', () => {
  it.each<Locale>(['ja', 'en'])('暦の取得に失敗したら、前の月の格子を残して警告を出し、URL を書き換えない（%s）(12.1)', async (locale) => {
    almanacResponder = () => json(errorBody('internal', 'error.server'), 500);
    const { container } = renderCalendar({}, locale);
    fireEvent.click(screen.getAllByRole('button')[2] as HTMLElement);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(raw(locale, 'error.server'));
    expect(caption()).toBe(monthYear('2027-03', locale));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(monthYear('2027-03', locale));
    expect(within(table()).getAllByRole('link')).toHaveLength(31);
    expect(window.location.search).toBe('?lang=en&theme=dark');
    expect(status(container)).toBe('');
    // 前の月の天文現象の印も残る
    expect(table().querySelectorAll('[data-mark="event"]')).toHaveLength(1);
  });

  it('通信の失敗は error.fetch の警告にする (12.1)', async () => {
    almanacResponder = () => {
      throw new TypeError('Failed to fetch');
    };
    renderCalendar();
    fireEvent.click(navButton(NEXT));
    expect((await screen.findByRole('alert')).textContent).toBe(raw('ja', 'error.fetch'));
    expect(caption()).toBe(monthYear('2027-03'));
  });

  it.each<Locale>(['ja', 'en'])('利用回数の制限（429）では、時間をおいて試す案内を出す（%s）(12.2)', async (locale) => {
    almanacResponder = () => json(errorBody('rate_limited', 'error.rate-limited'), 429);
    renderCalendar({}, locale);
    fireEvent.click(screen.getAllByRole('button')[2] as HTMLElement);
    expect((await screen.findByRole('alert')).textContent).toBe(raw(locale, 'error.rate-limited'));
    expect(caption()).toBe(monthYear('2027-03', locale));
  });

  it('失敗のあと移動に成功すると、警告を消して新しい月を描く', async () => {
    almanacResponder = () => json(errorBody('internal', 'error.server'), 500);
    renderCalendar();
    fireEvent.click(navButton(NEXT));
    await screen.findByRole('alert');
    almanacResponder = (query) => json(almanacOf(query.get('from')?.slice(0, 7) ?? ''));
    fireEvent.click(navButton(NEXT));
    await waitFor(() => expect(caption()).toBe(monthYear('2027-04')));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each<Locale>(['ja', 'en'])('天文現象の取得だけが失敗したら、暦を描き、印を出せなかったことを出す（%s）(12.3)', async (locale) => {
    eventsResponder = () => json(errorBody('internal', 'error.server'), 500);
    renderCalendar({}, locale);
    fireEvent.click(screen.getAllByRole('button')[2] as HTMLElement);
    await waitFor(() => expect(caption()).toBe(monthYear('2027-04', locale)));
    expect(screen.getByRole('alert').textContent).toBe(raw(locale, 'calendar.events-unavailable'));
    expect(table().querySelector('[data-mark="event"]')).toBeNull();
    expect(new URLSearchParams(window.location.search).get('month')).toBe('2027-04');
  });

  it('初めの天文現象の取得が失敗していたら、暦を描き、印を出せなかったことを出す (12.3)', () => {
    renderCalendar({ initialEvents: { ok: false, messageKey: 'error.server' } });
    expect(screen.getByRole('alert').textContent).toBe(raw('ja', 'calendar.events-unavailable'));
    expect(table().querySelector('[data-mark="event"]')).toBeNull();
    expect(within(table()).getAllByRole('link')).toHaveLength(31);
  });

  it('初めの暦の取得が失敗していたら、表の代わりに警告を出し、移動はできる (12.1, 12.2)', async () => {
    renderCalendar({ initialAlmanac: { ok: false, messageKey: 'error.rate-limited' } });
    expect(screen.getByRole('alert').textContent).toBe(raw('ja', 'error.rate-limited'));
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(monthYear('2027-03'));
    fireEvent.click(navButton(NEXT));
    await waitFor(() => expect(caption()).toBe(monthYear('2027-04')));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([['invalid'], ['out-of-range']] as const)('不正な月（%s）の案内を出す (7.9)', (notice) => {
    const { container } = renderCalendar({ notice });
    expect(container.querySelector('[data-calendar-notice]')?.textContent).toBe(raw('ja', 'calendar.month-invalid'));
  });

  it('案内がなければ出さない', () => {
    const { container } = renderCalendar();
    expect(container.querySelector('[data-calendar-notice]')).toBeNull();
  });

  it('英語でも不正な月の案内と移動のボタンの名前を出す (7.9, 10.4)', async () => {
    const { container } = renderCalendar({ notice: 'invalid' }, 'en');
    expect(container.querySelector('[data-calendar-notice]')?.textContent).toBe(raw('en', 'calendar.month-invalid'));
    const next = screen.getByRole('button', { name: new RegExp(`^${raw('en', 'calendar.nav.next')}`) });
    await act(async () => {
      fireEvent.click(next);
    });
    await waitFor(() => expect(caption()).toBe(monthYear('2027-04', 'en')));
  });
});

// ---- 狭い幅の格子と選んだ日の要約（7.7、7.8） ----
// 600px 未満への切り替えは CSS（jsdom は media query を評価しない）なので、ここでは DOM の構造と操作を確かめる

const gridLabel = (month: string, locale: Locale = 'ja'): string => raw(locale, 'calendar.grid-label').replace('{month}', monthYear(month, locale));
const compactGrid = (month = '2027-03', locale: Locale = 'ja'): HTMLElement => screen.getByRole('grid', { name: gridLabel(month, locale) });
const dayButton = (date: string): HTMLButtonElement => {
  const button = document.querySelector<HTMLButtonElement>(`[role="grid"] button[data-date="${date}"]`);
  if (button === null) throw new Error(`no day button ${date}`);
  return button;
};
/** 選ばれている日（aria-selected="true" の td の中のボタンの日付） */
const selectedDates = (): string[] =>
  Array.from(document.querySelectorAll('[role="grid"] td[aria-selected="true"] button')).map((button) => button.getAttribute('data-date') ?? '');
const summary = (locale: Locale = 'ja'): HTMLElement => screen.getByRole('region', { name: raw(locale, 'calendar.summary-label') });
const press = (date: string, key: string): boolean => fireEvent.keyDown(dayButton(date), { key });

describe('MonthCalendar（狭い幅の格子）(7.8)', () => {
  it.each<Locale>(['ja', 'en'])('小さなマスの grid を、表示中の年月の名前と月曜始まりの曜日の見出しで出す（%s）', (locale) => {
    renderCalendar({}, locale);
    const grid = compactGrid('2027-03', locale);
    expect(grid.tagName).toBe('TABLE');
    expect(grid.closest('[data-layout="compact"]')).not.toBeNull();
    const headers = Array.from(grid.querySelectorAll('thead th'));
    expect(headers.map((th) => th.getAttribute('data-weekday'))).toEqual(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
    const expected = Array.from({ length: 7 }, (_, i) => formatDate(`2024-01-0${i + 1}`, 'weekday', { locale }));
    expect(headers.map((th) => th.textContent)).toEqual(expected);
  });

  it('各日は小さなマス（compact）を中に持つボタンで、月の外は空のマス。今日の td に aria-current="date"', () => {
    renderCalendar();
    const grid = compactGrid();
    const rows = Array.from(grid.querySelectorAll('tbody tr'));
    expect(rows).toHaveLength(5);
    const cells = rows.flatMap((row) => Array.from(row.querySelectorAll('td')));
    expect(cells).toHaveLength(35);
    const buttons = Array.from(grid.querySelectorAll('button'));
    expect(buttons).toHaveLength(31);
    expect(buttons.every((button) => button.getAttribute('type') === 'button')).toBe(true);
    expect(buttons.every((button) => button.querySelector('[data-day-cell][data-compact][role="img"]') !== null)).toBe(true);
    expect(cells.slice(31).every((td) => td.querySelector('button') === null && !td.hasAttribute('aria-selected'))).toBe(true);
    const current = cells.filter((td) => td.getAttribute('aria-current') === 'date');
    expect(current).toEqual([cells[14]]);
    // ボタンの名前は小さなマスの読み上げの文（日付の長い形を含む）
    expect(dayButton('2027-03-10').querySelector('[role="img"]')?.getAttribute('aria-label')).toContain(
      formatDate('2027-03-10', 'date-long', { locale: 'ja' }),
    );
    // 天文現象の印は小さなマスにも出す
    expect(dayButton('2027-03-10').querySelector('[data-mark="event"]')).not.toBeNull();
  });

  it('最初に選ぶ日は、今日がその月にあれば今日。選んだ日のボタンだけが Tab で入れる（roving tabindex）', () => {
    renderCalendar();
    expect(selectedDates()).toEqual(['2027-03-15']);
    const grid = compactGrid();
    const tds = Array.from(grid.querySelectorAll('td')).filter((td) => td.querySelector('button') !== null);
    expect(tds.filter((td) => td.getAttribute('aria-selected') === 'false')).toHaveLength(30);
    const focusable = Array.from(grid.querySelectorAll('button')).filter((button) => button.tabIndex === 0);
    expect(focusable).toEqual([dayButton('2027-03-15')]);
    expect(Array.from(grid.querySelectorAll('button')).filter((button) => button.getAttribute('tabindex') === '-1')).toHaveLength(30);
  });

  it('今日がその月になければ、最初に選ぶ日は 1 日', () => {
    renderCalendar({ initialMonth: '2027-05', initialAlmanac: ok(almanacOf('2027-05')), initialEvents: ok(eventsOf('2027-05')) });
    expect(selectedDates()).toEqual(['2027-05-01']);
    expect(dayButton('2027-05-01').tabIndex).toBe(0);
  });

  it('矢印キーで ±1 日、±7 日、Home／End で週の始まりと終わりの日を選び、選んだ日にフォーカスを移す', () => {
    renderCalendar();
    // 2027-03-15 は月曜日
    const steps: [string, string, string][] = [
      ['2027-03-15', 'ArrowRight', '2027-03-16'],
      ['2027-03-16', 'ArrowDown', '2027-03-23'],
      ['2027-03-23', 'ArrowLeft', '2027-03-22'],
      ['2027-03-22', 'ArrowUp', '2027-03-15'],
      ['2027-03-15', 'End', '2027-03-21'],
      ['2027-03-21', 'Home', '2027-03-15'],
    ];
    for (const [from, key, to] of steps) {
      dayButton(from).focus();
      const notPrevented = press(from, key);
      expect(notPrevented).toBe(false);
      expect(selectedDates()).toEqual([to]);
      expect(document.activeElement).toBe(dayButton(to));
      expect(dayButton(to).tabIndex).toBe(0);
      expect(dayButton(from).tabIndex).toBe(-1);
    }
  });

  it('月の端では、月の外へ出ずに 1 日か月末で止まる', () => {
    // 2027-05-01 は土曜日、31 日は月曜日
    renderCalendar({ initialMonth: '2027-05', initialAlmanac: ok(almanacOf('2027-05')), initialEvents: ok(eventsOf('2027-05')) });
    for (const key of ['ArrowLeft', 'ArrowUp', 'Home']) {
      press('2027-05-01', key);
      expect(selectedDates()).toEqual(['2027-05-01']);
    }
    press('2027-05-03', 'ArrowUp');
    expect(selectedDates()).toEqual(['2027-05-01']);
    press('2027-05-28', 'ArrowDown');
    expect(selectedDates()).toEqual(['2027-05-31']);
    for (const key of ['ArrowRight', 'ArrowDown', 'End']) {
      press('2027-05-31', key);
      expect(selectedDates()).toEqual(['2027-05-31']);
    }
    // 31 日は月曜日（週の始まり）なので、Home では動かない。上の End は週の終わり（6 月 6 日）が月の外なので月末で止まる
    press('2027-05-31', 'Home');
    expect(selectedDates()).toEqual(['2027-05-31']);
    // 週の始まり（月曜）が月の前なら、1 日で止まる（1 日は土曜日）
    press('2027-05-02', 'Home');
    expect(selectedDates()).toEqual(['2027-05-01']);
    press('2027-05-26', 'End');
    expect(selectedDates()).toEqual(['2027-05-30']);
  });

  it('ほかのキーは扱わない（既定の動作を止めない）', () => {
    renderCalendar();
    expect(press('2027-03-15', 'Enter')).toBe(true);
    expect(press('2027-03-15', 'a')).toBe(true);
    expect(selectedDates()).toEqual(['2027-03-15']);
  });

  it('日のボタンを押すと、その日を選ぶ', () => {
    renderCalendar();
    fireEvent.click(dayButton('2027-03-03'));
    expect(selectedDates()).toEqual(['2027-03-03']);
    expect(dayButton('2027-03-03').tabIndex).toBe(0);
    expect(document.activeElement).toBe(dayButton('2027-03-03'));
  });
});

describe('MonthCalendar（選んだ日の要約）(7.7, 7.8)', () => {
  it.each<Locale>(['ja', 'en'])('格子の下に、選んだ日の日付の見出し、1 日のマス（PC の形）、日の詳細へのリンクを出す（%s）', (locale) => {
    renderCalendar({}, locale);
    const panel = summary(locale);
    expect(panel.getAttribute('aria-live')).toBe('polite');
    expect(within(panel).getByRole('heading', { level: 3 }).textContent).toBe(formatDate('2027-03-15', 'date-long', { locale }));
    const cell = panel.querySelector('[data-day-cell]');
    expect(cell).not.toBeNull();
    expect(cell?.hasAttribute('data-compact')).toBe(false);
    expect(within(panel).getByText(raw(locale, 'calendar.today'))).toBeTruthy();
    const link = within(panel).getByRole('link', { name: raw(locale, 'calendar.open-day-detail') });
    expect(link.getAttribute('href')).toBe('/calendar/2027-03-15');
    // 要約は格子のあと
    expect(compactGrid('2027-03', locale).compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('選ぶ日を変えると、要約もその日にする', () => {
    renderCalendar();
    press('2027-03-15', 'ArrowLeft');
    press('2027-03-14', 'ArrowUp');
    const panel = summary();
    expect(within(panel).getByRole('heading', { level: 3 }).textContent).toBe(formatDate('2027-03-07', 'date-long', { locale: 'ja' }));
    expect(within(panel).getByRole('link', { name: raw('ja', 'calendar.open-day-detail') }).getAttribute('href')).toBe('/calendar/2027-03-07');
    expect(within(panel).queryByText(raw('ja', 'calendar.today'))).toBeNull();
    fireEvent.click(dayButton('2027-03-10'));
    expect(within(summary()).getByRole('heading', { level: 3 }).textContent).toBe(formatDate('2027-03-10', 'date-long', { locale: 'ja' }));
    // 選んだ日の天文現象の印も出す
    expect(summary().querySelector('[data-mark="event"]')).not.toBeNull();
  });

  it('月を移ったら選ぶ日を決め直す（今日のない月は 1 日、今日の月は今日）', async () => {
    renderCalendar();
    fireEvent.click(dayButton('2027-03-20'));
    fireEvent.click(navButton(NEXT));
    await waitFor(() => expect(caption()).toBe(monthYear('2027-04')));
    expect(compactGrid('2027-04')).toBeTruthy();
    expect(selectedDates()).toEqual(['2027-04-01']);
    expect(within(summary()).getByRole('link', { name: raw('ja', 'calendar.open-day-detail') }).getAttribute('href')).toBe('/calendar/2027-04-01');
    fireEvent.click(dayButton('2027-04-09'));
    fireEvent.click(navButton(THIS));
    await waitFor(() => expect(caption()).toBe(monthYear('2027-03')));
    expect(selectedDates()).toEqual(['2027-03-15']);
    expect(within(summary()).getByRole('heading', { level: 3 }).textContent).toBe(formatDate('2027-03-15', 'date-long', { locale: 'ja' }));
  });

  it('選んだ月に戻っても、前にその月で選んだ日ではなく、最初に選ぶ日にする', async () => {
    renderCalendar();
    fireEvent.click(dayButton('2027-03-20'));
    fireEvent.click(navButton(NEXT));
    await waitFor(() => expect(caption()).toBe(monthYear('2027-04')));
    expect(selectedDates()).toEqual(['2027-04-01']);
    fireEvent.click(navButton(THIS));
    await waitFor(() => expect(caption()).toBe(monthYear('2027-03')));
    expect(selectedDates()).toEqual(['2027-03-15']);
  });

  it('選んでいる日を押してから月を移って戻っても、移動のボタンのフォーカスを奪わない', async () => {
    renderCalendar();
    fireEvent.click(dayButton('2027-03-15'));
    fireEvent.click(navButton(NEXT));
    await waitFor(() => expect(caption()).toBe(monthYear('2027-04')));
    const thisMonth = navButton(THIS);
    thisMonth.focus();
    fireEvent.click(thisMonth);
    await waitFor(() => expect(caption()).toBe(monthYear('2027-03')));
    expect(selectedDates()).toEqual(['2027-03-15']);
    expect(document.activeElement).toBe(navButton(THIS));
  });

  it('暦の取得に失敗して前の月が残るときは、選んだ日もそのまま', async () => {
    almanacResponder = () => json(errorBody('internal', 'error.server'), 500);
    renderCalendar();
    fireEvent.click(dayButton('2027-03-20'));
    fireEvent.click(navButton(NEXT));
    await screen.findByRole('alert');
    expect(selectedDates()).toEqual(['2027-03-20']);
    expect(within(summary()).getByRole('heading', { level: 3 }).textContent).toBe(formatDate('2027-03-20', 'date-long', { locale: 'ja' }));
  });

  it('初めの暦の取得が失敗していたら、格子も要約も出さない', () => {
    renderCalendar({ initialAlmanac: { ok: false, messageKey: 'error.server' } });
    expect(screen.queryByRole('grid')).toBeNull();
    expect(screen.queryByRole('region', { name: raw('ja', 'calendar.summary-label') })).toBeNull();
  });
});
