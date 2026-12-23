import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocationInput } from '@menehune/shared';

// ブラウザから使うので、サーバでしか使えないもの（next/headers）を読み込まないことを確かめる
const loaded = vi.hoisted(() => ({ headers: false }));
vi.mock('next/headers', () => {
  loaded.headers = true;
  return { headers: async () => new Headers() };
});

const { previewLocation } = await import('./client-api');

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('location', new URL('http://localhost:3000/posts/new'));
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

function lastRequest(): Request {
  const [input, init] = fetchMock.mock.lastCall as unknown as [RequestInfo | URL, RequestInit | undefined];
  return new Request(input, init);
}

const errorBody = (code: string, messageKey: string, extra: Record<string, unknown> = {}) => ({ error: { code, messageKey, ...extra } });
const json = (body: unknown, status: number) => Response.json(body, { status });

const input: LocationInput = { latitude: 35.9, longitude: 138.5, precision: 'municipality' };
const preview = {
  place: { country: { code: 'JP', ja: '日本', en: 'Japan' }, prefecture: { code: '20', ja: '長野県' }, municipality: '南牧村' },
  effective: 'municipality',
  abroad: false,
} as const;

describe('previewLocation', () => {
  it('next/headers を読み込まない', () => {
    expect(loaded.headers).toBe(false);
  });

  it('POST /api/locations/preview に、同じ origin で緯度経度と精度を本文で送る（URL に残さない）', async () => {
    fetchMock.mockResolvedValue(json(preview, 200));
    await previewLocation(input);
    const req = lastRequest();
    expect(req.method).toBe('POST');
    expect(req.url).toBe('http://localhost:3000/api/locations/preview');
    expect(req.headers.get('content-type')).toBe('application/json');
    expect(req.credentials).toBe('same-origin');
    expect(await req.json()).toEqual(input);
  });

  it('200 は確かめの結果（地名、実際の精度、国外か）', async () => {
    fetchMock.mockResolvedValue(json(preview, 200));
    expect(await previewLocation(input)).toEqual({ ok: true, value: preview });
  });

  it('400 の fields.location は欄の誤りのキー（陸から遠い、範囲の外）', async () => {
    fetchMock.mockResolvedValueOnce(json(errorBody('bad_request', 'error.bad-request', { fields: { location: 'location.error.far-from-land' } }), 400));
    expect(await previewLocation(input)).toEqual({ ok: false, kind: 'field', messageKey: 'location.error.far-from-land' });
    fetchMock.mockResolvedValueOnce(json(errorBody('bad_request', 'error.bad-request', { fields: { location: 'location.error.out-of-range' } }), 400));
    expect(await previewLocation(input)).toEqual({ ok: false, kind: 'field', messageKey: 'location.error.out-of-range' });
    fetchMock.mockResolvedValueOnce(json(errorBody('bad_request', 'error.bad-request', { fields: { location: 'location.error.precision-invalid' } }), 400));
    expect(await previewLocation(input)).toEqual({ ok: false, kind: 'field', messageKey: 'location.error.precision-invalid' });
  });

  it('400 でほかのキーや欄がないときは、範囲の外のキーにする', async () => {
    fetchMock.mockResolvedValueOnce(json(errorBody('bad_request', 'error.bad-request', { fields: { location: 'post.error.body-empty' } }), 400));
    expect(await previewLocation(input)).toEqual({ ok: false, kind: 'field', messageKey: 'location.error.out-of-range' });
    fetchMock.mockResolvedValueOnce(json(errorBody('bad_request', 'error.bad-request'), 400));
    expect(await previewLocation(input)).toEqual({ ok: false, kind: 'field', messageKey: 'location.error.out-of-range' });
  });

  it('401 はログインが要る', async () => {
    fetchMock.mockResolvedValue(json(errorBody('unauthorized', 'error.login-required'), 401));
    expect(await previewLocation(input)).toEqual({ ok: false, kind: 'unauthorized', messageKey: 'error.login-required' });
  });

  it('403 は応答のキー。辞書にないキーは「いまは利用できません」', async () => {
    fetchMock.mockResolvedValueOnce(json(errorBody('forbidden', 'error.no-permission'), 403));
    expect(await previewLocation(input)).toEqual({ ok: false, kind: 'message', messageKey: 'error.no-permission' });
    fetchMock.mockResolvedValueOnce(json(errorBody('forbidden', 'error.unknown-key'), 403));
    expect(await previewLocation(input)).toEqual({ ok: false, kind: 'message', messageKey: 'error.unavailable' });
  });

  it('429 は時間をおいての文言', async () => {
    fetchMock.mockResolvedValue(json(errorBody('rate_limited', 'post.error.quota'), 429));
    expect(await previewLocation(input)).toEqual({ ok: false, kind: 'message', messageKey: 'error.rate-limited' });
  });

  it('503、ほかの 5xx、通信の失敗は「いまは利用できません」', async () => {
    fetchMock.mockResolvedValueOnce(json(errorBody('unavailable', 'error.unavailable'), 503));
    expect(await previewLocation(input)).toEqual({ ok: false, kind: 'message', messageKey: 'error.unavailable' });
    fetchMock.mockResolvedValueOnce(new Response('oops', { status: 500 }));
    expect(await previewLocation(input)).toEqual({ ok: false, kind: 'message', messageKey: 'error.unavailable' });
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    expect(await previewLocation(input)).toEqual({ ok: false, kind: 'message', messageKey: 'error.unavailable' });
  });

  it('取り消した呼び出し（AbortSignal）は aborted にする', async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(async (_input, init) => {
      controller.abort();
      init?.signal?.throwIfAborted();
      return json(preview, 200);
    });
    expect(await previewLocation(input, controller.signal)).toEqual({ ok: false, kind: 'aborted' });
  });
});
