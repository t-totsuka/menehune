import { afterEach, describe, expect, it, vi } from 'vitest';

// ブラウザ用のファイルが、サーバでしか使えないもの（next/headers と、環境変数の検査）を読み込まない
// ことを確かめるため、読み込まれたら印を付ける
const loaded = vi.hoisted(() => ({ env: false, headers: false }));
vi.mock('../env', () => {
  loaded.env = true;
  return {};
});
vi.mock('next/headers', () => {
  loaded.headers = true;
  return {};
});

const { getBrowserApiClient } = await import('./api-client');

const fetchMock = vi.fn(async () => Response.json({ status: 'ok', db: 'ok' }));

afterEach(() => {
  fetchMock.mockClear();
  vi.unstubAllGlobals();
});

function lastRequest(): Request {
  const [input, init] = fetchMock.mock.lastCall as unknown as [RequestInfo | URL, RequestInit | undefined];
  return new Request(input, init);
}

describe('getBrowserApiClient', () => {
  it('Client の部品から読んでも、next/headers と環境変数の検査を読み込まない', () => {
    expect(loaded).toEqual({ env: false, headers: false });
  });

  it('同じ origin の /api に送る（Next.js の rewrites が API に転送する）', async () => {
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('location', new URL('http://localhost:3000/calendar'));
    await getBrowserApiClient().api.health.$get();
    expect(lastRequest().url).toBe('http://localhost:3000/api/health');
    expect(lastRequest().headers.has('x-forwarded-for')).toBe(false);
  });
});
