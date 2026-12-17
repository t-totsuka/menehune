import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { loginResultFromError } from './login-result';
import { LoginView } from './LoginView';

// ログインの開始の窓口（POST /api/auth/sign-in/social）は fetch を差し替えて応答させ、
// Google への移動（location.assign）は location を差し替えて調べる
const GOOGLE_URL = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=x&scope=openid+profile';
const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ url: GOOGLE_URL, redirect: false }));
const assignMock = vi.fn<(url: string) => void>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('location', { origin: 'http://localhost:3000', assign: assignMock });
});

afterEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json({ url: GOOGLE_URL, redirect: false }));
  assignMock.mockReset();
  vi.unstubAllGlobals();
});

const JA_INFO = {
  received: ['Google アカウントの識別子（利用者を区別するための番号）', '表示名（あとから設定で変えられます）'],
  notReceived: [
    'Google アカウントのパスワード',
    'Gmail、連絡先、カレンダー、写真など、ほかの Google のサービスのデータ',
    'Google アカウントの位置情報（投稿の位置は、投稿するときに自分で付けたものだけを使います）',
    'Google アカウントのメールアドレス',
  ],
};

function lists() {
  return screen.getAllByRole('list').map((list) => within(list).getAllByRole('listitem').map((item) => item.textContent));
}

describe('loginResultFromError (1.6, 1.7)', () => {
  it('access_denied は取り消し、ほかの error は失敗、なければ結果なし', () => {
    expect(loginResultFromError('access_denied')).toBe('canceled');
    expect(loginResultFromError('state_mismatch')).toBe('failed');
    expect(loginResultFromError('session_missing')).toBe('failed');
    expect(loginResultFromError(['access_denied', 'x'])).toBe('canceled');
    expect(loginResultFromError('')).toBe('failed');
    expect(loginResultFromError(undefined)).toBeNull();
  });
});

describe('LoginView：未ログイン (1.1, 1.9, 1.10, 2.3)', () => {
  it('見出し、案内、Google でログインするボタン、受け取る情報と受け取らない情報の一覧、プライバシーポリシーへのリンクを描く', () => {
    renderWithI18n(<LoginView member={null} returnTo={null} result={null} />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('ログイン');
    expect(screen.getByText('ログインすると、投稿、コメント、いいね、通報ができるようになります。')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Google アカウントでログイン' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Google から受け取る情報');
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('受け取らない情報');
    expect(lists()).toEqual([JA_INFO.received, JA_INFO.notReceived]);
    expect(screen.getByRole('link', { name: '詳しくはプライバシーポリシーをご覧ください' }).getAttribute('href')).toBe('/privacy');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('モック用の注記と「すでにログイン」を描かない (1.9)', () => {
    renderWithI18n(<LoginView member={null} returnTo={null} result={null} />);
    expect(document.body.textContent).not.toContain('モックアップ');
    expect(document.body.textContent).not.toContain('すでに');
  });

  it('英語なら英語の辞書で描く (1.10)', async () => {
    const en = (await import('@menehune/i18n')).loadMessages('en');
    renderWithI18n(<LoginView member={null} returnTo={null} result={null} />, { locale: 'en' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(en['screen.login.title']);
    expect(screen.getByRole('button', { name: en['screen.login.google'] })).toBeTruthy();
    expect(lists()).toEqual([
      [en['screen.login.received.id'], en['screen.login.received.name']],
      [
        en['screen.login.not-received.password'],
        en['screen.login.not-received.services'],
        en['screen.login.not-received.location'],
        en['screen.login.not-received.email'],
      ],
    ]);
    expect(document.body.textContent).not.toMatch(/[ぁ-ん]/u);
  });
});

describe('LoginView：結果の表示 (1.6, 1.7)', () => {
  it('取り消しを警告の領域に出し、ボタンを残す', () => {
    renderWithI18n(<LoginView member={null} returnTo={null} result="canceled" />);
    expect(screen.getByRole('alert').textContent).toBe('ログインを取り消しました。ログインしていない状態のままです。');
    expect(screen.getByRole('button', { name: 'Google アカウントでログイン' })).toBeTruthy();
  });

  it('失敗と、もう一度試せることを出し、ボタンを残す', () => {
    renderWithI18n(<LoginView member={null} returnTo={null} result="failed" />);
    expect(screen.getByRole('alert').textContent).toBe('ログインできませんでした。もう一度お試しください。');
    expect((screen.getByRole('button', { name: 'Google アカウントでログイン' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('英語でも出す', async () => {
    const en = (await import('@menehune/i18n')).loadMessages('en');
    const { unmount } = renderWithI18n(<LoginView member={null} returnTo={null} result="canceled" />, { locale: 'en' });
    expect(screen.getByRole('alert').textContent).toBe(en['auth.login.canceled']);
    unmount();
    renderWithI18n(<LoginView member={null} returnTo={null} result="failed" />, { locale: 'en' });
    expect(screen.getByRole('alert').textContent).toBe(en['auth.login.failed']);
  });
});

describe('LoginView：会員 (1.8)', () => {
  it('ボタンの代わりに「すでにログイン」と、トップと設定へのリンクを描く', () => {
    renderWithI18n(<LoginView member={{ displayName: 'ほくと' }} returnTo={null} result={null} />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText('すでに ほくと さんとしてログインしています。')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'トップへ' }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('link', { name: '設定' }).getAttribute('href')).toBe('/settings');
    expect(screen.queryByRole('button')).toBeNull();
    // 受け取る情報の説明は会員にも出す
    expect(lists()).toEqual([JA_INFO.received, JA_INFO.notReceived]);
    expect(document.body.textContent).not.toContain('モックアップ');
  });

  it('英語なら英語の辞書で描く', async () => {
    const en = (await import('@menehune/i18n')).loadMessages('en');
    renderWithI18n(<LoginView member={{ displayName: 'Hoku' }} returnTo={null} result={null} />, { locale: 'en' });
    expect(screen.getByText(en['screen.login.already'].replace('{name}', 'Hoku'))).toBeTruthy();
    expect(screen.getByRole('link', { name: en['screen.login.to-top'] }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('link', { name: en['nav.settings'] }).getAttribute('href')).toBe('/settings');
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('LoginView：ログインの開始 (1.1, 1.5, 1.7)', () => {
  function requestOf(call: Parameters<typeof fetch>) {
    const [input, init] = call;
    return { url: String(input), method: init?.method, body: JSON.parse(String(init?.body)) as Record<string, unknown>, init };
  }

  it('押すと、戻り先付きで開始の窓口に送り、返った URL に移る', async () => {
    renderWithI18n(<LoginView member={null} returnTo="/settings?tab=1" result={null} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const request = requestOf(fetchMock.mock.calls[0]!);
    expect(request.url).toBe('/api/auth/sign-in/social');
    expect(request.method).toBe('POST');
    expect(request.init?.credentials).toBe('same-origin');
    expect(new Headers(request.init?.headers).get('content-type')).toBe('application/json');
    expect(request.body).toEqual({
      provider: 'google',
      callbackURL: `/login/complete?${new URLSearchParams({ next: '/settings?tab=1' }).toString()}`,
      errorCallbackURL: `/login?${new URLSearchParams({ next: '/settings?tab=1' }).toString()}`,
      disableRedirect: true,
    });
    expect(assignMock).toHaveBeenCalledWith(GOOGLE_URL);
  });

  it('戻り先がなければ、完了とこの画面だけを渡す', async () => {
    renderWithI18n(<LoginView member={null} returnTo={null} result="canceled" />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });
    expect(requestOf(fetchMock.mock.calls[0]!).body).toEqual({ provider: 'google', callbackURL: '/login/complete', errorCallbackURL: '/login', disableRedirect: true });
  });

  it('安全でない戻り先は渡さない', async () => {
    renderWithI18n(<LoginView member={null} returnTo="//evil.example" result={null} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });
    expect(requestOf(fetchMock.mock.calls[0]!).body).toEqual({ provider: 'google', callbackURL: '/login/complete', errorCallbackURL: '/login', disableRedirect: true });
  });

  it('送っている間は二重に押せない（無効と aria-busy）', async () => {
    let resolve: (response: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (resolve = r)));
    renderWithI18n(<LoginView member={null} returnTo={null} result={null} />);
    const button = screen.getByRole('button') as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(button);
    });
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    await act(async () => {
      fireEvent.click(button);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve(Response.json({ url: GOOGLE_URL, redirect: false }));
    });
    expect(assignMock).toHaveBeenCalledTimes(1);
    // 移る途中も押せないままにする
    expect(button.disabled).toBe(true);
  });

  it.each([
    ['エラーの応答', async () => Response.json({ code: 'FORBIDDEN' }, { status: 403 })],
    ['URL のない応答', async () => Response.json({ redirect: false })],
    ['通信の失敗', async () => Promise.reject(new TypeError('network'))],
  ])('%s なら、移らずに失敗を出し、もう一度押せる', async (_name, impl) => {
    fetchMock.mockImplementation(impl);
    renderWithI18n(<LoginView member={null} returnTo={null} result="canceled" />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });
    expect(assignMock).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('ログインできませんでした。もう一度お試しください。');
    const button = screen.getByRole('button') as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-busy')).toBeNull();
  });
});
