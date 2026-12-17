// 空の様子の読み込み（design.md「StarChart」の State Management、「Error Handling」）の単体テスト (2.5, 14.1, 14.3)。
// Client の取り直し（fetchSky）と Server の初期の読み込み（loadSky）を確かめる
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { SkyData } from './fetch-sky';

// fetch-sky.ts は Client の部品から読むので、サーバでしか使えないもの（next/headers）を読み込まないことを確かめる
const loaded = vi.hoisted(() => ({ headers: false }));
vi.mock('next/headers', () => {
  loaded.headers = true;
  return { headers: async () => new Headers() };
});

const { fetchSky } = await import('./fetch-sky');
const headersLoadedByFetchSky = loaded.headers;
const { loadSky } = await import('./load');

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('location', new URL('http://localhost:3000/star-chart'));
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

const skyBody = {
  at: '2026-11-16T11:00:00Z',
  bodies: [{ id: 'sun', altitudeDeg: -41.8, azimuthDeg: 276.3 }],
  eqjToHor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  daytime: false,
  observer: { latitude: 35.6895, longitude: 139.6917 },
  accuracy: { verified: true },
};

const QUERY = { at: '2026-11-16T20:00', latitude: 35.6895, longitude: 139.6917 };

const failures = [
  ['429（利用回数の制限）', () => Response.json(errorBody('rate_limited', 'error.rate-limited', { retryAfterSeconds: 30 }), { status: 429 }), 'error.rate-limited'],
  ['400（入力の誤り）', () => Response.json(errorBody('bad_request', 'error.validation', { fields: { lat: 'error.validation' } }), { status: 400 }), 'error.validation'],
  ['400（計算できない日時）', () => Response.json(errorBody('bad_request', 'error.astro-not-computable'), { status: 400 }), 'error.astro-not-computable'],
  ['500（サーバのエラー）', () => Response.json(errorBody('internal', 'error.server'), { status: 500 }), 'error.server'],
  ['502（共通の形でない本文）', () => new Response('<html>Bad Gateway</html>', { status: 502 }), 'error.fetch'],
] as const;

describe('SkyData', () => {
  it('infers the 200 response of GET /api/astronomy/sky from the API client', () => {
    expectTypeOf<SkyData['at']>().toEqualTypeOf<string>();
    expectTypeOf<SkyData['daytime']>().toEqualTypeOf<boolean>();
    expectTypeOf<SkyData['accuracy']['verified']>().toEqualTypeOf<boolean>();
    expectTypeOf<SkyData['observer']['latitude']>().toEqualTypeOf<number>();
  });
});

describe('fetchSky', () => {
  it('does not load the server-only modules', () => {
    expect(headersLoadedByFetchSky).toBe(false);
  });

  it('sends the Japan time and the coordinates to the same origin and returns the data', async () => {
    fetchMock.mockResolvedValue(Response.json(skyBody));
    expect(await fetchSky(QUERY, new AbortController().signal)).toEqual({ ok: true, data: skyBody });
    const url = new URL(lastRequest().url);
    expect(url.origin + url.pathname).toBe('http://localhost:3000/api/astronomy/sky');
    expect(Object.fromEntries(url.searchParams)).toEqual({ at: '2026-11-16T20:00', lat: '35.6895', lon: '139.6917' });
  });

  it('never sends the coordinates in exponent notation', async () => {
    fetchMock.mockResolvedValue(Response.json(skyBody));
    await fetchSky({ ...QUERY, latitude: 1e-7, longitude: -0.0000015 }, new AbortController().signal);
    const url = new URL(lastRequest().url);
    expect(url.searchParams.get('lat')).toBe('0');
    expect(url.searchParams.get('lon')).toBe('-0.000002');
  });

  it.each(failures)('turns %s into a message key (2.5, 14.3)', async (_label, response, messageKey) => {
    fetchMock.mockResolvedValue(response());
    expect(await fetchSky(QUERY, new AbortController().signal)).toEqual({ ok: false, messageKey });
  });

  it('turns a network failure into the fetch key without throwing (14.1)', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect(await fetchSky(QUERY, new AbortController().signal)).toEqual({ ok: false, messageKey: 'error.fetch' });
  });

  it('returns no result for an aborted request (a newer request replaced it)', async () => {
    respondUntilAborted();
    const controller = new AbortController();
    const pending = fetchSky(QUERY, controller.signal);
    controller.abort();
    expect(await pending).toBeNull();
    expect(lastRequest().signal.aborted).toBe(true);
  });

  it('returns no result when the request was aborted after the response arrived', async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(async () => {
      controller.abort();
      return Response.json(skyBody);
    });
    expect(await fetchSky(QUERY, controller.signal)).toBeNull();
  });
});

describe('loadSky', () => {
  it('sends the request to the internal API and returns the data', async () => {
    fetchMock.mockResolvedValue(Response.json(skyBody));
    expect(await loadSky(QUERY)).toEqual({ ok: true, data: skyBody });
    const url = new URL(lastRequest().url);
    expect(url.origin + url.pathname).toBe('http://api:8787/api/astronomy/sky');
    expect(Object.fromEntries(url.searchParams)).toEqual({ at: '2026-11-16T20:00', lat: '35.6895', lon: '139.6917' });
  });

  it.each(failures)('turns %s into a message key (2.5, 14.3)', async (_label, response, messageKey) => {
    fetchMock.mockResolvedValue(response());
    expect(await loadSky(QUERY)).toEqual({ ok: false, messageKey });
  });

  it('turns a network failure or a missing API address into the fetch key without throwing (14.1)', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect(await loadSky(QUERY)).toEqual({ ok: false, messageKey: 'error.fetch' });
    vi.stubEnv('API_INTERNAL_URL', '');
    expect(await loadSky(QUERY)).toEqual({ ok: false, messageKey: 'error.fetch' });
  });
});
