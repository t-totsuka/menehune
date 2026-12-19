import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeView } from '../../platform/member';
import { renderWithI18n } from '../../test/render';

// 設定の画面のほかの区画が使うもの（再描画と、言語とテーマの保存）を差し替える
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('../../platform/preference-actions', () => ({ setLocale: async () => true, setTheme: async () => true }));

// ログアウトの窓口（POST /api/auth/sign-out）と退会の窓口（DELETE /api/me）は fetch で送る。
// 移る先は location を差し替えて調べる
const api = vi.hoisted(() => ({ signOut: 200 as number | 'network', withdraw: 204 as number | 'network' }));
const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const { path } = describeRequest(input, init);
  const status = path === '/api/auth/sign-out' ? api.signOut : api.withdraw;
  if (status === 'network') throw new TypeError('Failed to fetch');
  return new Response(status === 204 ? null : '{}', { status });
});
const assignMock = vi.fn();

const { SettingsView } = await import('./SettingsView');

const MEMBER: MeView = {
  displayName: '星見の会員',
  isAdmin: false,
  locale: 'ja',
  settings: { defaultGuestVisible: true, defaultLocationPrecision: 'municipality', replyNotices: true },
};

// jsdom 31 は dialog の showModal と close を持たない。開閉と close のイベントだけを補う
// （プロトタイプに足し、すべてのテストのあとで外す）
const dialogProto: { showModal?: (() => void) | undefined; close?: (() => void) | undefined } = HTMLDialogElement.prototype;
beforeAll(() => {
  dialogProto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  dialogProto.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterAll(() => {
  delete dialogProto.showModal;
  delete dialogProto.close;
});

beforeEach(() => {
  api.signOut = 200;
  api.withdraw = 204;
  fetchMock.mockClear();
  assignMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('location', { origin: 'http://localhost:3000', assign: assignMock });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderAccount(locale: 'ja' | 'en' = 'ja') {
  renderWithI18n(<SettingsView member={MEMBER} theme="system" />, { locale });
  return screen.getByRole('region', { name: locale === 'ja' ? 'アカウント' : 'Account' });
}

/** 送った要求の method と path。相対の URL は同じ origin として読む */
function describeRequest(input: RequestInfo | URL, init?: RequestInit): { method: string; path: string } {
  const url = input instanceof Request ? input.url : String(input);
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
  return { method: method.toUpperCase(), path: new URL(url, 'http://localhost:3000').pathname };
}

function calls(): { method: string; path: string }[] {
  return fetchMock.mock.calls.map(([input, init]) => describeRequest(input, init));
}

function confirmDialog(): HTMLDialogElement {
  const dialog = screen.getByRole('dialog', { hidden: true });
  if (!(dialog instanceof HTMLDialogElement)) throw new Error('dialog element expected');
  return dialog;
}

describe('AccountActions: ログアウト (4.1, 4.3, 4.4)', () => {
  it('アカウントの区画にログアウトのボタンを置く (4.1)', () => {
    const section = renderAccount();
    expect(within(section).getByRole('button', { name: 'ログアウト' })).toBeTruthy();
  });

  it('押すとログアウトの窓口を呼び、トップを全体から読み直す。言語とテーマの Cookie には触れない (4.3, 4.4)', async () => {
    document.cookie = 'locale=en; path=/';
    document.cookie = 'theme=dark; path=/';
    const section = renderAccount();
    await act(async () => fireEvent.click(within(section).getByRole('button', { name: 'ログアウト' })));
    expect(calls()).toEqual([{ method: 'POST', path: '/api/auth/sign-out' }]);
    expect(assignMock).toHaveBeenCalledWith('/');
    expect(document.cookie).toContain('locale=en');
    expect(document.cookie).toContain('theme=dark');
    document.cookie = 'locale=; path=/; max-age=0';
    document.cookie = 'theme=; path=/; max-age=0';
  });

  it.each([500, 'network'] as const)('ログアウトに失敗したら（%s）、失敗を出してトップに移らない', async (status) => {
    api.signOut = status;
    const section = renderAccount();
    const button = within(section).getByRole('button', { name: 'ログアウト' });
    await act(async () => fireEvent.click(button));
    expect(assignMock).not.toHaveBeenCalled();
    expect(within(section).getAllByRole('alert').map((alert) => alert.textContent)).toContain(
      'ログアウトできませんでした。ログインしたままです。時間をおいてもう一度お試しください。',
    );
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('AccountActions: 退会 (10.1, 10.2, 10.7, 10.10)', () => {
  it('退会のボタンと、消えるものと元に戻せないことの説明を出す (10.1)', () => {
    const section = renderAccount();
    const group = within(section).getByRole('group', { name: '退会' });
    expect(
      within(group).getByText(
        '退会すると、表示名と設定を消し、すべての投稿とコメントを削除済みにして、ほかの人に表示しないようにします。投稿とコメントの本文は、通報への対応のために表示せずに 180 日保存し、その後に消去します。元に戻すことはできません。',
      ),
    ).toBeTruthy();
    const button = within(group).getByRole('button', { name: '退会する' });
    expect(button.getAttribute('aria-describedby')).toBeTruthy();
    expect(confirmDialog().open).toBe(false);
  });

  it('退会のボタンは確認の dialog を開くだけで、API を呼ばない。最初のフォーカスはキャンセル (10.2)', () => {
    const section = renderAccount();
    fireEvent.click(within(section).getByRole('button', { name: '退会する' }));
    const dialog = confirmDialog();
    expect(dialog.open).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    // 名前と説明
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    expect(document.getElementById(dialog.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('本当に退会しますか？');
    expect(document.getElementById(dialog.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      '表示名と設定が消え、すべての投稿とコメントがほかの人に表示されなくなります。元に戻すことはできません。すべての端末でログアウトします。',
    );
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'キャンセル', hidden: true }));
  });

  it('確認でキャンセルすると API を呼ばずに閉じ、フォーカスを退会のボタンに戻す (10.2)', () => {
    const section = renderAccount();
    const trigger = within(section).getByRole('button', { name: '退会する' });
    fireEvent.click(trigger);
    const dialog = confirmDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'キャンセル', hidden: true }));
    expect(dialog.open).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(assignMock).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });

  it('Escape（cancel のイベント）で閉じても API を呼ばない (10.2)', () => {
    const section = renderAccount();
    fireEvent.click(within(section).getByRole('button', { name: '退会する' }));
    const dialog = confirmDialog();
    // ブラウザは Escape で cancel を送り、取り消されなければ閉じる
    const notCanceled = dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    if (notCanceled) dialog.close();
    expect(dialog.open).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('確認すると退会の窓口を呼び、退会の知らせ付きでトップに移る (10.2, 10.7)', async () => {
    const section = renderAccount();
    fireEvent.click(within(section).getByRole('button', { name: '退会する' }));
    const dialog = confirmDialog();
    const confirm = within(dialog).getByRole('button', { name: '退会する', hidden: true });
    await act(async () => {
      fireEvent.click(confirm);
      // 二重に押しても 1 回だけ呼ぶ
      fireEvent.click(confirm);
    });
    expect(calls()).toEqual([{ method: 'DELETE', path: '/api/me' }]);
    expect(assignMock).toHaveBeenCalledWith('/?account=withdrawn');
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([500, 'network'] as const)('退会に失敗したら（%s）、失敗を出し、移らずにこの画面に残る (10.10)', async (status) => {
    api.withdraw = status;
    const section = renderAccount();
    const trigger = within(section).getByRole('button', { name: '退会する' });
    fireEvent.click(trigger);
    const dialog = confirmDialog();
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: '退会する', hidden: true })));
    expect(calls()).toEqual([{ method: 'DELETE', path: '/api/me' }]);
    expect(assignMock).not.toHaveBeenCalled();
    expect(dialog.open).toBe(false);
    expect(within(section).getAllByRole('alert').map((alert) => alert.textContent)).toContain(
      '退会できませんでした。アカウントと投稿はそのまま残っています。時間をおいてもう一度お試しください。',
    );
    // ログインのまま：ログアウトも退会も、また押せる
    expect((trigger as HTMLButtonElement).disabled).toBe(false);
    expect((within(section).getByRole('button', { name: 'ログアウト' }) as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('英語なら英語の辞書で描く', () => {
    const section = renderAccount('en');
    expect(within(section).getByRole('button', { name: 'Log out' })).toBeTruthy();
    expect(within(section).getByRole('group', { name: 'Delete account' })).toBeTruthy();
  });
});
