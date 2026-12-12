import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { EventsData, RiseSetData } from './load';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));

const { loadEvents, loadRiseSet } = await import('./load');

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api:8787');
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function lastUrl(): URL {
  const [input, init] = fetchMock.mock.lastCall as unknown as [RequestInfo | URL, RequestInit | undefined];
  return new URL(new Request(input, init).url);
}

const errorBody = (code: string, messageKey: string, extra: Record<string, unknown> = {}) => ({ error: { code, messageKey, ...extra } });

const eventsBody = {
  from: '2027-01-01',
  to: '2027-01-31',
  events: [{ id: 'new-moon:moon:2027-01-07T20:24:00Z', kind: 'moon-phase', type: 'new-moon', at: '2027-01-07T20:24:00Z', date: '2027-01-08', bodies: ['moon'] }],
  accuracy: { verified: true },
};

const riseSetBody = {
  date: '2027-01-10',
  timeZone: 'Asia/Tokyo',
  sun: { rise: '2027-01-09T21:51:00Z', set: '2027-01-10T07:52:00Z', aboveHorizonAtStart: false },
  moon: { rise: '2027-01-09T23:19:00Z', set: '2027-01-10T09:35:00Z', aboveHorizonAtStart: false },
  accuracy: { verified: true },
};

// 失敗の応答と、期待する文言のキー (11.1, 11.2, 11.3)
const failures = [
  ['429（利用回数の制限）', () => Response.json(errorBody('rate_limited', 'error.rate-limited', { retryAfterSeconds: 30 }), { status: 429 }), 'error.rate-limited'],
  ['400（入力の誤り）', () => Response.json(errorBody('bad_request', 'error.validation', { fields: { to: 'error.validation' } }), { status: 400 }), 'error.validation'],
  ['400（計算できない日付）', () => Response.json(errorBody('bad_request', 'error.astro-not-computable'), { status: 400 }), 'error.astro-not-computable'],
  ['500（サーバのエラー）', () => Response.json(errorBody('internal', 'error.server'), { status: 500 }), 'error.server'],
  ['502（共通の形でない本文）', () => new Response('<html>Bad Gateway</html>', { status: 502 }), 'error.fetch'],
] as const;

describe('データの型', () => {
  it('2 つの窓口の 200 の応答の型を、API のクライアントから推論する', () => {
    expectTypeOf<EventsData['events'][number]['at']>().toEqualTypeOf<string>();
    expectTypeOf<EventsData['accuracy']['verified']>().toEqualTypeOf<boolean>();
    expectTypeOf<RiseSetData['sun']['rise']>().toEqualTypeOf<string | null>();
    expectTypeOf<RiseSetData['timeZone']>().toEqualTypeOf<string>();
  });
});

describe('loadEvents', () => {
  it('成功の応答はデータにする (6.1)', async () => {
    fetchMock.mockResolvedValue(Response.json(eventsBody));
    expect(await loadEvents({ from: '2027-01-01', to: '2027-01-31' })).toEqual({ ok: true, data: eventsBody });
    const url = lastUrl();
    expect(url.origin + url.pathname).toBe('http://api:8787/api/astronomy/events');
    expect(url.searchParams.get('from')).toBe('2027-01-01');
    expect(url.searchParams.get('to')).toBe('2027-01-31');
    // 種類を省くと、すべての種類（kinds を送らない）
    expect(url.searchParams.has('kinds')).toBe(false);
  });

  it('種類はカンマ区切りで送る', async () => {
    fetchMock.mockResolvedValue(Response.json(eventsBody));
    await loadEvents({ from: '2027-01-01', to: '2027-01-31', kinds: ['moon-phase', 'close-approach'] });
    expect(lastUrl().searchParams.get('kinds')).toBe('moon-phase,close-approach');
  });

  it.each(failures)('%s は文言のキーにする', async (_label, response, messageKey) => {
    fetchMock.mockResolvedValue(response());
    expect(await loadEvents({ from: '2027-01-01', to: '2027-01-31' })).toEqual({ ok: false, messageKey });
  });

  it('通信の失敗は例外にせず、取得の失敗のキーにする (11.1)', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect(await loadEvents({ from: '2027-01-01', to: '2027-01-31' })).toEqual({ ok: false, messageKey: 'error.fetch' });
  });

  it('API の宛先の設定がなくても例外にせず、取得の失敗のキーにする', async () => {
    vi.stubEnv('API_INTERNAL_URL', '');
    expect(await loadEvents({ from: '2027-01-01', to: '2027-01-31' })).toEqual({ ok: false, messageKey: 'error.fetch' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('loadRiseSet', () => {
  const tokyo = { latitude: 35.6581, longitude: 139.7414, heightMeters: 0 };

  it('成功の応答はデータにする (7.2)', async () => {
    fetchMock.mockResolvedValue(Response.json(riseSetBody));
    expect(await loadRiseSet({ date: '2027-01-10', observer: tokyo })).toEqual({ ok: true, data: riseSetBody });
    const url = lastUrl();
    expect(url.origin + url.pathname).toBe('http://api:8787/api/astronomy/rise-set');
    expect(url.searchParams.get('date')).toBe('2027-01-10');
    expect(url.searchParams.get('lat')).toBe('35.6581');
    expect(url.searchParams.get('lon')).toBe('139.7414');
    // tz を省くと日本時間（API の既定）
    expect(url.searchParams.has('tz')).toBe(false);
  });

  it('タイムゾーンを渡すと tz で送る', async () => {
    fetchMock.mockResolvedValue(Response.json({ ...riseSetBody, timeZone: 'America/New_York' }));
    await loadRiseSet({ date: '2027-01-10', observer: { latitude: 40.7128, longitude: -74.006, heightMeters: 10 }, timeZone: 'America/New_York' });
    const url = lastUrl();
    expect(url.searchParams.get('lat')).toBe('40.7128');
    expect(url.searchParams.get('lon')).toBe('-74.006');
    expect(url.searchParams.get('tz')).toBe('America/New_York');
  });

  it('緯度と経度は指数の表記にせずに送る（API は 10 進の度だけを受け付ける）', async () => {
    fetchMock.mockResolvedValue(Response.json(riseSetBody));
    await loadRiseSet({ date: '2027-01-10', observer: { latitude: 1e-7, longitude: -0.0000015, heightMeters: 0 } });
    const url = lastUrl();
    expect(url.searchParams.get('lat')).toMatch(/^[+-]?(\d+(\.\d*)?|\.\d+)$/);
    expect(url.searchParams.get('lon')).toMatch(/^[+-]?(\d+(\.\d*)?|\.\d+)$/);
    expect(Number(url.searchParams.get('lon'))).toBeCloseTo(-0.0000015, 6);
  });

  it.each(failures)('%s は文言のキーにする', async (_label, response, messageKey) => {
    fetchMock.mockResolvedValue(response());
    expect(await loadRiseSet({ date: '2027-01-10', observer: tokyo })).toEqual({ ok: false, messageKey });
  });

  it('通信の失敗は例外にせず、取得の失敗のキーにする (11.1)', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect(await loadRiseSet({ date: '2027-01-10', observer: tokyo })).toEqual({ ok: false, messageKey: 'error.fetch' });
  });
});
