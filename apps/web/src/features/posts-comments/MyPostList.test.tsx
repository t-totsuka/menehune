import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import type { Loaded, Page } from '../../components/pager/types';
import type { MyPostSummary } from './client-api';

// 2 ページ目からの読み取り（ブラウザの API の呼び出し）を差し替える
const browser = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('./client-api', () => ({
  loadMyPostsPage: browser.load,
}));

const { MyPostList } = await import('./MyPostList');

/** n 件目の自分の投稿（新しい順） */
function postOf(n: number, overrides: Partial<MyPostSummary> = {}): MyPostSummary {
  return {
    id: `0b7e6d3c-1f2a-4b5c-8d9e-${String(n).padStart(12, '0')}`,
    targetDate: '2027-03-20',
    excerpt: `本文の冒頭 ${n}`,
    guestVisible: true,
    status: 'public',
    commentCount: 2,
    createdAt: '2027-02-20T03:00:00.000Z',
    place: null,
    ...overrides,
  };
}

function pageOf(items: MyPostSummary[], total = items.length, page = 1): Page<MyPostSummary> {
  return { items, total, page, pageSize: 30 };
}

/** total 件の一覧の page ページ目 */
function numberedPage(page: number, total: number): Page<MyPostSummary> {
  const from = (page - 1) * 30 + 1;
  const to = Math.min(total, page * 30);
  const items = from > to ? [] : Array.from({ length: to - from + 1 }, (_, i) => postOf(from + i));
  return pageOf(items, total, page);
}

const ok = (data: Page<MyPostSummary>): Loaded<Page<MyPostSummary>> => ({ ok: true, data });

function renderList(result: Loaded<Page<MyPostSummary>>, locale: 'ja' | 'en' = 'ja') {
  return renderWithI18n(<MyPostList result={result} />, { locale });
}

const region = () => screen.getByRole('region', { name: '投稿の一覧' });
const items = () => within(screen.getByRole('list', { name: '自分の投稿の一覧' })).getAllByRole('listitem');

afterEach(() => {
  browser.load.mockReset();
});

describe('MyPostList (9.2–9.11)', () => {
  it('見出し「投稿の一覧」（フォーカスを受けられる）の区画に、新しく投稿する導線と、受け取った順の一覧を出す (9.2)', () => {
    renderList(ok(pageOf([postOf(1), postOf(2), postOf(3)])));
    const heading = within(region()).getByRole('heading', { level: 2, name: '投稿の一覧' });
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(within(region()).getByRole('link', { name: '新しく投稿する' }).getAttribute('href')).toBe('/posts/new');
    expect(items().map((item) => within(item).getByText(/^本文の冒頭/).textContent)).toEqual(['本文の冒頭 1', '本文の冒頭 2', '本文の冒頭 3']);
  });

  it('投稿ごとに、対象日（詳細への導線）と本文の冒頭を出す (9.5)', () => {
    renderList(ok(pageOf([postOf(1)])));
    const [item] = items();
    const link = within(item!).getByRole('link', { name: '2027年3月20日(土)' });
    expect(link.getAttribute('href')).toBe(`/posts/${postOf(1).id}`);
    expect(within(item!).getByText('本文の冒頭 1')).toBeTruthy();
  });

  it('位置のある投稿には地点ではなく地名を 1 行で出し、位置のない投稿には地名の行を出さない (9.1, 9.2, 9.3)', () => {
    const place = { country: { code: 'JP', ja: '日本', en: 'Japan' }, prefecture: { code: '20', ja: '長野県' }, municipality: '南牧村' };
    renderList(ok(pageOf([postOf(1, { place }), postOf(2)])));
    const [located, plain] = items();
    expect(within(located!).getByText('長野県 南牧村')).toBeTruthy();
    expect(within(plain!).queryByText('長野県 南牧村')).toBeNull();
    expect(within(plain!).getByRole('article').querySelectorAll(':scope > div > p')).toHaveLength(3);
  });

  it('公開範囲を、読み上げ用の名前と説明の付いたアイコンで示す (9.6)', () => {
    renderList(ok(pageOf([postOf(1, { guestVisible: true }), postOf(2, { guestVisible: false, status: 'members-only' })])));
    const [guests, members] = items();
    const globe = within(guests!).getByRole('img', { name: '公開範囲：ログインしていない人にも公開' });
    expect(globe.getAttribute('title')).toBe('公開範囲：ログインしていない人にも公開');
    expect(globe.getAttribute('data-visibility')).toBe('guests');
    const lock = within(members!).getByRole('img', { name: '公開範囲：ログインしたユーザのみ' });
    expect(lock.getAttribute('data-visibility')).toBe('members');
  });

  it('公開中と会員だけは、記号と、説明と読み上げ用の文字で示す (9.5, 9.6)', () => {
    renderList(ok(pageOf([postOf(1, { status: 'public' }), postOf(2, { status: 'members-only', guestVisible: false })])));
    const [pub, members] = items();
    const pubStatus = within(pub!).getByTitle('状態：公開中');
    expect(pubStatus.getAttribute('data-status')).toBe('public');
    expect(within(pubStatus).getByText('●').getAttribute('aria-hidden')).toBe('true');
    expect(within(pubStatus).getByText('状態：公開中').className).toContain('visually-hidden');
    const membersStatus = within(members!).getByTitle('状態：ログインユーザのみ');
    expect(membersStatus.getAttribute('data-status')).toBe('members-only');
    expect(within(membersStatus).getByText('◆').getAttribute('aria-hidden')).toBe('true');
  });

  it('一時非表示と削除済みは、アイコンにせず、見える文字で示す (9.7)', () => {
    renderList(ok(pageOf([postOf(1, { status: 'hidden' }), postOf(2, { status: 'deleted', excerpt: null, commentCount: null })])));
    const [hidden, deleted] = items();
    const hiddenText = within(hidden!).getByText('一時非表示');
    expect(hiddenText.className).not.toContain('visually-hidden');
    expect(hiddenText.closest('[data-status]')?.getAttribute('data-status')).toBe('hidden');
    const deletedText = within(deleted!).getByText('削除済み');
    expect(deletedText.className).not.toContain('visually-hidden');
    expect(deletedText.closest('[data-status]')?.getAttribute('data-status')).toBe('deleted');
  });

  it('コメントの件数を、0 件と 1 件も出す (9.8)', () => {
    renderList(ok(pageOf([postOf(1, { commentCount: 0 }), postOf(2, { commentCount: 1 }), postOf(3, { commentCount: 12 })])));
    const [zero, one, many] = items();
    expect(within(zero!).getByText('コメント 0 件')).toBeTruthy();
    expect(within(one!).getByText('コメント 1 件')).toBeTruthy();
    expect(within(many!).getByText('コメント 12 件')).toBeTruthy();
  });

  it('英語では、1 件と複数の件数を書き分ける (9.8)', () => {
    renderList(ok(pageOf([postOf(1, { commentCount: 0 }), postOf(2, { commentCount: 1 })])), 'en');
    const list = within(screen.getByRole('list', { name: 'Your posts' })).getAllByRole('listitem');
    expect(within(list[0]!).getByText('0 comments')).toBeTruthy();
    expect(within(list[1]!).getByText('1 comment')).toBeTruthy();
  });

  it('削除済みでない投稿（一時非表示を含む）に、対象日の入った名前の編集の導線を出す (2.1, 9.5)', () => {
    renderList(ok(pageOf([postOf(1), postOf(2, { status: 'hidden' })])));
    const [visible, hidden] = items();
    const edit = within(visible!).getByRole('link', { name: '2027年3月20日(土)の投稿を編集' });
    expect(edit.textContent).toBe('編集');
    expect(edit.getAttribute('href')).toBe(`/posts/${postOf(1).id}/edit`);
    expect(within(hidden!).getByRole('link', { name: '2027年3月20日(土)の投稿を編集' }).getAttribute('href')).toBe(
      `/posts/${postOf(2).id}/edit`,
    );
  });

  it('削除済みの投稿には、コメントの件数と編集の導線を出さない (9.9)', () => {
    renderList(ok(pageOf([postOf(1, { status: 'deleted', excerpt: null, commentCount: null })])));
    const [deleted] = items();
    expect(within(deleted!).queryByText(/コメント/)).toBeNull();
    expect(within(deleted!).queryByRole('link', { name: /編集/ })).toBeNull();
    expect(within(deleted!).queryByText(/本文の冒頭/)).toBeNull();
  });

  it('一覧の上に、閉じた凡例（アイコンと記号の見方）を置く (9.6, 9.7)', () => {
    renderList(ok(pageOf([postOf(1)])));
    const summary = within(region()).getByText('アイコンの見方');
    const details = summary.closest('details');
    expect(details).not.toBeNull();
    expect(details!.open).toBe(false);
    // 凡例は一覧より前にある
    expect(details!.compareDocumentPosition(screen.getByRole('list', { name: '自分の投稿の一覧' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const legend = within(details!);
    expect(legend.getByText('公開範囲：ログインしていない人にも公開')).toBeTruthy();
    expect(legend.getByText('公開範囲：ログインしたユーザのみ')).toBeTruthy();
    expect(legend.getByText('公開中')).toBeTruthy();
    expect(legend.getByText('ログインユーザのみ')).toBeTruthy();
    expect(legend.getByText('一時非表示と削除済みは、アイコンにせず文字で示します。')).toBeTruthy();
    // 横に同じ説明があるので、凡例のアイコンは読み上げから外す
    expect(legend.queryAllByRole('img')).toEqual([]);
  });

  it('自分の投稿がなければ、まだ投稿していないことと、投稿の作成の画面への導線を出す (9.10)', () => {
    renderList(ok(pageOf([])));
    expect(within(region()).getByText('まだ投稿していません。')).toBeTruthy();
    expect(within(region()).getByRole('link', { name: '新しく投稿する' }).getAttribute('href')).toBe('/posts/new');
    expect(within(region()).queryByRole('list')).toBeNull();
    expect(within(region()).queryByText('アイコンの見方')).toBeNull();
    expect(within(region()).queryByRole('navigation')).toBeNull();
  });

  it('取得できなければ、一覧の位置に取得できなかったことを出す (9.11)', () => {
    renderList({ ok: false, messageKey: 'post.error.list-fetch' });
    expect(within(region()).getByRole('alert').textContent).toBe('投稿の一覧を取得できませんでした。時間をおいてもう一度お試しください。');
    expect(within(region()).getByRole('heading', { level: 2, name: '投稿の一覧' })).toBeTruthy();
    expect(within(region()).queryByRole('list')).toBeNull();
  });

  it('30 件以下ならページ送りを出さない (9.3)', () => {
    renderList(ok(numberedPage(1, 30)));
    expect(within(region()).queryByRole('navigation')).toBeNull();
  });

  it('31 件以上ならページ送りを出し、2 ページ目をブラウザで読んで、見出しにフォーカスを移す (9.3, 9.4)', async () => {
    browser.load.mockResolvedValue(ok(numberedPage(2, 31)));
    renderList(ok(numberedPage(1, 31)));
    const nav = within(region()).getByRole('navigation', { name: '投稿の一覧のページ' });
    fireEvent.click(within(nav).getByRole('button', { name: '次へ' }));
    await waitFor(() => expect(items().map((item) => within(item).getByText(/^本文の冒頭/).textContent)).toEqual(['本文の冒頭 31']));
    expect(browser.load).toHaveBeenCalledWith(2);
    await waitFor(() => expect(document.activeElement).toBe(within(region()).getByRole('heading', { level: 2, name: '投稿の一覧' })));
  });

  it('2 ページ目を読めなければ、一覧の位置に取得の失敗を出し、いまのページを残す (9.11)', async () => {
    browser.load.mockResolvedValue({ ok: false, messageKey: 'error.fetch' });
    renderList(ok(numberedPage(1, 31)));
    fireEvent.click(within(region()).getByRole('button', { name: '次へ' }));
    await waitFor(() => expect(within(region()).getByRole('alert').textContent).toBe('投稿の一覧を取得できませんでした。時間をおいてもう一度お試しください。'));
    expect(items()).toHaveLength(30);
  });

  it('モック集の「固定のサンプルです」の注記を出さない (9.13)', () => {
    renderList(ok(pageOf([postOf(1)])));
    expect(screen.queryByText(/固定のサンプル/)).toBeNull();
  });
});
