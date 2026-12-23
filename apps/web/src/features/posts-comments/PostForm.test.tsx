import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocationFieldValue, MapConfig } from '../post-location-weather';
import type { MutationResult, PostInput } from './client-api';

const env = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: env.push, refresh: env.refresh }) }));
const api = vi.hoisted(() => ({
  createPost: vi.fn<(input: PostInput) => Promise<MutationResult<{ id: string }>>>(),
  updatePost: vi.fn<(id: string, input: PostInput) => Promise<MutationResult<{ id: string }>>>(),
}));
vi.mock('./client-api', () => ({ createPost: api.createPost, updatePost: api.updatePost }));
// 位置の欄（080）の地図は jsdom で描けないので、地点を置くボタンだけの代わりの部品にする。地点の確かめの呼び出しも差し替える
const PICKED = { latitude: 35.9123, longitude: 138.4567 };
vi.mock('../post-location-weather/LeafletMap', () => ({
  LeafletMap: (props: { onPick: (point: typeof PICKED) => void }) => (
    <button type="button" onClick={() => props.onPick(PICKED)}>
      fake-pick
    </button>
  ),
}));
const preview = vi.hoisted(() => ({ previewLocation: vi.fn() }));
vi.mock('../post-location-weather/client-api', () => preview);

const { renderWithI18n } = await import('../../test/render');
const { PostForm } = await import('./PostForm');
const { initialLocationValue } = await import('../post-location-weather');

const TODAY = '2026-12-19';
const POST_ID = '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f';
const NEW_ID = '1c8f7e4d-2a3b-4c5d-9e0f-1a2b3c4d5e6f';

beforeEach(() => {
  env.push.mockReset();
  env.refresh.mockReset();
  api.createPost.mockReset();
  api.updatePost.mockReset();
  preview.previewLocation.mockReset();
  // 確かめは結果を返さないまま（地名の読み上げはこのテストの対象ではない）
  preview.previewLocation.mockReturnValue(new Promise(() => undefined));
});

const MAP_CONFIG: MapConfig = {
  tileUrl: 'https://tiles.example/{z}/{x}/{y}.png',
  attribution: '地理院タイル',
  attributionUrl: 'https://maps.gsi.go.jp/development/ichiran.html',
  maxZoom: 18,
  maxZoomAbroad: 8,
};

function renderForm(props: { postId?: string; initial?: Partial<PostInput>; location?: LocationFieldValue; locale?: 'ja' | 'en' } = {}) {
  const initial: PostInput = { targetDate: TODAY, body: '', guestVisible: true, ...props.initial };
  renderWithI18n(
    <PostForm
      {...(props.postId === undefined ? {} : { postId: props.postId })}
      initial={initial}
      initialLocation={props.location ?? initialLocationValue('municipality')}
      mapConfig={MAP_CONFIG}
      today={TODAY}
    />,
    { locale: props.locale ?? 'ja' },
  );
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
    renderWithI18n(
      <PostForm
        initial={{ targetDate: TODAY, body: '', guestVisible: true }}
        initialLocation={initialLocationValue('municipality')}
        mapConfig={MAP_CONFIG}
        today={TODAY}
      />,
      { locale: 'en' },
    );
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
    expect(api.createPost).toHaveBeenCalledWith({ targetDate: '2027-12-31', body: 'ふたご座流星群', guestVisible: false, location: null });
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
    expect(api.updatePost).toHaveBeenCalledWith(POST_ID, { targetDate: '2027-01-02', body: '直した本文', guestVisible: false, location: null });
    expect(api.createPost).not.toHaveBeenCalled();
    expect(env.push).toHaveBeenCalledWith(`/posts/${POST_ID}`);
  });

  it('対象日を変えなければ、今日より前の対象日のまま保存できる (2.4)', async () => {
    api.updatePost.mockResolvedValue({ ok: true, value: { id: POST_ID } });
    const { date, submit } = renderForm({ postId: POST_ID, initial: { targetDate: '2026-11-16', body: '過去の投稿' } });
    // 保存した過去の日付を選び直せるように、min はもとの対象日にする
    expect(date.min).toBe('2026-11-16');
    await submit();
    expect(api.updatePost).toHaveBeenCalledWith(POST_ID, { targetDate: '2026-11-16', body: '過去の投稿', guestVisible: true, location: null });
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

describe('PostForm の位置の欄（080 の 1.1、1.9、1.11、2.2、13.3）', () => {
  const locationBox = () => screen.getByRole('checkbox', { name: '投稿に位置情報を付ける' }) as HTMLInputElement;
  const POINT_REQUIRED = '地点を指定してください。地図をクリックするか、「現在地を使う」を押してください。';
  const FAR_FROM_LAND = '陸から遠すぎる地点です。陸の近くの地点を指定してください。';

  it('公開範囲の後に「投稿に位置情報を付ける」を置き、作成の初期値はオフで、オフのまま送ると位置なしで送る (1.1, 1.2)', async () => {
    api.createPost.mockResolvedValue({ ok: true, value: { id: NEW_ID } });
    const { guest, body, submit } = renderForm();
    const box = locationBox();
    expect(box.checked).toBe(false);
    expect((guest.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).toBe(true);
    fireEvent.change(body, { target: { value: 'こんばんは' } });
    await submit();
    expect(api.createPost).toHaveBeenCalledWith({ targetDate: TODAY, body: 'こんばんは', guestVisible: true, location: null });
  });

  it('オンで地点がないまま送ると、送らずに、位置の誤りを欄に結び付けて要約に並べる (1.9, 13.3)', async () => {
    const { body, submit } = renderForm();
    fireEvent.click(locationBox());
    fireEvent.change(body, { target: { value: '   ' } });
    await submit();
    expect(api.createPost).not.toHaveBeenCalled();
    expect(fieldError(locationBox())).toBe(POINT_REQUIRED);
    const links = within(screen.getByRole('alert')).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['本文を入力してください。', `#${body.id}`],
      [POINT_REQUIRED, `#${locationBox().id}`],
    ]);
  });

  it('要約の位置の導線を押すと、「投稿に位置情報を付ける」にフォーカスを置く', async () => {
    const { body, submit } = renderForm();
    fireEvent.click(locationBox());
    fireEvent.change(body, { target: { value: 'こんばんは' } });
    await submit();
    fireEvent.click(screen.getByRole('link', { name: POINT_REQUIRED }));
    expect(document.activeElement).toBe(locationBox());
  });

  it('地点を置いて送ると、地点と選んだ精度を位置として送る', async () => {
    api.createPost.mockResolvedValue({ ok: true, value: { id: NEW_ID } });
    const { body, submit } = renderForm({ location: initialLocationValue('prefecture') });
    fireEvent.click(locationBox());
    fireEvent.click(screen.getByRole('button', { name: 'fake-pick' }));
    fireEvent.change(body, { target: { value: 'こんばんは' } });
    await submit();
    expect(api.createPost).toHaveBeenCalledWith({
      targetDate: TODAY,
      body: 'こんばんは',
      guestVisible: true,
      location: { ...PICKED, precision: 'prefecture' },
    });
  });

  it('サーバの fields.location を、位置の欄の誤りと要約に写す (1.14, 13.3)', async () => {
    api.createPost.mockResolvedValue({ ok: false, kind: 'fields', fields: { location: 'location.error.far-from-land' } });
    const { body, submit } = renderForm();
    fireEvent.click(locationBox());
    fireEvent.click(screen.getByRole('button', { name: 'fake-pick' }));
    fireEvent.change(body, { target: { value: 'こんばんは' } });
    await submit();
    expect(fieldError(locationBox())).toBe(FAR_FROM_LAND);
    expect(screen.getByRole('link', { name: FAR_FROM_LAND }).getAttribute('href')).toBe(`#${locationBox().id}`);
    expect(env.push).not.toHaveBeenCalled();
  });

  it('編集では、保存した地点と精度をオンの初期値にし、そのまま送ると同じ位置を送る (1.11)', async () => {
    api.updatePost.mockResolvedValue({ ok: true, value: { id: POST_ID } });
    const saved = { latitude: 35.6812, longitude: 139.7671, precision: 'exact' } as const;
    const { submit } = renderForm({
      postId: POST_ID,
      initial: { targetDate: '2027-01-02', body: '保存した本文' },
      location: initialLocationValue('municipality', saved),
    });
    expect(locationBox().checked).toBe(true);
    await submit();
    expect(api.updatePost).toHaveBeenCalledWith(POST_ID, { targetDate: '2027-01-02', body: '保存した本文', guestVisible: true, location: saved });
  });
});
