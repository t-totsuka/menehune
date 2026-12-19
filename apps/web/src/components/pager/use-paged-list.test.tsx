import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { Pager } from './Pager';
import type { Loaded, Page } from './types';
import { usePagedList } from './use-paged-list';

const SIZE = 30;

/** total 件の一覧の page ページ目。項目は「{prefix}-{通し番号}」 */
function pageOf(page: number, total: number, prefix = 'item'): Page<string> {
  const from = (page - 1) * SIZE + 1;
  const to = Math.min(total, page * SIZE);
  const items = from > to ? [] : Array.from({ length: to - from + 1 }, (_, i) => `${prefix}-${from + i}`);
  return { items, total, page, pageSize: SIZE };
}

const ok = (data: Page<string>): Loaded<Page<string>> => ({ ok: true, data });

type Load = (page: number) => Promise<Loaded<Page<string>>>;

function List({ initial, load }: { initial: Page<string>; load: Load }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const list = usePagedList({ initial, load, headingRef });
  return (
    <section>
      <h2 ref={headingRef} tabIndex={-1}>
        投稿
      </h2>
      <p data-testid="status">{list.status}</p>
      {list.status === 'error' ? <p role="alert">読み込めませんでした</p> : null}
      <ul aria-label="項目">
        {list.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <Pager page={list.page} total={list.total} pageSize={SIZE} onChange={list.goTo} label="投稿の一覧のページ" />
    </section>
  );
}

const itemTexts = () => screen.getAllByRole('listitem').map((li) => li.textContent).filter((text) => !/^\d|前へ|次へ/.test(text ?? ''));
const heading = () => screen.getByRole('heading', { name: '投稿' });
const range = () => screen.queryByText(/件目/)?.textContent ?? null;

/** あとから解決できる Promise */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('usePagedList (6.3, 9.3, 9.4, 10.13)', () => {
  it('1 ページ目はサーバの描画の値を使い、読みに行かない', () => {
    const load = vi.fn<Load>();
    renderWithI18n(<List initial={pageOf(1, 75)} load={load} />);
    expect(itemTexts()[0]).toBe('item-1');
    expect(itemTexts()).toHaveLength(30);
    expect(range()).toBe('1〜30件目 / 全75件');
    expect(screen.getByTestId('status').textContent).toBe('idle');
    expect(load).not.toHaveBeenCalled();
  });

  it('30 件以下ならページ送りを出さない', () => {
    renderWithI18n(<List initial={pageOf(1, 30)} load={vi.fn<Load>()} />);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(itemTexts()).toHaveLength(30);
  });

  it('2 ページ目からはブラウザで読み、見出しにフォーカスを移す。URL は変えない', async () => {
    const href = window.location.href;
    const load = vi.fn<Load>(async (page) => ok(pageOf(page, 75)));
    renderWithI18n(<List initial={pageOf(1, 75)} load={load} />);
    fireEvent.click(screen.getByRole('button', { name: '2 ページ目' }));
    expect(screen.getByTestId('status').textContent).toBe('loading');
    await waitFor(() => expect(itemTexts()[0]).toBe('item-31'));
    expect(load).toHaveBeenCalledWith(2);
    expect(range()).toBe('31〜60件目 / 全75件');
    expect(screen.getByRole('button', { name: '2 ページ目' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId('status').textContent).toBe('idle');
    await waitFor(() => expect(document.activeElement).toBe(heading()));
    expect(window.location.href).toBe(href);

    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    await waitFor(() => expect(itemTexts()[0]).toBe('item-61'));
    expect(itemTexts()).toHaveLength(15);
  });

  it('1 ページ目に戻るときは、サーバの描画の値を使う', async () => {
    const load = vi.fn<Load>(async (page) => ok(pageOf(page, 75)));
    renderWithI18n(<List initial={pageOf(1, 75)} load={load} />);
    fireEvent.click(screen.getByRole('button', { name: '2 ページ目' }));
    await waitFor(() => expect(itemTexts()[0]).toBe('item-31'));
    heading().blur();
    fireEvent.click(screen.getByRole('button', { name: '前へ' }));
    await waitFor(() => expect(itemTexts()[0]).toBe('item-1'));
    expect(load).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(heading());
  });

  it('読み込みに失敗したら失敗の状態にし、いまのページと項目を残す', async () => {
    const load = vi.fn<Load>(async () => ({ ok: false, messageKey: 'error.fetch' }));
    renderWithI18n(<List initial={pageOf(1, 75)} load={load} />);
    fireEvent.click(screen.getByRole('button', { name: '2 ページ目' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByTestId('status').textContent).toBe('error');
    expect(itemTexts()[0]).toBe('item-1');
    expect(screen.getByRole('button', { name: '1 ページ目' }).getAttribute('aria-current')).toBe('page');

    // もう一度押せば読み直せる
    load.mockImplementation(async (page) => ok(pageOf(page, 75)));
    fireEvent.click(screen.getByRole('button', { name: '2 ページ目' }));
    await waitFor(() => expect(itemTexts()[0]).toBe('item-31'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('読み込みが例外を投げても失敗の状態にする', async () => {
    const load = vi.fn<Load>(async () => {
      throw new Error('network');
    });
    renderWithI18n(<List initial={pageOf(1, 75)} load={load} />);
    fireEvent.click(screen.getByRole('button', { name: '3 ページ目' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('あとから押したページの結果だけを使う（先の要求が遅れて返っても捨てる）', async () => {
    const first = deferred<Loaded<Page<string>>>();
    const second = deferred<Loaded<Page<string>>>();
    const load = vi.fn<Load>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    renderWithI18n(<List initial={pageOf(1, 75)} load={load} />);
    fireEvent.click(screen.getByRole('button', { name: '2 ページ目' }));
    fireEvent.click(screen.getByRole('button', { name: '3 ページ目' }));
    await act(async () => second.resolve(ok(pageOf(3, 75))));
    await act(async () => first.resolve(ok(pageOf(2, 75))));
    expect(itemTexts()[0]).toBe('item-61');
    expect(screen.getByRole('button', { name: '3 ページ目' }).getAttribute('aria-current')).toBe('page');
  });

  describe('サーバの描画の値が変わったとき（refresh のあと）', () => {
    it('1 ページ目なら、新しい値をそのまま使う', () => {
      const load = vi.fn<Load>();
      const { rerender } = renderWithI18n(<List initial={pageOf(1, 75)} load={load} />);
      rerender(<List initial={pageOf(1, 74, 'new')} load={load} />);
      expect(itemTexts()[0]).toBe('new-1');
      expect(range()).toBe('1〜30件目 / 全74件');
      expect(load).not.toHaveBeenCalled();
    });

    it('2 ページ目なら、そのページを読み直す。フォーカスは動かさない', async () => {
      const load = vi.fn<Load>(async (page) => ok(pageOf(page, 75)));
      const { rerender } = renderWithI18n(<List initial={pageOf(1, 75)} load={load} />);
      fireEvent.click(screen.getByRole('button', { name: '2 ページ目' }));
      await waitFor(() => expect(itemTexts()[0]).toBe('item-31'));
      await waitFor(() => expect(document.activeElement).toBe(heading()));
      heading().blur();

      load.mockImplementation(async (page) => ok(pageOf(page, 75, 'new')));
      rerender(<List initial={pageOf(1, 75, 'new')} load={load} />);
      await waitFor(() => expect(itemTexts()[0]).toBe('new-31'));
      expect(load).toHaveBeenLastCalledWith(2);
      expect(load).toHaveBeenCalledTimes(2);
      expect(document.activeElement).not.toBe(heading());
    });

    it('件数が減って範囲を超えたら、最後のページに移る', async () => {
      const load = vi.fn<Load>(async (page) => ok(pageOf(page, 75)));
      const { rerender } = renderWithI18n(<List initial={pageOf(1, 75)} load={load} />);
      fireEvent.click(screen.getByRole('button', { name: '3 ページ目' }));
      await waitFor(() => expect(itemTexts()[0]).toBe('item-61'));

      load.mockImplementation(async (page) => ok(pageOf(page, 45, 'new')));
      rerender(<List initial={pageOf(1, 45, 'new')} load={load} />);
      await waitFor(() => expect(itemTexts()[0]).toBe('new-31'));
      expect(range()).toBe('31〜45件目 / 全45件');
      expect(screen.getByRole('button', { name: '2 ページ目' }).getAttribute('aria-current')).toBe('page');
      // 新しい件数で最後のページを決めて読む（範囲の外の 3 ページ目は読まない）
      expect(load.mock.calls).toEqual([[3], [2]]);
    });

    it('読み直した結果で範囲を超えたと分かったら、最後のページを読み直す', async () => {
      const load = vi.fn<Load>(async (page) => ok(pageOf(page, 75)));
      const { rerender } = renderWithI18n(<List initial={pageOf(1, 75)} load={load} />);
      fireEvent.click(screen.getByRole('button', { name: '3 ページ目' }));
      await waitFor(() => expect(itemTexts()[0]).toBe('item-61'));

      // サーバの描画の時点では 75 件でも、読み直したときには 45 件に減っている
      load.mockImplementation(async (page) => ok(pageOf(page, 45, 'new')));
      rerender(<List initial={pageOf(1, 75, 'new')} load={load} />);
      await waitFor(() => expect(itemTexts()[0]).toBe('new-31'));
      expect(load).toHaveBeenLastCalledWith(2);
      expect(range()).toBe('31〜45件目 / 全45件');
    });

    it('1 ページに収まるまで減ったら、1 ページ目の新しい値を使い、ページ送りを消す', async () => {
      const load = vi.fn<Load>(async (page) => ok(pageOf(page, 75)));
      const { rerender } = renderWithI18n(<List initial={pageOf(1, 75)} load={load} />);
      fireEvent.click(screen.getByRole('button', { name: '2 ページ目' }));
      await waitFor(() => expect(itemTexts()[0]).toBe('item-31'));

      rerender(<List initial={pageOf(1, 20, 'new')} load={load} />);
      await waitFor(() => expect(itemTexts()[0]).toBe('new-1'));
      expect(itemTexts()).toHaveLength(20);
      expect(screen.queryByRole('navigation')).toBeNull();
      expect(load).toHaveBeenCalledTimes(1);
    });
  });
});
