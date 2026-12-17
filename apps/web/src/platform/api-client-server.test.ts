import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('next/headers', () => ({ headers: async () => request.headers }));

const { getServerApiClient } = await import('./api-client-server');

const fetchMock = vi.fn(async () => Response.json({ status: 'ok', db: 'ok' }));

beforeEach(() => {
  request.headers = new Headers();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api:8787');
});

afterEach(() => {
  fetchMock.mockClear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function lastRequest(): Request {
  const [input, init] = fetchMock.mock.lastCall as unknown as [RequestInfo | URL, RequestInit | undefined];
  return new Request(input, init);
}

describe('getServerApiClient', () => {
  it('API_INTERNAL_URL の /api に送る', async () => {
    const client = await getServerApiClient();
    const res = await client.api.health.$get();
    expect(res.status).toBe(200);
    expect(lastRequest().url).toBe('http://api:8787/api/health');
  });

  it('受けた要求の X-Forwarded-For を、利用者の IP として API に渡す', async () => {
    request.headers.set('x-forwarded-for', '203.0.113.7');
    await (await getServerApiClient()).api.health.$get();
    expect(lastRequest().headers.get('x-forwarded-for')).toBe('203.0.113.7');
  });

  it('転送の経路（複数の hop）はそのまま渡し、API が信頼する転送元の規則で判定する', async () => {
    request.headers.set('x-forwarded-for', '198.51.100.1, 203.0.113.7');
    await (await getServerApiClient()).api.health.$get();
    expect(lastRequest().headers.get('x-forwarded-for')).toBe('198.51.100.1, 203.0.113.7');
  });

  it('X-Forwarded-For がなければ付けない', async () => {
    await (await getServerApiClient()).api.health.$get();
    expect(lastRequest().headers.has('x-forwarded-for')).toBe(false);
  });

  it('受けた要求の Cookie を、そのまま API に渡す（セッションの会員を API が読む）', async () => {
    request.headers.set('cookie', 'menehune.session_token=abc.def; locale=en');
    await (await getServerApiClient()).api.health.$get();
    expect(lastRequest().headers.get('cookie')).toBe('menehune.session_token=abc.def; locale=en');
  });

  it('Cookie がなければ付けない', async () => {
    await (await getServerApiClient()).api.health.$get();
    expect(lastRequest().headers.has('cookie')).toBe(false);
  });
});
