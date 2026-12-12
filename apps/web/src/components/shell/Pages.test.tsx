import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDate, loadMessages, type MessageKey } from '@menehune/i18n';
import type { AlmanacData, MonthEventsData } from '../../features/almanac-calendar/load';
import type { EventsData, LoadResult } from '../../features/astronomy-events/load';

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => request.headers,
}));
// 天文現象のページの読み込み（サーバの API の呼び出し）を差し替える
const astro = vi.hoisted(() => ({ events: null as LoadResult<EventsData> | null }));
vi.mock('../../features/astronomy-events/load', () => ({
  loadEvents: vi.fn(async () => astro.events),
  loadRiseSet: vi.fn(async () => null),
}));
// 月のカレンダーのページの読み込み（サーバの API のクライアントと、暦と天文現象の窓口）を差し替える
const almanac = vi.hoisted(() => ({
  client: { server: true },
  days: null as LoadResult<AlmanacData> | null,
  events: null as LoadResult<MonthEventsData> | null,
}));
vi.mock('../../platform/api-client-server', () => ({
  getServerApiClient: vi.fn(async () => almanac.client),
}));
vi.mock('../../features/almanac-calendar/load', () => ({
  loadAlmanac: vi.fn(async () => almanac.days),
  loadMonthEvents: vi.fn(async () => almanac.events),
}));

const { renderWithI18n } = await import('../../test/render');
const loadMessagesJa = () => loadMessages('ja');
const { pendingMetadata } = await import('./pending-metadata');

beforeEach(() => {
  request.headers = new Headers();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// 準備中の 6 つの行き先と、見出しにするモック集の画面の題名のキー (7.11)
const PENDING_ROUTES: [string, () => Promise<{ default: ComponentType }>, MessageKey][] = [
  ['/', () => import('../../app/page'), 'screen.top.title'],
  ['/star-chart', () => import('../../app/star-chart/page'), 'screen.star-chart.title'],
  ['/my-posts', () => import('../../app/my-posts/page'), 'screen.my-posts.title'],
  ['/settings', () => import('../../app/settings/page'), 'screen.settings.title'],
  ['/login', () => import('../../app/login/page'), 'screen.login.title'],
  ['/admin', () => import('../../app/admin/page'), 'screen.admin.title'],
];

describe('準備中のページ (7.11)', () => {
  it.each(PENDING_ROUTES)('%s は、画面の題名の見出しと準備中の文を出す', async (_path, load, titleKey) => {
    const { default: Page } = await load();
    const { messages } = { messages: (await import('@menehune/i18n')).loadMessages('ja') };
    renderWithI18n(<Page />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(messages[titleKey]);
    expect(screen.getByText('このページは準備中です。公開まで、しばらくお待ちください。')).toBeTruthy();
  });

  it('英語なら英語の辞書で出す', async () => {
    const { default: Page } = await import('../../app/star-chart/page');
    renderWithI18n(<Page />, { locale: 'en' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Star Chart');
  });

  it('ページの題名は、要求の言語の画面の題名', async () => {
    expect(await pendingMetadata('screen.star-chart.title')).toEqual({ title: '星図' });
  });
});

describe('月のカレンダーのページ (7.1, 7.2, 7.9, 10.4)', () => {
  /** 月の全日の暦の応答（祝日も印もない日） */
  function almanacOf(from: string, to: string): AlmanacData {
    const last = Number(to.slice(8, 10));
    const month = from.slice(0, 7);
    const days = Array.from({ length: last }, (_, index) => {
      const date = `${month}-${String(index + 1).padStart(2, '0')}`;
      return {
        date,
        weekday: new Date(`${date}T00:00:00Z`).getUTCDay(),
        rokuyo: 'taian',
        lunar: { month: 2, day: 1, leap: false, ambiguous: false },
        moonAge: 3.2,
        moonPhase: null,
        sekki: null,
        kou: { id: 'k10', day: 2, start: false },
        zassetsu: [],
        holiday: null,
      };
    });
    return { days, accuracy: { verified: true } } as AlmanacData;
  }

  /** 月の 10 日に満月の天文現象が 1 件ある応答 */
  function eventsOf(from: string, to: string): MonthEventsData {
    const date = `${from.slice(0, 7)}-10`;
    return {
      from,
      to,
      events: [{ id: `full-moon:moon:${date}`, kind: 'moon-phase', type: 'full-moon', at: `${date}T03:00:00Z`, date, bodies: ['moon'] }],
      accuracy: { verified: true },
    } as MonthEventsData;
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 日本時間 2027-03-01 00:30（UTC ではまだ 2 月。今月は日本時間で決める）
    vi.setSystemTime(new Date('2027-02-28T15:30:00Z'));
    window.history.replaceState(null, '', '/calendar');
    const { loadAlmanac, loadMonthEvents } = await import('../../features/almanac-calendar/load');
    vi.mocked(loadAlmanac).mockImplementation(async (_client, from, to) => almanac.days ?? { ok: true, data: almanacOf(from, to) });
    vi.mocked(loadMonthEvents).mockImplementation(async (_client, from, to) => almanac.events ?? { ok: true, data: eventsOf(from, to) });
  });

  afterEach(async () => {
    vi.useRealTimers();
    almanac.days = null;
    almanac.events = null;
    const { loadAlmanac, loadMonthEvents } = await import('../../features/almanac-calendar/load');
    vi.mocked(loadAlmanac).mockReset();
    vi.mocked(loadMonthEvents).mockReset();
  });

  async function renderCalendar(searchParams: Record<string, string | string[]> = {}, locale: 'ja' | 'en' = 'ja') {
    // getT（サーバ）は要求の言語を、useT（Client）は Provider の言語を読むので、両方をそろえる
    if (locale === 'en') request.headers.set('accept-language', 'en');
    const { default: Page } = await import('../../app/calendar/page');
    // Server の部品なので、待ってから言語の Provider で包んで描く
    return renderWithI18n(<>{await Page({ searchParams: Promise.resolve(searchParams) })}</>, { locale });
  }

  const monthYear = (month: string, locale: 'ja' | 'en' = 'ja'): string => formatDate(`${month}-01`, 'month-year', { locale });

  async function loaded() {
    const { loadAlmanac, loadMonthEvents } = await import('../../features/almanac-calendar/load');
    return { almanac: vi.mocked(loadAlmanac).mock.calls, events: vi.mocked(loadMonthEvents).mock.calls };
  }

  it('月を指定しなければ、日本時間の今月の 1 日から月末までの暦と天文現象を、サーバのクライアントで読み込む。認証は見ない (7.1)', async () => {
    await renderCalendar();
    // Cookie もヘッダーもない未ログインの要求でも読み込む
    expect(await loaded()).toEqual({
      almanac: [[almanac.client, '2027-03-01', '2027-03-31']],
      events: [[almanac.client, '2027-03-01', '2027-03-31']],
    });
  });

  it('見出しは画面の名前（h1）と表示中の年月（h2 は 1 つ）。月の表と凡例を出し、準備中の文は出さない (7.1)', async () => {
    await renderCalendar();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('月のカレンダー');
    const months = screen.getAllByRole('heading', { level: 2 });
    expect(months.map((heading) => heading.textContent)).toEqual([monthYear('2027-03')]);
    const table = screen.getByRole('table');
    expect(table.querySelector('caption')?.textContent).toBe(monthYear('2027-03'));
    expect(within(table).getAllByRole('link')).toHaveLength(31);
    // 今日（日本時間）のマス
    expect(table.querySelector('[aria-current="date"] a')?.getAttribute('href')).toBe('/calendar/2027-03-01');
    // 天文現象の印
    expect(table.querySelectorAll('[data-mark="event"]')).toHaveLength(1);
    expect(screen.queryByText('指定された月は表示できないため、今月を表示しています。')).toBeNull();
    expect(screen.queryByText('このページは準備中です。公開まで、しばらくお待ちください。')).toBeNull();
  });

  it('URL の月（?month=YYYY-MM）を表示する (7.2)', async () => {
    await renderCalendar({ month: '2027-05' });
    expect(await loaded()).toEqual({
      almanac: [[almanac.client, '2027-05-01', '2027-05-31']],
      events: [[almanac.client, '2027-05-01', '2027-05-31']],
    });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(monthYear('2027-05'));
    expect(screen.queryByText('指定された月は表示できないため、今月を表示しています。')).toBeNull();
  });

  it('初めの表示では URL を書き換えない (7.6)', async () => {
    window.history.replaceState(null, '', '/calendar?month=2027-05&lang=en');
    await renderCalendar({ month: '2027-05', lang: 'en' });
    expect(window.location.pathname + window.location.search).toBe('/calendar?month=2027-05&lang=en');
  });

  it.each([
    ['形の誤り', '2027-13'],
    ['形の誤り（日まで）', '2027-03-01'],
    ['空', ''],
    ['対象期間の前', '1899-12'],
    ['対象期間の後', '2101-01'],
  ])('%s（%s）なら、今月を表示し、指定された月を表示できないことを案内する (7.9)', async (_name, month) => {
    await renderCalendar({ month });
    expect(await loaded()).toEqual({
      almanac: [[almanac.client, '2027-03-01', '2027-03-31']],
      events: [[almanac.client, '2027-03-01', '2027-03-31']],
    });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(monthYear('2027-03'));
    expect(screen.getByText('指定された月は表示できないため、今月を表示しています。')).toBeTruthy();
  });

  it('月が URL に 2 つあれば、はじめの月を読む', async () => {
    await renderCalendar({ month: ['2027-05', '2027-06'] });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(monthYear('2027-05'));
  });

  it('英語なら英語の辞書で出す (10.4)', async () => {
    await renderCalendar({ month: '1899-12' }, 'en');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Monthly Calendar');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(monthYear('2027-03', 'en'));
    expect(screen.getByText("The requested month can't be shown, so this month is shown instead.")).toBeTruthy();
  });

  it('暦の読み込みに失敗したら、カレンダーの場所に警告を出す (12.1)', async () => {
    almanac.days = { ok: false, messageKey: 'error.server' };
    await renderCalendar();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('月のカレンダー');
    expect(screen.getByRole('alert').textContent).toBe('サーバでエラーが起きました。時間をおいてもう一度お試しください。');
  });

  it('天文現象の読み込みだけが失敗したら、暦を描き、印を出せなかったことを出す (12.3)', async () => {
    almanac.events = { ok: false, messageKey: 'error.server' };
    await renderCalendar();
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('link')).toHaveLength(31);
    expect(table.querySelectorAll('[data-mark="event"]')).toHaveLength(0);
    expect(document.body.textContent).toContain(loadMessagesJa()['calendar.events-unavailable']);
  });

  it('ページの題名は、要求の言語の画面の題名', async () => {
    const { generateMetadata } = await import('../../app/calendar/page');
    expect(await generateMetadata()).toEqual({ title: '月のカレンダー' });
  });
});

describe('天文現象のページ (6.1, 6.8, 6.9)', () => {
  const fullMoon = { id: 'full-moon:moon:2027-02-20T23:24:00Z', kind: 'moon-phase', type: 'full-moon', at: '2027-02-20T23:24:00Z', date: '2027-02-21', bodies: ['moon'] } as const;
  const opposition = { id: 'opposition:mars:2027-02-19T15:00:00Z', kind: 'planet-opposition', type: 'opposition', at: '2027-02-19T15:00:00Z', date: '2027-02-20', bodies: ['mars'] } as const;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 日本時間 2027-02-21 09:00
    vi.setSystemTime(new Date('2027-02-21T00:00:00Z'));
    astro.events = { ok: true, data: { from: '2027-02-01', to: '2027-02-28', events: [opposition, fullMoon], accuracy: { verified: true } } };
  });

  afterEach(async () => {
    vi.useRealTimers();
    const { loadEvents } = await import('../../features/astronomy-events/load');
    vi.mocked(loadEvents).mockClear();
  });

  async function renderAstroEvents(locale: 'ja' | 'en' = 'ja') {
    // getT（サーバ）は要求の言語を、useT（Client）は Provider の言語を読むので、両方をそろえる
    if (locale === 'en') request.headers.set('accept-language', 'en');
    const { default: Page } = await import('../../app/astro-events/page');
    // Server の部品なので、待ってから言語の Provider で包んで描く
    return renderWithI18n(<>{await Page()}</>, { locale });
  }

  it('今月の 1 日から月末までを、すべての種類で読み込む。認証は見ない (6.1, 6.8)', async () => {
    const { loadEvents } = await import('../../features/astronomy-events/load');
    await renderAstroEvents();
    // 種類は省く（すべて）。Cookie もヘッダーもない未ログインの要求でも読み込む
    expect(vi.mocked(loadEvents).mock.calls).toEqual([[{ from: '2027-02-01', to: '2027-02-28' }]]);
  });

  it('題名、導入の文、一覧の見出しの領域の中に、件数と一覧と開いた絞り込みを出す (6.1)', async () => {
    await renderAstroEvents();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('天文現象');
    expect(screen.getByText('惑星現象と、月の朔・上弦・望・下弦、最北・最南、近地点・遠地点を、日時と種類で一覧にします。期間と種類で絞り込めます。')).toBeTruthy();
    const region = screen.getByRole('region', { name: '天文現象の一覧' });
    expect(within(region).getByRole('heading', { level: 2 }).textContent).toBe('天文現象の一覧');
    expect(within(region).getByRole('status').textContent).toBe('2件の天文現象');
    const list = within(region).getByRole('list', { name: '天文現象の一覧' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(list.textContent).toContain('火星が衝');
    // 絞り込みは開いた形（details に入れない）で、期間は今月
    expect(region.querySelector('details')).toBeNull();
    expect((within(region).getByLabelText('開始日') as HTMLInputElement).value).toBe('2027-02-01');
    expect((within(region).getByLabelText('終了日') as HTMLInputElement).value).toBe('2027-02-28');
    expect(screen.queryByText('このページは準備中です。公開まで、しばらくお待ちください。')).toBeNull();
  });

  it('英語なら英語の辞書で出す (6.9)', async () => {
    await renderAstroEvents('en');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Astronomical Events');
    const region = screen.getByRole('region', { name: 'Astronomical events' });
    expect(within(region).getByRole('status').textContent).toBe('2 astronomical events');
  });

  it('読み込みに失敗したら、一覧の場所に警告を出す', async () => {
    astro.events = { ok: false, messageKey: 'error.server' };
    await renderAstroEvents();
    const region = screen.getByRole('region', { name: '天文現象の一覧' });
    expect(within(region).getByRole('alert').textContent).toBe('サーバでエラーが起きました。時間をおいてもう一度お試しください。');
  });

  it('ページの題名は、要求の言語の画面の題名', async () => {
    const { generateMetadata } = await import('../../app/astro-events/page');
    expect(await generateMetadata()).toEqual({ title: '天文現象' });
  });
});

describe('見つからないページ (10.1)', () => {
  it('見つからない旨と、トップへのリンクを、表示の言語で出す', async () => {
    request.headers.set('accept-language', 'en');
    const { default: NotFound } = await import('../../app/not-found');
    render(await NotFound());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe("We couldn't find the page you're looking for.");
    expect(screen.getByRole('link', { name: 'Go to the top page' }).getAttribute('href')).toBe('/');
  });
});

describe('描画中のエラーのページ (10.2)', () => {
  it('サーバのエラーの文とトップへのリンクを出し、エラーの詳細は出さない', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { default: ErrorPage } = await import('../../app/error');
    const error = Object.assign(new Error('relation "secret_table" does not exist'), { digest: 'abc123' });
    renderWithI18n(<ErrorPage error={error} retry={() => {}} reset={() => {}} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('サーバでエラーが起きました。時間をおいてもう一度お試しください。');
    expect(screen.getByRole('link', { name: 'トップページへ' }).getAttribute('href')).toBe('/');
    expect(document.body.textContent).not.toContain('secret_table');
    expect(document.body.textContent).not.toContain('abc123');
    // 照合のための digest だけをログに出す
    expect(log.mock.calls.flat().join(' ')).toContain('abc123');
    expect(log.mock.calls.flat().join(' ')).not.toContain('secret_table');
  });
});

describe('最後の手段のエラーのページ (10.2)', () => {
  it('辞書を使わず、日英の固定の文とトップへのリンクを出す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { default: GlobalError } = await import('../../app/global-error');
    // <html> から描く部品なので、HTML の文字列にして確かめる
    const { renderToStaticMarkup } = await import('react-dom/server');
    const html = renderToStaticMarkup(<GlobalError error={new Error('layout broke')} retry={() => {}} reset={() => {}} />);
    expect(html).toContain('<html lang="ja">');
    expect(html).toContain('サーバでエラーが起きました。時間をおいてもう一度お試しください。');
    expect(html).toContain('<p lang="en">Something went wrong on the server. Please try again later.</p>');
    expect(html).toContain('<a href="/">');
    expect(html).not.toContain('layout broke');
  });
});

describe('テスト用に例外を投げるページ', () => {
  it('開発のサーバでは例外を投げる（エラーのページの E2E のため）', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const { default: Throw } = await import('../../app/test-only/throw/page');
    expect(() => Throw()).toThrow('test-only');
  });

  it('本番では見つからないページにする', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const { default: Throw } = await import('../../app/test-only/throw/page');
    expect(() => Throw()).toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  });
});
