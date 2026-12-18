import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// セッションの延長の部品（3.2）。会員のときだけ、描画とページの移動のたびに GET /api/me/session を呼び、失敗は無視する
const nav = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));

const { SessionKeeper } = await import('./SessionKeeper');

const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));

beforeEach(() => {
  nav.pathname = '/';
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(null, { status: 204 }));
  vi.unstubAllGlobals();
});

function sessionCalls() {
  return fetchMock.mock.calls.map(([input, init]) => new Request(input, init));
}

describe('SessionKeeper', () => {
  it('会員なら、描画で延長の窓口を同じ origin に GET で 1 回呼び、何も描かない (3.2)', async () => {
    const { container } = render(<SessionKeeper isMember />);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [request] = sessionCalls();
    expect(request?.method).toBe('GET');
    expect(request?.url).toBe(`${globalThis.location.origin}/api/me/session`);
    expect(container.innerHTML).toBe('');
  });

  it('会員なら、ページを移るたびにまた呼ぶ。同じページの描き直しでは呼ばない (3.2)', async () => {
    const { rerender } = render(<SessionKeeper isMember />);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    rerender(<SessionKeeper isMember />);
    nav.pathname = '/calendar';
    rerender(<SessionKeeper isMember />);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    nav.pathname = '/settings';
    rerender(<SessionKeeper isMember />);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(sessionCalls().every((request) => new URL(request.url).pathname === '/api/me/session')).toBe(true);
  });

  it('未ログインなら、描画でもページの移動でも呼ばない', async () => {
    const { rerender, container } = render(<SessionKeeper isMember={false} />);
    nav.pathname = '/calendar';
    rerender(<SessionKeeper isMember={false} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe('');
  });

  it('窓口に届かなくても、例外を出さずに無視する', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      fetchMock.mockImplementation(async () => Promise.reject(new TypeError('fetch failed')));
      const { container } = render(<SessionKeeper isMember />);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).not.toHaveBeenCalled();
      expect(container.innerHTML).toBe('');
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
