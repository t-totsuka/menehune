import { render, screen, within } from '@testing-library/react';
import { cloneElement, isValidElement, type ComponentType, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDate, loadMessages, type MessageKey } from '@menehune/i18n';
import type { AlmanacData, MonthEventsData } from '../../features/almanac-calendar/load';
import type { EventsData, LoadResult, RiseSetData } from '../../features/astronomy-events/load';
import type { Loaded, MyPostSummary, NoticesPage, Page as PostPage, PostDetail, PostSummary } from '../../features/posts-comments/load';
import type { Viewer } from '../../platform/viewer';
import type { SkyData } from '../../features/star-chart/load';
import type { StarChartInitial } from '../../features/star-chart/StarChart';

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => request.headers,
}));
// 投稿の詳細のコメントの節（CommentForm、CommentTreeView）は router を使う。notFound などはそのまま使う
const navigation = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: navigation.refresh }),
}));
// 天文現象のページと日の詳細の 030 の部品の読み込み（サーバの API の呼び出し）を差し替える
const astro = vi.hoisted(() => ({ events: null as LoadResult<EventsData> | null, riseSet: null as LoadResult<RiseSetData> | null }));
vi.mock('../../features/astronomy-events/load', () => ({
  loadEvents: vi.fn(async () => astro.events),
  loadRiseSet: vi.fn(async () => astro.riseSet),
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

// トップの新しい投稿と、日の詳細の投稿の 1 ページ目の読み込み（サーバの API の呼び出し）を差し替える
const recent = vi.hoisted(() => ({
  result: null as Loaded<readonly PostSummary[]> | null,
  day: null as Loaded<PostPage<PostSummary>> | null,
  // 投稿の詳細（null は存在しない投稿）
  detail: null as Loaded<PostDetail> | null,
  // 自分の投稿の 1 ページ目（null は 0 件）
  mine: null as Loaded<PostPage<MyPostSummary>> | null,
  // お知らせの 1 ページ目（null は 0 件）
  notices: null as Loaded<NoticesPage> | null,
}));
vi.mock('../../features/posts-comments/load', () => ({
  loadRecentPosts: vi.fn(async () => recent.result),
  loadDayPosts: vi.fn(async () => recent.day ?? { ok: true, data: { items: [], total: 0, page: 1, pageSize: 30 } }),
  loadPostDetail: vi.fn(async () => recent.detail),
  loadMyPosts: vi.fn(async () => recent.mine ?? { ok: true, data: { items: [], total: 0, page: 1, pageSize: 30 } }),
  loadNotices: vi.fn(
    async () => recent.notices ?? { ok: true, data: { items: [], total: 0, page: 1, pageSize: 30, unread: 0, receiving: true } },
  ),
}));
// ログイン状態（日の詳細の「投稿する」）。既定は未ログイン
const viewer = vi.hoisted(() => ({ value: { kind: 'guest' } as Viewer }));
vi.mock('../../platform/viewer', () => ({
  getViewer: vi.fn(async () => viewer.value),
}));

// 星図のページの読み込み（サーバの API の呼び出し）と、受け取った初期の値を出すだけの星図の部品
const starChart = vi.hoisted(() => ({ sky: null as LoadResult<SkyData> | null, initial: null as StarChartInitial | null }));
vi.mock('../../features/star-chart/load', () => ({
  loadSky: vi.fn(async () => starChart.sky),
}));
vi.mock('../../features/star-chart/StarChart', () => ({
  StarChart: ({ initial }: { initial: StarChartInitial }) => {
    starChart.initial = initial;
    return <div data-testid="star-chart" />;
  },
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

// 準備中の行き先と、見出しにするモック集の画面の題名のキー (7.11)。暦と星図は 040 と 050、/login と /settings は 060、
// トップと「自分の投稿」は 070 が本物の画面にした
const PENDING_ROUTES: [string, () => Promise<{ default: ComponentType }>, MessageKey][] = [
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
    const { default: Page } = await import('../../app/admin/page');
    renderWithI18n(<Page />, { locale: 'en' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Administration');
  });

  it('ページの題名は、要求の言語の画面の題名', async () => {
    expect(await pendingMetadata('screen.star-chart.title')).toEqual({ title: '星図' });
  });
});

describe('トップのページ（070 の 6.1, 6.8, 6.9, 6.10, 6.11, 6.12）', () => {
  const post: PostSummary = {
    id: '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f',
    authorName: '星見の会員',
    targetDate: '2026-11-16',
    excerpt: '今夜はしし座流星群を見に行きます',
    guestVisible: true,
    createdAt: '2026-11-10T03:00:00.000Z',
    place: null,
  };
  const SECTION_PENDING = 'この節の内容は準備中です。';

  beforeEach(() => {
    recent.result = { ok: true, data: [post] };
  });

  afterEach(async () => {
    const { loadRecentPosts } = await import('../../features/posts-comments/load');
    vi.mocked(loadRecentPosts).mockClear();
  });

  async function renderTop(locale: 'ja' | 'en' = 'ja') {
    if (locale === 'en') request.headers.set('accept-language', 'en');
    const { default: Page } = await import('../../app/page');
    // Server の部品なので、待ってから言語の Provider で包んで描く
    return renderWithI18n(<>{await Page()}</>, { locale });
  }

  it('準備中のページでなく、題名（h1）と 3 つの節を、暦、新しい投稿、天文現象の順に DOM に置く (6.10, 6.12)', async () => {
    await renderTop();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('トップ');
    expect(screen.queryByText('このページは準備中です。公開まで、しばらくお待ちください。')).toBeNull();
    const regions = screen.getAllByRole('region');
    expect(regions.map((region) => within(region).getByRole('heading', { level: 2 }).textContent)).toEqual([
      '今日の暦',
      '新しい投稿',
      '今日と直近の天文現象',
    ]);
    // 節の名前は見出し
    expect(screen.getByRole('region', { name: '今日の暦' })).toBe(regions[0]);
    expect(screen.getByRole('region', { name: '今日と直近の天文現象' })).toBe(regions[2]);
  });

  it('暦と天文現象の節は、見出しと準備中の文だけを出す (6.11)', async () => {
    await renderTop();
    for (const name of ['今日の暦', '今日と直近の天文現象']) {
      const region = screen.getByRole('region', { name });
      expect(region.textContent).toBe(`${name}${SECTION_PENDING}`);
    }
  });

  it('新しい投稿の節に、読み込んだ投稿を一覧で出す。読み込みは 1 回 (6.1)', async () => {
    const { loadRecentPosts } = await import('../../features/posts-comments/load');
    await renderTop();
    expect(vi.mocked(loadRecentPosts)).toHaveBeenCalledTimes(1);
    const region = screen.getByRole('region', { name: '新しい投稿' });
    expect(within(region).getAllByRole('article')).toHaveLength(1);
    expect(within(region).getByText('今夜はしし座流星群を見に行きます')).toBeTruthy();
    expect(within(region).queryByText(SECTION_PENDING)).toBeNull();
  });

  it('投稿が 0 件なら、新しい投稿の節の中に投稿がないことを出す (6.8)', async () => {
    recent.result = { ok: true, data: [] };
    await renderTop();
    const region = screen.getByRole('region', { name: '新しい投稿' });
    expect(within(region).getByText('まだ投稿はありません。')).toBeTruthy();
    expect(screen.getAllByText('まだ投稿はありません。')).toHaveLength(1);
  });

  it('取得に失敗したら、新しい投稿の節の中だけに失敗を出し、ほかの節は出し続ける (6.9)', async () => {
    recent.result = { ok: false, messageKey: 'post.error.list-fetch' };
    await renderTop();
    const region = screen.getByRole('region', { name: '新しい投稿' });
    const alert = screen.getByRole('alert');
    expect(region.contains(alert)).toBe(true);
    expect(alert.textContent).toBe('投稿の一覧を取得できませんでした。時間をおいてもう一度お試しください。');
    expect(screen.getByRole('region', { name: '今日の暦' }).textContent).toContain(SECTION_PENDING);
    expect(screen.getByRole('region', { name: '今日と直近の天文現象' }).textContent).toContain(SECTION_PENDING);
  });

  it('英語なら英語の辞書で出す', async () => {
    await renderTop('en');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Home');
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      "Today's Almanac",
      'New Posts',
      'Today and Upcoming Astronomical Events',
    ]);
    expect(screen.getAllByText('This section is not ready yet.')).toHaveLength(2);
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

/**
 * Server の部品の木の中の async の部品（030 の DayEventsSection、RiseSetSection）を待って、その結果に置き換える。
 * jsdom の React は async の部品を描けないので、Next.js がサーバで行うのと同じく先に解決してから描く
 */
async function resolveServerTree(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolveServerTree));
  if (!isValidElement(node)) return node;
  const { type } = node;
  if (typeof type === 'function' && type.constructor.name === 'AsyncFunction') {
    return resolveServerTree(await (type as (props: unknown) => Promise<ReactNode>)(node.props));
  }
  const { children } = node.props as { children?: ReactNode };
  if (children === undefined) return node;
  // 並んだ子は引数で渡す（JSX の子と同じに扱われ、key の警告が出ない）
  const resolved = await resolveServerTree(children);
  return Array.isArray(children) ? cloneElement(node, undefined, ...(resolved as ReactNode[])) : cloneElement(node, undefined, resolved);
}

describe('日の詳細のページ (8.1–8.7, 10.4, 12.2)', () => {
  /** 1 日の暦の応答。既定は 2027-03-20（春分の日、春分、望でない日） */
  function almanacOf(date: string, overrides: Partial<AlmanacData['days'][number]> = {}, verified = true): AlmanacData {
    return {
      days: [
        {
          date,
          weekday: new Date(`${date}T00:00:00Z`).getUTCDay(),
          rokuyo: 'taian',
          lunar: { month: 2, day: 13, leap: false, ambiguous: false },
          moonAge: 12.4,
          moonPhase: null,
          sekki: null,
          kou: { id: 'k10', day: 2, start: false },
          zassetsu: [],
          holiday: null,
          ...overrides,
        },
      ],
      accuracy: { verified },
    } as AlmanacData;
  }

  const fullMoon = { id: 'full-moon:moon:2027-03-22T07:44:00Z', kind: 'moon-phase', type: 'full-moon', at: '2027-03-22T07:44:00Z', date: '2027-03-22', bodies: ['moon'] } as const;

  function eventsOf(date: string, events: EventsData['events'] = []): LoadResult<EventsData> {
    return { ok: true, data: { from: date, to: date, events, accuracy: { verified: true } } };
  }

  function riseSetOf(date: string): LoadResult<RiseSetData> {
    return {
      ok: true,
      data: {
        date,
        timeZone: 'Asia/Tokyo',
        sun: { rise: `${date}T20:45:00Z`, set: `${date}T09:00:00Z`, aboveHorizonAtStart: false },
        moon: { rise: `${date}T06:10:00Z`, set: null, aboveHorizonAtStart: true },
        accuracy: { verified: true },
      },
    };
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 日本時間 2027-03-01 00:30（今日は表示に使わない）
    vi.setSystemTime(new Date('2027-02-28T15:30:00Z'));
    const { loadAlmanac } = await import('../../features/almanac-calendar/load');
    vi.mocked(loadAlmanac).mockImplementation(async (_client, from) => almanac.days ?? { ok: true, data: almanacOf(from) });
  });

  afterEach(async () => {
    vi.useRealTimers();
    almanac.days = null;
    astro.events = null;
    astro.riseSet = null;
    recent.day = null;
    viewer.value = { kind: 'guest' };
    const { loadDayPosts } = await import('../../features/posts-comments/load');
    vi.mocked(loadDayPosts).mockClear();
    const { loadAlmanac } = await import('../../features/almanac-calendar/load');
    vi.mocked(loadAlmanac).mockReset();
    const { loadEvents, loadRiseSet } = await import('../../features/astronomy-events/load');
    vi.mocked(loadEvents).mockClear();
    vi.mocked(loadRiseSet).mockClear();
  });

  async function renderDay(date: string, locale: 'ja' | 'en' = 'ja') {
    // getT（サーバ）は要求の言語を、useT（Client）は Provider の言語を読むので、両方をそろえる
    if (locale === 'en') request.headers.set('accept-language', 'en');
    astro.events ??= eventsOf(date);
    astro.riseSet ??= riseSetOf(date);
    const { default: Page } = await import('../../app/calendar/[date]/page');
    const tree = await resolveServerTree(await Page({ params: Promise.resolve({ date }) }));
    return renderWithI18n(<>{tree}</>, { locale });
  }

  const almanacRegion = (name = '暦') => screen.getByRole('region', { name });
  const riseSetRegion = (name = '日の出・日の入り、月の出・月の入り') => screen.getByRole('region', { name });

  it('日付の 1 日の暦、天文現象、日月の出没を、サーバのクライアントで読み込む。認証は見ない (8.1, 8.7)', async () => {
    await renderDay('2027-03-20');
    // Cookie もヘッダーもない未ログインの要求でも読み込む
    const { loadAlmanac } = await import('../../features/almanac-calendar/load');
    const { loadEvents, loadRiseSet } = await import('../../features/astronomy-events/load');
    expect(vi.mocked(loadAlmanac).mock.calls).toEqual([[almanac.client, '2027-03-20', '2027-03-20']]);
    expect(vi.mocked(loadEvents).mock.calls).toEqual([[{ from: '2027-03-20', to: '2027-03-20' }]]);
    expect(vi.mocked(loadRiseSet).mock.calls.map(([query]) => query.date)).toEqual(['2027-03-20']);
  });

  it('見出しは日付（h1 は 1 つ）。「暦」と日月の出没の見出しと、読み上げ用の「投稿」の見出しを出し、準備中の文は出さない (8.1, 070 の 6.2)', async () => {
    await renderDay('2027-03-20');
    const h1 = screen.getAllByRole('heading', { level: 1 });
    expect(h1.map((heading) => heading.textContent)).toEqual(['2027年3月20日(土)']);
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['暦', '日の出・日の入り、月の出・月の入り', '投稿']);
    expect(screen.queryByText('このページは準備中です。公開まで、しばらくお待ちください。')).toBeNull();
  });

  it('「暦」に、六曜、旧暦、月齢、七十二候（n日目）を毎日出し、値のない節気・雑節・祝日は出さない (8.2, 8.3)', async () => {
    await renderDay('2027-03-20');
    const region = almanacRegion();
    const items = [...region.querySelectorAll('dl > [data-item]')].map((item) => item.getAttribute('data-item'));
    expect(items).toEqual(['rokuyo', 'lunar', 'moon', 'kou']);
    expect(region.querySelector('[data-item="rokuyo"] dd')?.textContent).toBe('大安');
    expect(region.querySelector('[data-item="kou"] dd')?.textContent).toMatch(/（2日目）$/u);
    expect(region.querySelector('[data-item="moon"] dd')?.textContent).toContain('12.4');
  });

  it('値のある日は、節気・雑節・祝日を出す (8.3)', async () => {
    almanac.days = {
      ok: true,
      data: almanacOf('2027-03-21', { sekki: 'shunbun', zassetsu: ['higan-spring'], holiday: { id: 'shunbun-no-hi', provisional: false } }),
    };
    await renderDay('2027-03-21');
    const items = [...almanacRegion().querySelectorAll('dl > [data-item]')].map((item) => item.getAttribute('data-item'));
    expect(items).toEqual(['rokuyo', 'lunar', 'moon', 'sekki', 'kou', 'zassetsu', 'holiday']);
  });

  it('天文現象のない日は、天文現象の見出しごと出さない (8.3)', async () => {
    await renderDay('2027-03-20');
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
    expect(within(almanacRegion()).queryByRole('list')).toBeNull();
  });

  it('天文現象のある日は、「暦」の要約の後に「天文現象」の見出し（h3）と現象を出す (8.3)', async () => {
    astro.events = eventsOf('2027-03-22', [fullMoon]);
    await renderDay('2027-03-22');
    const region = almanacRegion();
    const heading = within(region).getByRole('heading', { level: 3 });
    expect(heading.textContent).toBe('天文現象');
    const summary = region.querySelector('dl');
    expect(summary).not.toBeNull();
    expect((summary as Node).compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(region).getAllByRole('listitem')).toHaveLength(1);
    expect(within(region).getByRole('listitem').textContent).toContain('満月');
  });

  it('日月の出没の見出しの下に、030 の部品で 4 行（起こらない行を含む）を出す (8.4)', async () => {
    await renderDay('2027-03-20');
    const region = riseSetRegion();
    const rows = region.querySelectorAll('dl > div');
    expect([...rows].map((row) => row.getAttribute('data-item'))).toEqual(['sunrise', 'sunset', 'moonrise', 'moonset']);
    expect(region.querySelector('[data-item="moonset"]')?.textContent).toContain('なし（この日は起こりません）');
    expect(within(region).getByText('東京を基準にした時刻です。')).toBeTruthy();
  });

  it('その日を含む月の月のカレンダーへ戻るリンクを出す (8.5)', async () => {
    await renderDay('2027-03-20');
    expect(screen.getByRole('link', { name: '月のカレンダーに戻る' }).getAttribute('href')).toBe('/calendar?month=2027-03');
  });

  it('暦と日月の出没を 1 つの区画にまとめる（後で投稿の列を足すため）', async () => {
    await renderDay('2027-03-20');
    expect(almanacRegion().parentElement).toBe(riseSetRegion().parentElement);
    expect(almanacRegion().parentElement?.tagName).toBe('SECTION');
  });

  const postsRegion = () => screen.getByRole('region', { name: '投稿' });

  it('暦と出没の区画の後に、投稿の列を置き、その日付の 1 ページ目をサーバで読む (070 の 6.2)', async () => {
    recent.day = {
      ok: true,
      data: {
        items: [
          {
            id: '0b7e6d3c-1f2a-4b5c-8d9e-000000000001',
            authorName: '会員1',
            targetDate: '2027-03-20',
            excerpt: '本文の冒頭 1',
            guestVisible: true,
            createdAt: '2027-02-20T03:00:00.000Z',
            place: null,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 30,
      },
    };
    await renderDay('2027-03-20');
    const { loadDayPosts } = await import('../../features/posts-comments/load');
    expect(vi.mocked(loadDayPosts).mock.calls).toEqual([['2027-03-20']]);
    const side = almanacRegion().parentElement as HTMLElement;
    expect(side.parentElement).toBe(postsRegion().parentElement);
    expect(side.compareDocumentPosition(postsRegion()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(postsRegion()).getByText('本文の冒頭 1')).toBeTruthy();
  });

  it('会員で、日付が日本時間の今日からなら「投稿する」を出す (070 の 6.5)', async () => {
    viewer.value = { kind: 'member', displayName: '会員', isAdmin: false };
    // 日本時間の今日は 2027-03-01
    await renderDay('2027-03-01');
    expect(within(postsRegion()).getByRole('link', { name: '投稿する' }).getAttribute('href')).toBe('/posts/new?date=2027-03-01');
  });

  it('会員でも、日本時間の今日より前（UTC ではまだ今日の日付）なら「投稿する」を出さない (070 の 6.6)', async () => {
    viewer.value = { kind: 'member', displayName: '会員', isAdmin: false };
    await renderDay('2027-02-28');
    expect(within(postsRegion()).queryByRole('link', { name: '投稿する' })).toBeNull();
  });

  it('未ログインなら「投稿する」を出さない (070 の 6.6)', async () => {
    await renderDay('2027-03-20');
    expect(within(postsRegion()).queryByRole('link', { name: '投稿する' })).toBeNull();
  });

  it('投稿の取得に失敗しても、列の中だけに出し、暦と日月の出没は出す (070 の 6.9)', async () => {
    recent.day = { ok: false, messageKey: 'post.error.list-fetch' };
    await renderDay('2027-03-20');
    expect(within(postsRegion()).getByRole('alert').textContent).toBe(loadMessagesJa()['post.error.list-fetch']);
    expect(within(almanacRegion()).queryByRole('alert')).toBeNull();
    expect(almanacRegion().querySelector('dl')).not.toBeNull();
    expect(riseSetRegion().querySelectorAll('dl > div')).toHaveLength(4);
  });

  it.each([
    ['存在しない日付', '2027-02-30'],
    ['平年の 2 月 29 日', '2027-02-29'],
    ['対象期間の後', '2101-01-01'],
    ['対象期間の前', '1899-12-31'],
    ['形の誤り', '2027-3-20'],
    ['日付でない', 'today'],
  ])('%s（%s）は見つからないページにし、読み込まない (8.6)', async (_name, date) => {
    const { default: Page } = await import('../../app/calendar/[date]/page');
    await expect(Page({ params: Promise.resolve({ date }) })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    const { loadAlmanac } = await import('../../features/almanac-calendar/load');
    expect(vi.mocked(loadAlmanac)).not.toHaveBeenCalled();
  });

  it('対象期間の両端の日は表示する (8.6)', async () => {
    await renderDay('1900-01-01');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('1900年1月1日(月)');
    expect(screen.getByRole('link', { name: '月のカレンダーに戻る' }).getAttribute('href')).toBe('/calendar?month=1900-01');
  });

  it('照合した範囲の外なら、「暦」に注記を出す (10.1)', async () => {
    almanac.days = { ok: true, data: almanacOf('2100-12-31', {}, false) };
    await renderDay('2100-12-31');
    expect(within(almanacRegion()).getByText(loadMessagesJa()['almanac.note.unverified'])).toBeTruthy();
  });

  it('暦の取得が利用回数の制限で失敗したら、「暦」の場所に時間をおいて試す警告を出し、日月の出没は出す (12.2)', async () => {
    almanac.days = { ok: false, messageKey: 'error.rate-limited' };
    await renderDay('2027-03-20');
    const region = almanacRegion();
    expect(within(region).getByRole('alert').textContent).toBe(loadMessagesJa()['error.rate-limited']);
    expect(region.querySelector('dl')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('2027年3月20日(土)');
    expect(riseSetRegion().querySelectorAll('dl > div')).toHaveLength(4);
  });

  it('英語なら英語の辞書と書式で出す (10.4)', async () => {
    astro.events = eventsOf('2027-03-22', [fullMoon]);
    await renderDay('2027-03-22', 'en');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Mon, Mar 22, 2027');
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'Almanac',
      'Sunrise, Sunset, Moonrise and Moonset',
      'Posts',
    ]);
    expect(within(almanacRegion('Almanac')).getByRole('heading', { level: 3 }).textContent).toBe('Astronomical events');
    expect(screen.getByRole('link', { name: 'Back to the monthly calendar' }).getAttribute('href')).toBe('/calendar?month=2027-03');
    expect(within(riseSetRegion('Sunrise, Sunset, Moonrise and Moonset')).getByText('Times are for Tokyo.')).toBeTruthy();
  });

  it('ページの題名は、要求の言語の画面の題名', async () => {
    const { generateMetadata } = await import('../../app/calendar/[date]/page');
    expect(await generateMetadata()).toEqual({ title: '日の詳細' });
  });
});

describe('投稿の詳細のページ（070 の 4.3, 4.5, 4.8, 5.1, 5.7）', () => {
  const ID = '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f';
  const visible: PostDetail = {
    status: 'visible',
    post: {
      id: ID,
      authorName: '星見の会員',
      targetDate: '2026-11-16',
      body: '今夜はしし座流星群を見に行きます',
      guestVisible: false,
      createdAt: '2026-11-10T03:00:00.000Z',
      editedAt: null,
    },
    isAuthor: false,
    hiddenForOthers: false,
    comments: [],
    canComment: true,
    commentLimitReached: false,
    location: null,
  };
  const params = { params: Promise.resolve({ id: ID }) };

  afterEach(() => {
    recent.detail = null;
    viewer.value = { kind: 'guest' };
  });

  async function renderDetail(locale: 'ja' | 'en' = 'ja') {
    if (locale === 'en') request.headers.set('accept-language', 'en');
    const { default: Page } = await import('../../app/posts/[id]/page');
    return renderWithI18n(<>{await Page({ params: Promise.resolve({ id: ID }) })}</>, { locale });
  }

  it('見られる投稿は、投稿者と本文を出し、題名に表示名と対象日を入れる (5.1, 5.7)', async () => {
    recent.detail = { ok: true, data: visible };
    await renderDetail();
    expect(screen.getByRole('article').textContent).toContain('今夜はしし座流星群を見に行きます');
    const { generateMetadata } = await import('../../app/posts/[id]/page');
    expect(await generateMetadata(params)).toEqual({ title: '星見の会員 さんの投稿（2026年11月16日(月)）' });
  });

  it('見られる投稿は、コメントの節にコメントの木を出し、会員には入力欄を出す (7.1, 7.10)', async () => {
    viewer.value = { kind: 'member', displayName: '会員', isAdmin: false };
    recent.detail = {
      ok: true,
      data: {
        ...visible,
        comments: [
          {
            state: 'shown',
            id: 'c1',
            depth: 1,
            authorName: 'コメントした会員',
            isOwn: false,
            body: '晴れるといいですね',
            createdAt: '2026-11-10T04:00:00.000Z',
            replyTo: null,
            children: [],
          },
        ],
      },
    };
    await renderDetail();
    const section = screen.getByRole('region', { name: 'コメント' });
    expect(within(section).getByRole('list', { name: 'コメント' }).textContent).toContain('晴れるといいですね');
    expect(within(section).getByRole('textbox', { name: 'コメントを書く' })).toBeTruthy();
  });

  it('未ログインには、コメントの木だけを出し、入力欄を出さない (7.12)', async () => {
    recent.detail = { ok: true, data: { ...visible, canComment: false } };
    await renderDetail();
    const section = screen.getByRole('region', { name: 'コメント' });
    expect(within(section).getByText('まだコメントはありません。')).toBeTruthy();
    expect(within(section).queryByRole('textbox')).toBeNull();
  });

  it('英語なら、題名も英語の辞書と書式にする (5.7)', async () => {
    recent.detail = { ok: true, data: visible };
    request.headers.set('accept-language', 'en');
    const { generateMetadata } = await import('../../app/posts/[id]/page');
    expect(await generateMetadata(params)).toEqual({ title: "星見の会員's post (Mon, Nov 16, 2026)" });
  });

  it.each(['members-only', 'hidden', 'deleted'] as const)(
    '%s の投稿は、一般の題名にし、表示名と対象日を含めない (4.5, 5.7)',
    async (status) => {
      recent.detail = { ok: true, data: { status } };
      const { generateMetadata } = await import('../../app/posts/[id]/page');
      const metadata = await generateMetadata(params);
      expect(metadata).toEqual({ title: '投稿の詳細' });
      await renderDetail();
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('投稿の詳細');
      expect(document.body.textContent).not.toContain('星見の会員');
    },
  );

  it('会員だけに公開の投稿を未ログインで開くと、この詳細に戻るログインの導線を出す (4.3, 4.4)', async () => {
    recent.detail = { ok: true, data: { status: 'members-only' } };
    await renderDetail();
    expect(screen.getByRole('link', { name: 'ログインする' }).getAttribute('href')).toBe(`/login?next=%2Fposts%2F${ID}`);
  });

  it('読み取りに失敗したら、一般の題名にし、失敗の文言を出す', async () => {
    recent.detail = { ok: false, messageKey: 'error.server' };
    const { generateMetadata } = await import('../../app/posts/[id]/page');
    expect(await generateMetadata(params)).toEqual({ title: '投稿の詳細' });
    await renderDetail();
    expect(screen.getByRole('alert').textContent).toBe(loadMessagesJa()['error.server']);
  });

  it('存在しない投稿は、共通の見つからないページにする (4.8)', async () => {
    recent.detail = null;
    const { default: Page, generateMetadata } = await import('../../app/posts/[id]/page');
    await expect(Page(params)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    expect(await generateMetadata({ params: Promise.resolve({ id: ID }) })).toEqual({ title: '投稿の詳細' });
  });
});

describe('自分の投稿のページ（070 の 9.1, 9.11, 9.12, 9.13）', () => {
  const MEMBER: Viewer = { kind: 'member', displayName: '会員', isAdmin: false };
  const mine: MyPostSummary = {
    id: '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f',
    targetDate: '2026-11-16',
    excerpt: '今夜はしし座流星群を見に行きます',
    guestVisible: true,
    status: 'public',
    commentCount: 0,
    createdAt: '2026-11-10T03:00:00.000Z',
    place: null,
  };

  afterEach(async () => {
    recent.mine = null;
    recent.notices = null;
    viewer.value = { kind: 'guest' };
    const { loadMyPosts, loadNotices } = await import('../../features/posts-comments/load');
    vi.mocked(loadMyPosts).mockClear();
    vi.mocked(loadNotices).mockClear();
  });

  async function renderMyPosts(locale: 'ja' | 'en' = 'ja') {
    if (locale === 'en') request.headers.set('accept-language', 'en');
    const { default: Page } = await import('../../app/my-posts/page');
    // Server の部品なので、待ってから言語の Provider で包んで描く
    return renderWithI18n(<>{await Page()}</>, { locale });
  }

  it('未ログインには、一覧を出さず、案内の 1 行と、この画面に戻るログインの導線を出す (9.12)', async () => {
    await renderMyPosts();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('自分の投稿');
    expect(screen.getByText('自分の投稿の一覧を見るには、ログインしてください。')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ログインする' }).getAttribute('href')).toBe('/login?next=%2Fmy-posts');
    expect(screen.queryByRole('region')).toBeNull();
    expect(document.getElementById('notices')).toBeNull();
    const { loadMyPosts } = await import('../../features/posts-comments/load');
    expect(vi.mocked(loadMyPosts)).not.toHaveBeenCalled();
    const { loadNotices } = await import('../../features/posts-comments/load');
    expect(vi.mocked(loadNotices)).not.toHaveBeenCalled();
  });

  it('会員には、題名（h1）、投稿の一覧の節（先）、お知らせの節（id="notices"）を、この順に出す (9.1)', async () => {
    viewer.value = MEMBER;
    recent.mine = { ok: true, data: { items: [mine], total: 1, page: 1, pageSize: 30 } };
    await renderMyPosts();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('自分の投稿');
    const posts = screen.getByRole('region', { name: '投稿の一覧' });
    const notices = screen.getByRole('region', { name: 'お知らせ' });
    expect(notices.id).toBe('notices');
    expect(posts.compareDocumentPosition(notices) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(posts).getByText('今夜はしし座流星群を見に行きます')).toBeTruthy();
    expect(within(posts).getByText('コメント 0 件')).toBeTruthy();
    const heading = within(notices).getByRole('heading', { level: 2, name: 'お知らせ' });
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(screen.queryByText('このページは準備中です。公開まで、しばらくお待ちください。')).toBeNull();
  });

  it('投稿の一覧を取得できなければ、一覧の位置にだけ失敗を出し、お知らせの節は出し続ける (9.11)', async () => {
    viewer.value = MEMBER;
    recent.mine = { ok: false, messageKey: 'post.error.list-fetch' };
    await renderMyPosts();
    const posts = screen.getByRole('region', { name: '投稿の一覧' });
    expect(within(posts).getByRole('alert').textContent).toBe(loadMessagesJa()['post.error.list-fetch']);
    const notices = screen.getByRole('region', { name: 'お知らせ' });
    expect(within(notices).queryByRole('alert')).toBeNull();
  });

  it('お知らせの節に、お知らせの 1 ページ目と「すべて既読にする」を出す (10.8, 10.11)', async () => {
    viewer.value = MEMBER;
    recent.notices = {
      ok: true,
      data: {
        items: [
          {
            id: '2d9a8b5e-3b4c-4d5e-8f0a-2b3c4d5e6f70',
            kind: 'reply',
            read: false,
            createdAt: '2026-11-16T09:42:00.000Z',
            actorName: '星野',
            myCommentExcerpt: '流星がたくさん見えました',
            commentExcerpt: 'こちらでも見えました',
            postId: '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f',
            commentId: '1c8f7e4d-2a3b-4c5d-9e0f-1a2b3c4d5e6f',
            postAuthorName: '月見',
            postTargetDate: '2026-11-17',
          },
        ],
        total: 1,
        page: 1,
        pageSize: 30,
        unread: 1,
        receiving: true,
      },
    };
    await renderMyPosts();
    const notices = screen.getByRole('region', { name: 'お知らせ' });
    const list = within(notices).getByRole('list', { name: 'お知らせの一覧' });
    expect(within(list).getByText('こちらでも見えました')).toBeTruthy();
    expect(within(list).getByRole('link', { name: /^返信を見る/ }).getAttribute('href')).toBe(
      '/posts/0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f#comment-1c8f7e4d-2a3b-4c5d-9e0f-1a2b3c4d5e6f',
    );
    expect(within(notices).getByRole('button', { name: 'すべて既読にする' })).toBeTruthy();
  });

  it('お知らせを取得できなければ、お知らせの節にだけ失敗を出し、投稿の一覧は出し続ける (10.18)', async () => {
    viewer.value = MEMBER;
    recent.mine = { ok: true, data: { items: [mine], total: 1, page: 1, pageSize: 30 } };
    recent.notices = { ok: false, messageKey: 'error.notices' };
    await renderMyPosts();
    const notices = screen.getByRole('region', { name: 'お知らせ' });
    expect(within(notices).getByRole('alert').textContent).toBe(loadMessagesJa()['error.notices']);
    const posts = screen.getByRole('region', { name: '投稿の一覧' });
    expect(within(posts).queryByRole('alert')).toBeNull();
    expect(within(posts).getByText('今夜はしし座流星群を見に行きます')).toBeTruthy();
  });

  it('モック集の「固定のサンプルです」の注記を出さない (9.13)', async () => {
    viewer.value = MEMBER;
    await renderMyPosts();
    expect(document.body.textContent).not.toContain('固定のサンプル');
  });

  it('英語なら英語の辞書で出す', async () => {
    viewer.value = MEMBER;
    await renderMyPosts('en');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('My Posts');
    expect(screen.getByRole('region', { name: 'Your posts' })).toBeTruthy();
  });

  it('ページの題名は、画面の題名', async () => {
    const { generateMetadata } = await import('../../app/my-posts/page');
    expect(await generateMetadata()).toEqual({ title: '自分の投稿' });
  });
});

describe('星図のページ（050 の 1.1, 1.3, 1.4, 4.1, 4.2）', () => {
  const sky = {
    at: '2027-02-21T00:00:00Z',
    bodies: [],
    eqjToHor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    daytime: true,
    observer: { latitude: 35.6895, longitude: 139.6917 },
    accuracy: { verified: true },
  } as unknown as SkyData;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 日本時間 2027-02-21 09:05:42
    vi.setSystemTime(new Date('2027-02-21T00:05:42Z'));
    starChart.sky = { ok: true, data: sky };
    starChart.initial = null;
  });

  afterEach(async () => {
    vi.useRealTimers();
    const { loadSky } = await import('../../features/star-chart/load');
    vi.mocked(loadSky).mockClear();
  });

  async function renderStarChart(params: Record<string, string | string[]> = {}, locale: 'ja' | 'en' = 'ja') {
    if (locale === 'en') request.headers.set('accept-language', 'en');
    const { default: Page } = await import('../../app/star-chart/page');
    return renderWithI18n(<>{await Page({ searchParams: Promise.resolve(params) })}</>, { locale });
  }

  it('URL がなければ、東京（都庁）と日本時間の今の分の条件で空を読み込み、部品に渡す。認証は見ない (1.1, 1.3)', async () => {
    const { loadSky } = await import('../../features/star-chart/load');
    await renderStarChart();
    expect(vi.mocked(loadSky).mock.calls).toEqual([[{ at: '2027-02-21T09:05', latitude: 35.6895, longitude: 139.6917 }]]);
    expect(starChart.initial).toEqual({
      conditions: { at: '2027-02-21T09:05', latitude: 35.6895, longitude: 139.6917, place: { kind: 'preset', code: '13' }, limit: 5 },
      sky: { ok: true, data: sky },
      invalid: [],
    });
  });

  it('URL の値で開いた条件を部品に渡す (4.1)', async () => {
    const { loadSky } = await import('../../features/star-chart/load');
    await renderStarChart({ at: '2026-11-16T20:00', lat: '43.0642', lon: '141.3469', mag: '6.5', name: '札幌の家' });
    expect(vi.mocked(loadSky).mock.calls).toEqual([[{ at: '2026-11-16T20:00', latitude: 43.0642, longitude: 141.3469 }]]);
    expect(starChart.initial?.conditions).toEqual({ at: '2026-11-16T20:00', latitude: 43.0642, longitude: 141.3469, place: { kind: 'named', name: '札幌の家' }, limit: 6.5 });
  });

  it('同じ名前のパラメータが 2 つ以上あれば、はじめの値を読む', async () => {
    await renderStarChart({ at: ['2026-11-16T20:00', '2026-11-17T21:00'] });
    expect(starChart.initial?.conditions.at).toBe('2026-11-16T20:00');
  });

  it('正しくない値は既定値に置き換え、その一覧を部品に渡す (4.2)', async () => {
    await renderStarChart({ at: '2026-02-30T00:00', lat: '100', lon: '139', mag: '3' });
    expect(starChart.initial?.invalid).toEqual(['at', 'lat', 'mag']);
    expect(starChart.initial?.conditions).toMatchObject({ at: '2027-02-21T09:05', latitude: 35.6895, longitude: 139.6917, limit: 5 });
  });

  it('読み込みの失敗も、そのまま部品に渡す', async () => {
    starChart.sky = { ok: false, messageKey: 'error.rate-limited' };
    await renderStarChart();
    expect(starChart.initial?.sky).toEqual({ ok: false, messageKey: 'error.rate-limited' });
  });

  it('見出しは画面の名前（h1）で、星図の部品を出し、準備中の文とモック集のサンプルの注記は出さない (1.1)', async () => {
    await renderStarChart();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('星図');
    expect(screen.getByTestId('star-chart')).toBeTruthy();
    expect(screen.queryByText('このページは準備中です。公開まで、しばらくお待ちください。')).toBeNull();
    expect(document.body.textContent).not.toContain('固定のサンプル');
  });

  it('英語なら英語の辞書で出す', async () => {
    await renderStarChart({}, 'en');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Star Chart');
  });

  it('ページの題名は、要求の言語の画面の題名', async () => {
    const { generateMetadata } = await import('../../app/star-chart/page');
    expect(await generateMetadata()).toEqual({ title: '星図' });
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
