'use client';
// 一覧のページ送りの状態（design.md「Pager と usePagedList」）(6.3, 9.3, 9.4, 10.13)。
// 1 ページ目はサーバの描画の値（initial）を使い、2 ページ目からはブラウザで load(page) を読む。
// 状態は部品の中だけに持ち、ページを URL に残さない（開き直すと 1 ページ目に戻る (9.4)）。
// ページを変えたら、見出しにフォーカスを移す。
// initial が変わったとき（router.refresh() のあと）は、いまのページを読み直す。1 ページ目なら新しい
// initial を使い、2 ページ目から先なら load(page) で読み直し、範囲を超えていれば最後のページに移る (10.13)
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { pageCount } from './Pager';
import type { Loaded, Page } from './types';

export interface PagedListState<T> {
  page: number;
  items: readonly T[];
  total: number;
  status: 'idle' | 'loading' | 'error';
}

interface Inner<T> {
  page: number;
  /** 2 ページ目から先の、読んだ値。1 ページ目では使わない（initial を使う） */
  data: Page<T> | null;
  status: PagedListState<T>['status'];
}

export function usePagedList<T>(options: {
  /** 1 ページ目（サーバの描画の値） */
  initial: Page<T>;
  /** 2 ページ目から */
  load: (page: number) => Promise<Loaded<Page<T>>>;
  /** ページを変えたらフォーカスを移す */
  headingRef: RefObject<HTMLHeadingElement | null>;
}): PagedListState<T> & { goTo(page: number): void } {
  const { initial, load, headingRef } = options;
  const [state, setState] = useState<Inner<T>>({ page: 1, data: null, status: 'idle' });
  // 最後に出した要求の番号。古い要求の結果は捨てる
  const seq = useRef(0);
  // 見たいページ（読み込み中なら、その行き先）。initial が変わったときに読み直すページ
  const wanted = useRef(1);
  // 利用者がページを変えたときだけ、表示のあとで見出しにフォーカスを移す
  const focusPending = useRef(false);
  // いま出しているページ（失敗したら、見たいページをここに戻す）
  const displayed = useRef(1);
  // 最新の load を使う（呼ぶ側が毎回新しい関数を渡しても、読み直しの判定を増やさない）
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  const display = useCallback((next: Inner<T>) => {
    displayed.current = next.page;
    setState(next);
  }, []);

  const fetchPage = useCallback(async (target: number, id: number): Promise<void> => {
    let result: Loaded<Page<T>>;
    try {
      result = await loadRef.current(target);
    } catch {
      result = { ok: false, messageKey: 'error.fetch' };
    }
    if (id !== seq.current) return;
    if (!result.ok) {
      focusPending.current = false;
      wanted.current = displayed.current;
      setState((s) => ({ ...s, status: 'error' }));
      return;
    }
    const count = pageCount(result.data.total, result.data.pageSize);
    if (target > count) {
      // 件数が減って範囲を超えた：最後のページに移る
      wanted.current = count;
      if (count === 1) display({ page: 1, data: null, status: 'idle' });
      else await fetchPage(count, id);
      return;
    }
    display({ page: target, data: result.data, status: 'idle' });
  }, [display]);

  const show = useCallback(
    (target: number) => {
      const id = ++seq.current;
      wanted.current = target;
      if (target <= 1) {
        display({ page: 1, data: null, status: 'idle' });
        return;
      }
      setState((s) => ({ ...s, status: 'loading' }));
      void fetchPage(target, id);
    },
    [display, fetchPage],
  );

  const goTo = useCallback(
    (target: number) => {
      focusPending.current = true;
      show(target);
    },
    [show],
  );

  // initial が変わったら、いまのページを読み直す（最初の描画では何もしない）
  const previousInitial = useRef(initial);
  useEffect(() => {
    if (previousInitial.current === initial) return;
    previousInitial.current = initial;
    show(Math.min(wanted.current, pageCount(initial.total, initial.pageSize)));
  }, [initial, show]);

  // 表示が変わったあとで、見出しにフォーカスを移す。描いた直後（同じ commit の中）で移すので、
  // 新しいページが見えた時点でフォーカスも移っている（あとから effect で移すと間が空く）
  useLayoutEffect(() => {
    if (!focusPending.current || state.status !== 'idle') return;
    focusPending.current = false;
    headingRef.current?.focus();
  }, [state, headingRef]);

  // 外したあとに返った結果は捨てる
  useEffect(
    () => () => {
      seq.current += 1;
    },
    [],
  );

  const shown = state.page === 1 || state.data === null ? initial : state.data;
  return { page: state.page, items: shown.items, total: shown.total, status: state.status, goTo };
}
