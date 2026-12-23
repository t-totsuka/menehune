import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PostDetail } from './client-api';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { renderWithI18n } = await import('../../test/render');
const { PostDetailView } = await import('./PostDetailView');

const ID = '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f';

const VISIBLE: Extract<PostDetail, { status: 'visible' }> = {
  status: 'visible',
  post: {
    id: ID,
    authorName: '星見の会員',
    targetDate: '2026-11-16',
    body: '今夜はしし座流星群を見に行きます\n<b>晴れますように</b>',
    guestVisible: true,
    createdAt: '2026-11-10T09:42:00.000Z',
    editedAt: null,
  },
  isAuthor: false,
  hiddenForOthers: false,
  comments: [],
  canComment: true,
  commentLimitReached: false,
  location: null,
};

function visible(over: Partial<typeof VISIBLE> = {}, post: Partial<typeof VISIBLE.post> = {}): PostDetail {
  return { ...VISIBLE, ...over, post: { ...VISIBLE.post, ...post } };
}

function renderView(detail: PostDetail, locale: 'ja' | 'en' = 'ja') {
  return renderWithI18n(<PostDetailView postId={ID} result={{ ok: true, data: detail }} />, { locale });
}

describe('PostDetailView の見られる投稿 (5.1, 5.2, 5.5, 5.6, 5.8)', () => {
  it('投稿者、対象日、投稿の日時（日本時間）、公開範囲の文字、本文を出す', () => {
    renderView(visible());
    const article = screen.getByRole('article', { name: '投稿の内容' });
    expect(within(article).getByText('投稿者')).toBeTruthy();
    expect(within(article).getByText('星見の会員')).toBeTruthy();
    const posted = within(article).getByText('2026年11月10日(火) 18:42');
    expect(posted.tagName).toBe('TIME');
    expect(posted.getAttribute('datetime')).toBe('2026-11-10T09:42:00.000Z');
    expect(within(article).getByText('公開範囲：ログインしていない人にも公開')).toBeTruthy();
    // 本文は文字のまま（HTML として解釈しない）、改行を保つ部品で描く
    expect(article.querySelector('b')).toBeNull();
    expect(article.textContent).toContain('今夜はしし座流星群を見に行きます\n<b>晴れますように</b>');
  });

  it('対象日から、その日の日の詳細へ移れる (5.2)', () => {
    renderView(visible());
    const link = screen.getByRole('link', { name: '2026年11月16日(月)' });
    expect(link.getAttribute('href')).toBe('/calendar/2026-11-16');
    expect(link.querySelector('time')?.getAttribute('datetime')).toBe('2026-11-16');
  });

  it('会員だけに公開の投稿は、その公開範囲の文字を出す (5.5)', () => {
    renderView(visible({}, { guestVisible: false }));
    expect(screen.getByText('公開範囲：ログインしたユーザのみ')).toBeTruthy();
  });

  it('編集した投稿は「編集済み」と編集した日時を出す。編集していなければ出さない (2.6, 5.6)', () => {
    const { unmount } = renderView(visible());
    expect(screen.queryByText('編集済み')).toBeNull();
    unmount();
    renderView(visible({}, { editedAt: '2026-11-11T15:05:00.000Z' }));
    expect(screen.getByText('編集済み')).toBeTruthy();
    const edited = screen.getByText('2026年11月12日(木) 00:05');
    expect(edited.getAttribute('datetime')).toBe('2026-11-11T15:05:00.000Z');
  });

  it('英語では英語の書式で、日本時間のまま出す (5.6)', () => {
    renderView(visible(), 'en');
    expect(screen.getByText('Tue, Nov 10, 2026, 18:42')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mon, Nov 16, 2026' })).toBeTruthy();
  });

  it('コメントの節の場所を、投稿の後に置く。中身は渡されたものを描く。モックの注記は出さない (5.8)', () => {
    renderWithI18n(<PostDetailView postId={ID} result={{ ok: true, data: visible() }} comments={<p>コメントの中身</p>} />);
    const section = screen.getByRole('region', { name: 'コメント' });
    expect(within(section).getByText('コメントの中身')).toBeTruthy();
    const article = screen.getByRole('article', { name: '投稿の内容' });
    expect(article.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.body.textContent).not.toContain('固定のサンプル');
  });

  it('投稿者でなければ、編集の導線と削除のボタンを出さない', () => {
    renderView(visible());
    expect(screen.queryByRole('link', { name: 'この投稿を編集する' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'この投稿を削除する' })).toBeNull();
  });

  it('投稿者には、編集の導線と削除のボタンを出す (2.1, 3.1)', () => {
    renderView(visible({ isAuthor: true }));
    expect(screen.getByRole('link', { name: 'この投稿を編集する' }).getAttribute('href')).toBe(`/posts/${ID}/edit`);
    expect(screen.getByRole('button', { name: 'この投稿を削除する' })).toBeTruthy();
  });

  it('一時非表示の自分の投稿は、本文と一緒に、ほかの人には表示されていないことを出す (13.2)', () => {
    renderView(visible({ isAuthor: true, hiddenForOthers: true }));
    expect(screen.getByText('あなたの投稿は、通報により一時的に非表示になっています。ほかの利用者には表示されていません。')).toBeTruthy();
    expect(screen.getByRole('article').textContent).toContain('今夜はしし座流星群を見に行きます');
    // 自分の一時非表示の投稿も編集と削除ができる (13.6)
    expect(screen.getByRole('button', { name: 'この投稿を削除する' })).toBeTruthy();
  });

  it('一時非表示でなければ、その表示を出さない', () => {
    renderView(visible({ isAuthor: true }));
    expect(screen.queryByText(/一時的に非表示/)).toBeNull();
  });
});

describe('PostDetailView の 2 つの列の下の領域（080 の 5.1、5.8）', () => {
  const after = <section aria-label="差し込みの節">場所と空のようす</section>;

  it('見られる投稿では、渡された中身を投稿とコメントの 2 つの列の外（下、全幅）に描く (5.1)', () => {
    renderWithI18n(<PostDetailView postId={ID} result={{ ok: true, data: visible() }} comments={<p>コメントの中身</p>} afterColumns={after} />);
    const slot = screen.getByRole('region', { name: '差し込みの節' });
    const article = screen.getByRole('article', { name: '投稿の内容' });
    const comments = screen.getByRole('region', { name: 'コメント' });
    // 2 つの列の入れ物の中には入れず、その後ろに置く
    const columns = article.parentElement;
    expect(columns?.contains(comments)).toBe(true);
    expect(columns?.contains(slot)).toBe(false);
    expect((columns!.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).toBe(true);
  });

  it('渡されなければ、何も足さない', () => {
    renderView(visible());
    expect(screen.queryByRole('region', { name: '差し込みの節' })).toBeNull();
  });

  it.each(['members-only', 'hidden', 'deleted'] as const)('%s の投稿では、渡されても描かない (5.8)', (status) => {
    renderWithI18n(<PostDetailView postId={ID} result={{ ok: true, data: { status } }} afterColumns={after} />);
    expect(screen.queryByText('場所と空のようす')).toBeNull();
  });
});

describe('PostDetailView の見られない投稿 (3.4, 4.3, 4.4, 13.1)', () => {
  it('会員だけに公開の投稿は、本文も投稿者も出さず、ログインの導線を出す。戻り先はこの詳細 (4.3, 4.4)', () => {
    renderView({ status: 'members-only' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('投稿の詳細');
    expect(screen.getByText('この投稿は、ログインしたユーザだけが見られる設定になっています。')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'ログインする' });
    expect(link.getAttribute('href')).toBe(`/login?next=${encodeURIComponent(`/posts/${ID}`)}`);
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.queryByRole('region', { name: 'コメント' })).toBeNull();
  });

  it('一時非表示の投稿は、その旨とトップへの導線を出し、投稿とコメントを出さない (13.1)', () => {
    renderView({ status: 'hidden' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('投稿の詳細');
    expect(screen.getByText('この投稿は、通報により一時的に非表示になっています。')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'トップに戻る' }).getAttribute('href')).toBe('/');
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.queryByRole('region', { name: 'コメント' })).toBeNull();
  });

  it('削除済みの投稿は、削除されたことを出し、投稿とコメントと投稿者の操作を出さない (3.4)', () => {
    renderView({ status: 'deleted' });
    expect(screen.getByText('この投稿は削除されました。')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'トップに戻る' })).toBeTruthy();
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.queryByRole('region', { name: 'コメント' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'この投稿を削除する' })).toBeNull();
  });

  it('読み取りに失敗したら、見出しと失敗の文言を出す', () => {
    renderWithI18n(<PostDetailView postId={ID} result={{ ok: false, messageKey: 'error.server' }} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('投稿の詳細');
    expect(screen.getByRole('alert').textContent).not.toBe('');
    expect(screen.queryByRole('article')).toBeNull();
  });
});
