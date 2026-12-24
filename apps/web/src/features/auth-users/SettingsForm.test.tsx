import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeView } from '../../platform/member';
import { renderWithI18n } from '../../test/render';

// ヘッダーの表示名を新しくする再描画（router.refresh）と、言語とテーマの保存（Server Action）を差し替える
const env = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: env.refresh }) }));
vi.mock('../../platform/preference-actions', () => ({ setLocale: async () => true, setTheme: async () => true }));

// 設定の保存（PUT /api/me/settings）は、ブラウザ用の API のクライアントが fetch で送る
type Reply = () => Promise<Response>;
const api = vi.hoisted(() => ({ reply: null as Reply | null }));
const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => {
  if (api.reply === null) throw new Error('reply is not set');
  return api.reply();
});

const { SettingsView } = await import('./SettingsView');

const MEMBER: MeView = {
  displayName: '星見の会員',
  isAdmin: false,
  locale: 'ja',
  settings: { defaultGuestVisible: false, defaultLocationPrecision: 'prefecture', replyNotices: false },
};

function json(status: number, body: unknown): Reply {
  return async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** 保存できたときの応答（前後の空白を除いた表示名を返す） */
function savedReply(): Reply {
  return async () => {
    const [input, init] = fetchMock.mock.lastCall as unknown as [RequestInfo | URL, RequestInit | undefined];
    const body = (await new Request(input, init).json()) as MeView['settings'] & { displayName: string };
    const { displayName, ...settings } = body;
    return json(200, { member: { ...MEMBER, displayName, settings } })();
  };
}

beforeEach(() => {
  env.refresh.mockClear();
  api.reply = savedReply();
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function nameInput(): HTMLInputElement {
  return screen.getByRole('textbox', { name: '表示名' }) as HTMLInputElement;
}

function saveButton(): HTMLElement {
  return screen.getByRole('button', { name: '保存' });
}

/** 設定の保存の結果の領域（表示の区画の言語の知らせの領域とは別） */
function saveStatus(): HTMLElement {
  const statuses = screen.getAllByRole('status').filter((el) => el.closest('section') === null);
  expect(statuses).toHaveLength(1);
  return statuses[0] as HTMLElement;
}

async function save(): Promise<void> {
  await act(async () => fireEvent.click(saveButton()));
}

async function lastRequest(): Promise<{ method: string; path: string; body: unknown }> {
  const [input, init] = fetchMock.mock.lastCall as unknown as [RequestInfo | URL, RequestInit | undefined];
  const request = new Request(input, init);
  return { method: request.method, path: new URL(request.url).pathname, body: await request.json() };
}

describe('SettingsForm の入力 (6.7, 8.1, 8.3, 8.5, 8.7)', () => {
  it('入力の初期値が会員の値になる', () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    expect(nameInput().value).toBe('星見の会員');
    expect((screen.getByRole('radio', { name: 'ログインしていない人にも公開する' }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole('radio', { name: 'ログインしたユーザだけに公開する' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('radio', { name: '都道府県' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: '自分のコメントへの返信と、自分の投稿へのコメントをお知らせで受け取る' }) as HTMLInputElement).checked).toBe(false);
  });

  it('表示名の欄に、ほかの人に表示されることの案内を結ぶ (6.7)', () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    const section = screen.getByRole('region', { name: 'プロフィール' });
    expect(within(section).getByRole('textbox', { name: '表示名' }).getAttribute('autocomplete')).toBe('nickname');
    expect(nameInput().getAttribute('aria-describedby')).toBeTruthy();
    const hint = document.getElementById(nameInput().getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe('投稿やコメントに、この名前が表示されます。');
    expect(nameInput().hasAttribute('aria-invalid')).toBe(false);
  });

  it('投稿の既定値の区画に、公開範囲の 2 択と、新しい投稿の初期値であることの案内を置く (8.1, 8.7)', () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    const section = screen.getByRole('region', { name: '投稿の既定値' });
    expect(within(section).getByText('新しく投稿するときの初期値です。投稿ごとに変えられます。')).toBeTruthy();
    const group = within(section).getByRole('group', { name: '自分の投稿を、ログインしていない人にも公開するか' });
    expect(group.tagName).toBe('FIELDSET');
    expect(within(group).getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['yes', 'no']);
  });

  it('位置の精度は 5 つが順に並び、項目ごとに説明を結ぶ (8.3)', () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    const section = screen.getByRole('region', { name: '投稿の既定値' });
    const group = within(section).getByRole('group', { name: '位置の公開精度' });
    expect(group.tagName).toBe('FIELDSET');
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('value'))).toEqual(['exact', 'fuzzed-1km', 'municipality', 'prefecture', 'country']);
    expect(radios.map((r) => (r as HTMLInputElement).labels?.[0]?.textContent)).toEqual([
      '正確な地点',
      '約 1 km の範囲',
      '市区町村',
      '都道府県',
      '国',
    ]);
    const description = document.getElementById(radios[0]?.getAttribute('aria-describedby') ?? '');
    expect(description?.textContent).toBe('ほかの人には、投稿した地点がそのまま地図に表示されます。');
  });

  it('お知らせの区画に、返信のお知らせのチェックボックスと案内を置く (8.5)', () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    const section = screen.getByRole('region', { name: 'お知らせ' });
    const checkbox = within(section).getByRole('checkbox', { name: '自分のコメントへの返信と、自分の投稿へのコメントをお知らせで受け取る' });
    const hint = document.getElementById(checkbox.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toContain('メールなど、サイトの外には送りません。');
  });

  it('区画の順は、プロフィール、表示、投稿の既定値、お知らせ、アカウントのまま (6.1)', () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'プロフィール',
      '表示',
      '投稿の既定値',
      'お知らせ',
      'アカウント',
    ]);
  });

  it('英語なら英語の辞書で描く (6.12)', () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />, { locale: 'en' });
    expect(screen.getByRole('textbox', { name: 'Display name' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });
});

describe('SettingsForm の保存 (6.3, 6.4, 6.5, 6.8, 6.9, 6.10)', () => {
  it('保存を押すまで API を呼ばず、押すと入力をまとめて PUT /api/me/settings に送る (6.8, 6.9)', async () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    fireEvent.change(nameInput(), { target: { value: '  新しい名前  ' } });
    fireEvent.click(screen.getByRole('radio', { name: 'ログインしていない人にも公開する' }));
    fireEvent.click(screen.getByRole('radio', { name: '国' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '自分のコメントへの返信と、自分の投稿へのコメントをお知らせで受け取る' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(env.refresh).not.toHaveBeenCalled();

    await save();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await lastRequest()).toEqual({
      method: 'PUT',
      path: '/api/me/settings',
      body: { displayName: '新しい名前', defaultGuestVisible: true, defaultLocationPrecision: 'country', replyNotices: true },
    });
  });

  it('成功すると「保存しました。」を出し、ヘッダーの表示名を新しくするために再描画し、除いた空白を欄に戻す (6.5, 6.8)', async () => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    fireEvent.change(nameInput(), { target: { value: '  新しい名前  ' } });
    await save();
    expect(saveStatus().textContent).toBe('保存しました。');
    expect(env.refresh).toHaveBeenCalledTimes(1);
    expect(nameInput().value).toBe('新しい名前');
    // 入力を変えると、前の保存の結果は消す
    fireEvent.change(nameInput(), { target: { value: 'さらに新しい名前' } });
    expect(saveStatus().textContent).toBe('');
  });

  it.each([
    ['31 文字', 'あ'.repeat(31)],
    ['空白だけ', ' 　 '],
  ])('表示名が %s なら送らずに、入力欄の近くに条件を出す (6.3, 6.4)', async (_label, value) => {
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    fireEvent.change(nameInput(), { target: { value } });
    await save();
    expect(fetchMock).not.toHaveBeenCalled();
    const input = nameInput();
    expect(input.value).toBe(value);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const described = (input.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent);
    expect(described).toContain('表示名は 1〜30 文字で入力してください（前後の空白は除きます）。');
    expect(document.activeElement).toBe(input);
    expect(saveStatus().textContent).toBe('');
    // 直して保存すると、条件は消える
    fireEvent.change(input, { target: { value: 'あ'.repeat(30) } });
    await save();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(nameInput().hasAttribute('aria-invalid')).toBe(false);
    expect(screen.queryByText('表示名は 1〜30 文字で入力してください（前後の空白は除きます）。')).toBeNull();
  });

  it.each([
    ['500', json(500, { error: { code: 'internal', messageKey: 'error.internal' } })],
    ['通信の失敗', async () => Promise.reject(new TypeError('network'))],
  ] as [string, Reply][])('%s なら、入力を保ったまま保存できなかったことを出す (6.10)', async (_label, reply) => {
    api.reply = reply;
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    fireEvent.change(nameInput(), { target: { value: '新しい名前' } });
    fireEvent.click(screen.getByRole('radio', { name: '正確な地点' }));
    await save();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(saveStatus().textContent).toBe('保存できませんでした。入力した内容はそのままです。時間をおいてもう一度お試しください。');
    expect(nameInput().value).toBe('新しい名前');
    expect((screen.getByRole('radio', { name: '正確な地点' }) as HTMLInputElement).checked).toBe(true);
    expect(env.refresh).not.toHaveBeenCalled();
  });

  it('API が 400 で fields.displayName を返したら、入力欄の近くに条件を出す (6.4)', async () => {
    api.reply = json(400, {
      error: { code: 'bad_request', messageKey: 'error.validation', fields: { displayName: 'auth.display-name.invalid' } },
    });
    renderWithI18n(<SettingsView member={MEMBER} theme="system" />);
    await save();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(nameInput().getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('表示名は 1〜30 文字で入力してください（前後の空白は除きます）。')).toBeTruthy();
    expect(saveStatus().textContent).toBe('');
    expect(env.refresh).not.toHaveBeenCalled();
  });
});
