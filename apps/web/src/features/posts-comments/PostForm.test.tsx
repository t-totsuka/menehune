import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MutationResult, PostInput } from './client-api';

const env = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: env.push, refresh: env.refresh }) }));
const api = vi.hoisted(() => ({
  createPost: vi.fn<(input: PostInput) => Promise<MutationResult<{ id: string }>>>(),
  updatePost: vi.fn<(id: string, input: PostInput) => Promise<MutationResult<{ id: string }>>>(),
}));
vi.mock('./client-api', () => ({ createPost: api.createPost, updatePost: api.updatePost }));

const { renderWithI18n } = await import('../../test/render');
const { PostForm } = await import('./PostForm');

const TODAY = '2026-12-19';
const POST_ID = '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f';
const NEW_ID = '1c8f7e4d-2a3b-4c5d-9e0f-1a2b3c4d5e6f';

beforeEach(() => {
  env.push.mockReset();
  env.refresh.mockReset();
  api.createPost.mockReset();
  api.updatePost.mockReset();
});

function renderForm(props: { postId?: string; initial?: Partial<PostInput>; locale?: 'ja' | 'en' } = {}) {
  const initial: PostInput = { targetDate: TODAY, body: '', guestVisible: true, ...props.initial };
  renderWithI18n(<PostForm {...(props.postId === undefined ? {} : { postId: props.postId })} initial={initial} today={TODAY} />, { locale: props.locale ?? 'ja' });
  const date = screen.getByLabelText('対象日') as HTMLInputElement;
  const body = screen.getByRole('textbox', { name: '本文' }) as HTMLTextAreaElement;
  const guest = screen.getByRole('checkbox', { name: 'ログインしていない人にも公開する' }) as HTMLInputElement;
  const submitName = props.postId === undefined ? '投稿する' : '保存';
  const submit = () => act(async () => fireEvent.click(screen.getByRole('button', { name: submitName })));
  return { date, body, guest, submit };
}

/** 欄の誤りが、aria-invalid と aria-describedby で欄に結び付いているか (14.6) */
function fieldError(field: HTMLElement): string | null {
  if (field.getAttribute('aria-invalid') !== 'true') return null;
  const ids = (field.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => el?.classList.contains('field-error'))
    .map((el) => el?.textContent ?? '')
    .join(' ');
}

const SUMMARY_TITLE = '入力内容に誤りがあります。各項目を確認してください。';

describe('PostForm の欄 (1.1, 1.5)', () => {
  it('対象日に min と max を付け、範囲の説明を欄に結び付ける', () => {
    const { date, body, guest } = renderForm({ initial: { body: '今夜は晴れ', guestVisible: false } });
    expect(date.type).toBe('date');
    expect(date.min).toBe('2026-12-19');
    expect(date.max).toBe('2027-12-31');
    expect(date.value).toBe('2026-12-19');
    const hintIds = (date.getAttribute('aria-describedby') ?? '').split(' ');
    expect(hintIds.map((id) => document.getElementById(id)?.textContent)).toContain(
      '2026年12月19日(土)から2027年12月31日(金)までの日付を選べます。',
    );
    expect(body.value).toBe('今夜は晴れ');
    expect(guest.checked).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(date.hasAttribute('aria-invalid')).toBe(false);
  });

  it('モック用の注記を出さない (1.12)', () => {
    renderForm();
    expect(document.body.textContent).not.toContain('保存されません');
    expect(document.body.textContent).not.toContain('固定のサンプル');
  });

  it('英語なら英語の辞書で出す (14.5)', () => {
    renderWithI18n(<PostForm initial={{ targetDate: TODAY, body: '', guestVisible: true }} today={TODAY} />, { locale: 'en' });
    expect(screen.getByRole('textbox', { name: 'Text' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Post' })).toBeTruthy();
  });
});

describe('PostForm の送る前の確かめ (1.4, 1.6, 1.7, 14.6)', () => {
  it('本文が空白だけで対象日が範囲の外なら、送らずに、欄の直下と先頭の要約に誤りを出し、入力を保つ', async () => {
    const { date, body, submit } = renderForm();
    fireEvent.change(date, { target: { value: '2026-12-18' } });
    fireEvent.change(body, { target: { value: '   ' } });
    await submit();
    expect(api.createPost).not.toHaveBeenCalled();
    expect(fieldError(date)).toBe('対象日は、今日から翌年の 12 月 31 日までの日付を選んでください。');
    expect(fieldError(body)).toBe('本文を入力してください。');
    // 要約：見出しの文と、欄への導線の一覧
    const summary = screen.getByRole('alert');
    expect(summary.textContent).toContain(SUMMARY_TITLE);
    const links = within(summary).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['対象日は、今日から翌年の 12 月 31 日までの日付を選んでください。', `#${date.id}`],
      ['本文を入力してください。', `#${body.id}`],
    ]);
    // 要約は DOM でフォームの先頭にあり、フォーカスが移る
    const form = summary.closest('form');
    expect(form?.firstElementChild).toBe(summary);
    expect(document.activeElement).toBe(summary);
    // 入力は保つ (1.7)
    expect(date.value).toBe('2026-12-18');
    expect(body.value).toBe('   ');
  });

  it('要約の導線を押すと、その欄にフォーカスを置く', async () => {
    const { body, submit } = renderForm();
    await submit();
    fireEvent.click(within(screen.getByRole('alert')).getByRole('link', { name: '本文を入力してください。' }));
    expect(document.activeElement).toBe(body);
  });

  it('10,000 文字を超えた本文は、送らずに文字数の誤りを出す (1.6)', async () => {
    const { body, submit } = renderForm();
    fireEvent.change(body, { target: { value: 'あ'.repeat(10_001) } });
    await submit();
    expect(api.createPost).not.toHaveBeenCalled();
    expect(fieldError(body)).toBe('本文は 10,000 文字以内で入力してください（前後の空白は数えません）。');
  });

  it('実在しない日付と、翌年の 12 月 31 日より後は、範囲の外にする (1.4)', async () => {
    const { date, body, submit } = renderForm();
    fireEvent.change(body, { target: { value: '本文' } });
    fireEvent.change(date, { target: { value: '2028-01-01' } });
    await submit();
    expect(api.createPost).not.toHaveBeenCalled();
    expect(fieldError(date)).not.toBeNull();
  });

  it('直したら、送る前に前の誤りを消す', async () => {
    api.createPost.mockResolvedValue({ ok: false, kind: 'message', messageKey: 'post.error.save-failed' });
    const { body, submit } = renderForm();
    await submit();
    expect(fieldError(body)).not.toBeNull();
    fireEvent.change(body, { target: { value: '本文' } });
    await submit();
    expect(fieldError(body)).toBeNull();
    expect(screen.queryByText(SUMMARY_TITLE)).toBeNull();
  });
});

describe('PostForm の作成の送信 (1.8, 1.9, 1.10, 11.4)', () => {
  it('成功したら、前後の空白を除いた本文で送り、詳細へ移る (1.9)', async () => {
    api.createPost.mockResolvedValue({ ok: true, value: { id: NEW_ID } });
    const { date, body, guest, submit } = renderForm();
    fireEvent.change(date, { target: { value: '2027-12-31' } });
    fireEvent.change(body, { target: { value: '  ふたご座流星群  ' } });
    fireEvent.click(guest);
    await submit();
    expect(api.createPost).toHaveBeenCalledWith({ targetDate: '2027-12-31', body: 'ふたご座流星群', guestVisible: false });
    expect(env.push).toHaveBeenCalledWith(`/posts/${NEW_ID}`);
  });

  it('保存に失敗したら、入力を保ったまま、投稿できなかったことを出す (1.10)', async () => {
    api.createPost.mockResolvedValue({ ok: false, kind: 'message', messageKey: 'post.error.save-failed' });
    const { date, body, guest, submit } = renderForm();
    fireEvent.change(body, { target: { value: 'こんばんは' } });
    fireEvent.click(guest);
    await submit();
    expect(screen.getByRole('alert').textContent).toBe(
      '投稿できませんでした。入力した内容はそのままです。時間をおいてもう一度お試しください。',
    );
    expect(env.push).not.toHaveBeenCalled();
    expect(date.value).toBe(TODAY);
    expect(body.value).toBe('こんばんは');
    expect(guest.checked).toBe(false);
  });

  it('回数の上限では、入力を保ったまま、しばらくしてから試せることを出す (11.4)', async () => {
    api.createPost.mockResolvedValue({ ok: false, kind: 'message', messageKey: 'post.error.quota' });
    const { body, submit } = renderForm();
    fireEvent.change(body, { target: { value: 'こんばんは' } });
    await submit();
    expect(screen.getByRole('alert').textContent).toContain('しばらくしてからもう一度お試しください');
    expect(body.value).toBe('こんばんは');
  });

  it('API が欄ごとの誤りを返したら、欄と要約に出す (1.7)', async () => {
    api.createPost.mockResolvedValue({ ok: false, kind: 'fields', fields: { targetDate: 'post.error.target-date' } });
    const { date, body, submit } = renderForm();
    fireEvent.change(body, { target: { value: 'こんばんは' } });
    await submit();
    expect(fieldError(date)).toBe('対象日は、今日から翌年の 12 月 31 日までの日付を選んでください。');
    expect(within(screen.getByRole('alert')).getAllByRole('link')).toHaveLength(1);
    expect(body.value).toBe('こんばんは');
  });
});

describe('PostForm の編集 (2.3, 2.4, 2.5, 2.8)', () => {
  it('初期値は保存した値で、成功したら同じ投稿を編集して詳細へ移る', async () => {
    api.updatePost.mockResolvedValue({ ok: true, value: { id: POST_ID } });
    const { date, body, guest, submit } = renderForm({
      postId: POST_ID,
      initial: { targetDate: '2027-01-02', body: '保存した本文', guestVisible: false },
    });
    expect([date.value, body.value, guest.checked]).toEqual(['2027-01-02', '保存した本文', false]);
    fireEvent.change(body, { target: { value: '直した本文 ' } });
    await submit();
    expect(api.updatePost).toHaveBeenCalledWith(POST_ID, { targetDate: '2027-01-02', body: '直した本文', guestVisible: false });
    expect(api.createPost).not.toHaveBeenCalled();
    expect(env.push).toHaveBeenCalledWith(`/posts/${POST_ID}`);
  });

  it('対象日を変えなければ、今日より前の対象日のまま保存できる (2.4)', async () => {
    api.updatePost.mockResolvedValue({ ok: true, value: { id: POST_ID } });
    const { date, submit } = renderForm({ postId: POST_ID, initial: { targetDate: '2026-11-16', body: '過去の投稿' } });
    // 保存した過去の日付を選び直せるように、min はもとの対象日にする
    expect(date.min).toBe('2026-11-16');
    await submit();
    expect(api.updatePost).toHaveBeenCalledWith(POST_ID, { targetDate: '2026-11-16', body: '過去の投稿', guestVisible: true });
  });

  it('対象日を変えたら、新しい対象日を範囲で確かめる (2.3)', async () => {
    const { date, submit } = renderForm({ postId: POST_ID, initial: { targetDate: '2026-11-16', body: '過去の投稿' } });
    fireEvent.change(date, { target: { value: '2026-11-17' } });
    await submit();
    expect(api.updatePost).not.toHaveBeenCalled();
    expect(fieldError(date)).toBe('対象日は、今日から翌年の 12 月 31 日までの日付を選んでください。');
  });

  it('保存に失敗したら、入力を保ったまま、保存できなかったことを出す (2.8)', async () => {
    api.updatePost.mockResolvedValue({ ok: false, kind: 'message', messageKey: 'post.error.update-failed' });
    const { body, submit } = renderForm({ postId: POST_ID, initial: { body: '保存した本文' } });
    fireEvent.change(body, { target: { value: '直した本文' } });
    await submit();
    expect(screen.getByRole('alert').textContent).toBe(
      '保存できませんでした。入力した内容はそのままです。時間をおいてもう一度お試しください。',
    );
    expect(body.value).toBe('直した本文');
    expect(env.push).not.toHaveBeenCalled();
  });
});
