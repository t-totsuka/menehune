import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { getBrowserApiClient, type ApiClient } from '../../platform/api-client';
import type { AlmanacData, MonthEventsData } from './load';

// 読み込みは Client の部品からも使うので、サーバでしか使えないもの（next/headers と環境変数の検査）を
// 読み込まないことを確かめるため、読み込まれたら印を付ける
const loaded = vi.hoisted(() => ({ headers: false }));
vi.mock('next/headers', () => {
  loaded.headers = true;
  return { headers: async () => new Headers() };
});

const { loadAlmanac, loadMonthEvents } = await import('./load');

// 止める信号を守る fetch の代わり：止めた要求は、本物の fetch と同じく AbortError で失敗する
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('location', new URL('http://localhost:3000/calendar'));
  vi.stubEnv('API_INTERNAL_URL', 'http://api:8787');
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function lastRequest(): Request {
  const [input, init] = fetchMock.mock.lastCall as unknown as [RequestInfo | URL, RequestInit | undefined];
  return new Request(input, init);
}

/** 信号が止められるまで応答しない fetch。止めると AbortError で失敗する */
function respondUntilAborted(): void {
  fetchMock.mockImplementation(
    (input, init) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        const abort = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
        if (signal?.aborted) abort();
        signal?.addEventListener('abort', abort);
      }),
  );
}

const errorBody = (code: string, messageKey: string, extra: Record<string, unknown> = {}) => ({ error: { code, messageKey, ...extra } });

const almanacBody = {
  days: [
    {
      date: '2027-01-01',
      weekday: 5,
      rokuyo: 'senbu',
      lunar: { month: 11, leap: false, day: 24, ambiguous: false },
      moonAge: 22.8,
      moonPhase: null,
      sekki: null,
      kou: { id: 'yukiwatarite-mugi-nobiru', day: 4, start: false },
      zassetsu: [],
      holiday: { id: 'ganjitsu', provisional: false },
    },
  ],
  accuracy: { verified: true },
};

const eventsBody = {
  from: '2027-01-01',
  to: '2027-01-31',
  events: [{ id: 'new-moon:moon:2027-01-07T20:24:00Z', kind: 'moon-phase', type: 'new-moon', at: '2027-01-07T20:24:00Z', date: '2027-01-08', bodies: ['moon'] }],
  accuracy: { verified: true },
};

// 失敗の応答と、期待する文言のキー (12.1, 12.2)
const failures = [
  ['429（利用回数の制限）', () => Response.json(errorBody('rate_limited', 'error.rate-limited', { retryAfterSeconds: 30 }), { status: 429 }), 'error.rate-limited'],
  ['400（入力の誤り）', () => Response.json(errorBody('bad_request', 'error.validation', { fields: { to: 'error.validation' } }), { status: 400 }), 'error.validation'],
  ['400（計算できない期間）', () => Response.json(errorBody('bad_request', 'error.almanac-not-computable'), { status: 400 }), 'error.almanac-not-computable'],
  ['500（サーバのエラー）', () => Response.json(errorBody('internal', 'error.server'), { status: 500 }), 'error.server'],
  ['502（共通の形でない本文）', () => new Response('<html>Bad Gateway</html>', { status: 502 }), 'error.fetch'],
] as const;

// 2 つの読み込みと、それぞれの窓口の道と成功の本文
const loaders = [
  ['loadAlmanac', loadAlmanac, '/api/almanac/days', almanacBody],
  ['loadMonthEvents', loadMonthEvents, '/api/astronomy/events', eventsBody],
] as const;

describe('データの型', () => {
  it('2 つの窓口の 200 の応答の型を、API のクライアントから推論する', () => {
    expectTypeOf<AlmanacData['days'][number]['date']>().toEqualTypeOf<string>();
    expectTypeOf<AlmanacData['days'][number]['moonAge']>().toEqualTypeOf<number>();
    expectTypeOf<AlmanacData['accuracy']['verified']>().toEqualTypeOf<boolean>();
    expectTypeOf<MonthEventsData['events'][number]['date']>().toEqualTypeOf<string>();
  });

  it('クライアントを引数で受け取る（Server と Client のどちらのクライアントでも呼べる）', () => {
    expectTypeOf(loadAlmanac).parameter(0).toEqualTypeOf<ApiClient>();
    expectTypeOf(loadMonthEvents).parameter(0).toEqualTypeOf<ApiClient>();
  });
});

describe('読み込みの module', () => {
  it('Client の部品から読んでも、next/headers を読み込まない', () => {
    expect(loaded.headers).toBe(false);
  });
});

describe.each(loaders)('%s', (_name, loadFn, path, body) => {
  it('成功の応答はデータにする（ブラウザ用のクライアント：同じ origin の /api）', async () => {
    fetchMock.mockResolvedValue(Response.json(body));
    expect(await loadFn(getBrowserApiClient(), '2027-01-01', '2027-01-31')).toEqual({ ok: true, data: body });
    const url = new URL(lastRequest().url);
    expect(url.origin + url.pathname).toBe(`http://localhost:3000${path}`);
    expect(url.searchParams.get('from')).toBe('2027-01-01');
    expect(url.searchParams.get('to')).toBe('2027-01-31');
    // 月のカレンダーはすべての種類の現象を使う（kinds を送らない）
    expect(url.searchParams.has('kinds')).toBe(false);
  });

  it('サーバ用のクライアントでも同じように読み込む（API_INTERNAL_URL）', async () => {
    const { getServerApiClient } = await import('../../platform/api-client-server');
    fetchMock.mockResolvedValue(Response.json(body));
    expect(await loadFn(await getServerApiClient(), '2027-01-01', '2027-01-31')).toEqual({ ok: true, data: body });
    const url = new URL(lastRequest().url);
    expect(url.origin + url.pathname).toBe(`http://api:8787${path}`);
  });

  it.each(failures)('%s は文言のキーにする (12.1, 12.2)', async (_label, response, messageKey) => {
    fetchMock.mockResolvedValue(response());
    expect(await loadFn(getBrowserApiClient(), '2027-01-01', '2027-01-31')).toEqual({ ok: false, messageKey });
  });

  it('通信の失敗は例外にせず、取得の失敗のキーにする (12.1)', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect(await loadFn(getBrowserApiClient(), '2027-01-01', '2027-01-31')).toEqual({ ok: false, messageKey: 'error.fetch' });
  });

  it('止める信号を要求に渡し、止めた要求は例外にせず、取得の失敗のキーにする', async () => {
    respondUntilAborted();
    const controller = new AbortController();
    const pending = loadFn(getBrowserApiClient(), '2027-01-01', '2027-01-31', controller.signal);
    controller.abort();
    expect(await pending).toEqual({ ok: false, messageKey: 'error.fetch' });
    expect(lastRequest().signal.aborted).toBe(true);
  });

  it('止めてある信号では、要求は応答を待たずに取得の失敗のキーになる', async () => {
    respondUntilAborted();
    const controller = new AbortController();
    controller.abort();
    expect(await loadFn(getBrowserApiClient(), '2027-01-01', '2027-01-31', controller.signal)).toEqual({ ok: false, messageKey: 'error.fetch' });
  });
});
