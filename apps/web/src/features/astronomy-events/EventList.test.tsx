import { ASTRO_EVENT_KINDS } from '@menehune/astro-core/contract';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { EventList, type EventListProps } from './EventList';
import type { EventItemSource } from './EventItem';
import type { EventsData, LoadResult } from './load';

const opposition: EventItemSource = {
  id: 'opposition:jupiter:2027-02-11T03:25:00Z',
  kind: 'planet-opposition',
  type: 'opposition',
  at: '2027-02-11T03:25:00Z',
  date: '2027-02-11',
  bodies: ['jupiter'],
};

const fullMoon: EventItemSource = {
  id: 'full-moon:moon:2027-02-20T23:24:00Z',
  kind: 'moon-phase',
  type: 'full-moon',
  at: '2027-02-20T23:24:00Z',
  date: '2027-02-21',
  bodies: ['moon'],
};

function eventsData(events: readonly EventItemSource[], verified = true, from = '2027-02-01', to = '2027-02-28'): EventsData {
  return { from, to, events: [...events], accuracy: { verified } } as EventsData;
}

const ok = (data: EventsData): LoadResult<EventsData> => ({ ok: true, data });

function renderList(props: Partial<EventListProps> = {}, locale: 'ja' | 'en' = 'ja') {
  return renderWithI18n(
    <EventList
      initial={ok(eventsData([opposition, fullMoon]))}
      initialFrom="2027-02-01"
      initialTo="2027-02-28"
      today="2027-02-05"
      filters="open"
      {...props}
    />,
    { locale },
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** 送った要求の URL のクエリ */
function queryOf(call: unknown[]): URLSearchParams {
  const input = call[0];
  const url = input instanceof Request ? input.url : String(input);
  return new URL(url).searchParams;
}

const count = (): string => screen.getByRole('status').textContent ?? '';
const fromInput = (): HTMLInputElement => screen.getByLabelText('開始日');
const toInput = (): HTMLInputElement => screen.getByLabelText('終了日');

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('EventList (6.1, 6.3, 6.4, 6.7, 9.2, 11.1–11.3)', () => {
  it('サーバで読み込んだ最初の結果を一覧にし、件数を読み上げられる状態（role="status"）で出す (6.1)', () => {
    renderList();
    const list = screen.getByRole('list');
    expect(list.tagName).toBe('OL');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0] as HTMLElement).getByText('木星が衝')).toBeTruthy();
    expect(count()).toBe('2件の天文現象');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('期間の 2 つの欄と、種類のすべてが選ばれた状態で始まる (6.1)', () => {
    renderList();
    expect(fromInput().value).toBe('2027-02-01');
    expect(toInput().value).toBe('2027-02-28');
    const kinds = screen.getByRole('group', { name: '現象の種類' });
    const boxes = within(kinds).getAllByRole('checkbox') as HTMLInputElement[];
    expect(boxes.map((b) => b.value)).toEqual([...ASTRO_EVENT_KINDS]);
    expect(boxes.every((b) => b.checked)).toBe(true);
    expect(screen.getByRole('group', { name: '期間' })).toBeTruthy();
  });

  it('種類を外すと、ページを読み込み直さずに窓口を呼び、一覧と件数を更新する (6.3)', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(eventsData([opposition])));
    renderList();
    fireEvent.click(screen.getByRole('checkbox', { name: '月の満ち欠け' }));
    await waitFor(() => expect(count()).toBe('1件の天文現象'));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const query = queryOf(fetchMock.mock.calls[0] as unknown[]);
    expect(query.get('from')).toBe('2027-02-01');
    expect(query.get('to')).toBe('2027-02-28');
    expect(query.get('kinds')?.split(',')).toEqual(ASTRO_EVENT_KINDS.filter((k) => k !== 'moon-phase'));
  });

  it('期間を変えると、その期間で窓口を呼ぶ（すべての種類なら kinds を送らない）(6.3)', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(eventsData([fullMoon], true, '2027-02-15', '2027-02-28')));
    renderList();
    fireEvent.change(fromInput(), { target: { value: '2027-02-15' } });
    await waitFor(() => expect(count()).toBe('1件の天文現象'));
    const query = queryOf(fetchMock.mock.calls[0] as unknown[]);
    expect(query.get('from')).toBe('2027-02-15');
    expect(query.has('kinds')).toBe(false);
  });

  it('366 日の期間は送らずに欄の下に案内を出し、入力に誤りの印を付ける。一覧と件数はそのまま (6.4)', () => {
    renderList();
    // 2027-02-01〜2028-02-01 は両端を含めて 366 日
    fireEvent.change(toInput(), { target: { value: '2028-02-01' } });
    expect(fetchMock).not.toHaveBeenCalled();
    const message = screen.getByText('期間は 1 年以内にしてください。');
    expect(toInput().getAttribute('aria-invalid')).toBe('true');
    expect(toInput().getAttribute('aria-describedby')).toBe(message.id);
    expect(fromInput().getAttribute('aria-invalid')).toBe('true');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('開始日が終了日より後なら送らずに案内を出し、直すと案内と印を消して送る (6.4)', async () => {
    renderList();
    fireEvent.change(fromInput(), { target: { value: '2027-03-01' } });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText('開始日は終了日より前の日付にしてください。')).toBeTruthy();
    expect(fromInput().getAttribute('aria-invalid')).toBe('true');

    fetchMock.mockResolvedValueOnce(jsonResponse(eventsData([], true, '2027-03-01', '2027-03-31')));
    fireEvent.change(toInput(), { target: { value: '2027-03-31' } });
    expect(screen.queryByText('開始日は終了日より前の日付にしてください。')).toBeNull();
    expect(fromInput().hasAttribute('aria-invalid')).toBe(false);
    expect(fromInput().hasAttribute('aria-describedby')).toBe(false);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it('日付の欄を空にすると、その欄の名前で入力を求める案内を出して送らない (6.4)', () => {
    renderList();
    fireEvent.change(toInput(), { target: { value: '' } });
    expect(fetchMock).not.toHaveBeenCalled();
    const message = screen.getByText('終了日を入力してください。');
    expect(toInput().getAttribute('aria-invalid')).toBe('true');
    expect(toInput().getAttribute('aria-describedby')).toBe(message.id);
    expect(fromInput().hasAttribute('aria-invalid')).toBe(false);
  });

  it('当てはまる現象がなければ、一覧の代わりにその旨を出す (6.7)', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(eventsData([])));
    renderList();
    fireEvent.click(screen.getByRole('checkbox', { name: '衝' }));
    await waitFor(() => expect(screen.getByText('この期間の天文現象はありません。')).toBeTruthy());
    expect(screen.queryByRole('list')).toBeNull();
    expect(count()).toBe('0件の天文現象');
  });

  it('最初の結果が 0 件でも、その旨を出す (6.7)', () => {
    renderList({ initial: ok(eventsData([])) });
    expect(screen.getByText('この期間の天文現象はありません。')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('種類をすべて外すと、窓口を呼ばずに空の表示にする (6.7)', () => {
    renderList();
    for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box);
    // 最後の 1 つを外すまでは送る（7 回）。すべて外したときは送らない
    expect(fetchMock).toHaveBeenCalledTimes(ASTRO_EVENT_KINDS.length - 1);
    expect(screen.getByText('この期間の天文現象はありません。')).toBeTruthy();
    expect(count()).toBe('0件の天文現象');
  });

  it.each([
    [429, { error: { code: 'rate_limited', messageKey: 'error.rate-limited', retryAfterSeconds: 30 } }, 'アクセスが集中しています。時間をおいてもう一度お試しください。'],
    [400, { error: { code: 'bad_request', messageKey: 'error.validation', fields: { to: 'error.validation' } } }, '入力内容に誤りがあります。各項目を確認してください。'],
    [500, { error: { code: 'internal', messageKey: 'error.server' } }, 'サーバでエラーが起きました。時間をおいてもう一度お試しください。'],
  ])('応答が %i なら、一覧の場所に表示中の言語の警告を出す (11.1–11.3)', async (status, body, text) => {
    fetchMock.mockResolvedValueOnce(jsonResponse(body, status));
    renderList();
    fireEvent.click(screen.getByRole('checkbox', { name: '衝' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(text));
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('英語の画面では、警告を英語で出す (11.2)', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: { code: 'rate_limited', messageKey: 'error.rate-limited' } }, 429));
    renderList({}, 'en');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Opposition' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/\w/u));
    expect(screen.getByRole('alert').textContent).not.toMatch(/[ぁ-ん]/u);
  });

  it('通信に失敗したら「取得できませんでした」の警告を出す (11.1)', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderList();
    fireEvent.click(screen.getByRole('checkbox', { name: '衝' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('データを取得できませんでした。時間をおいてもう一度お試しください。'));
  });

  it('最初の読み込みの失敗も警告として出す (11.1)', () => {
    renderList({ initial: { ok: false, messageKey: 'error.fetch' } });
    expect(screen.getByRole('alert').textContent).toBe('データを取得できませんでした。時間をおいてもう一度お試しください。');
    expect(screen.getAllByRole('checkbox').every((b) => (b as HTMLInputElement).checked)).toBe(true);
  });

  it('重なった要求は、最後のものだけを表示する（先に送った要求が後から返っても使わない）(6.3)', async () => {
    let resolveFirst: (res: Response) => void = () => undefined;
    let resolveSecond: (res: Response) => void = () => undefined;
    fetchMock
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveSecond = resolve; }));
    renderList();
    fireEvent.click(screen.getByRole('checkbox', { name: '月の満ち欠け' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '衝' }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // 前の要求は止める
    const firstInit = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(firstInit?.signal?.aborted).toBe(true);

    await act(async () => {
      resolveSecond(jsonResponse(eventsData([])));
    });
    await waitFor(() => expect(count()).toBe('0件の天文現象'));
    await act(async () => {
      resolveFirst(jsonResponse(eventsData([opposition, fullMoon, fullMoon])));
    });
    expect(count()).toBe('0件の天文現象');
    expect(screen.getByText('この期間の天文現象はありません。')).toBeTruthy();
  });

  it('範囲の外の期間（accuracy.verified が false）には精度の注記を出す (9.2)', async () => {
    renderList();
    expect(screen.queryByText(/精度を確かめていない/u)).toBeNull();
    fetchMock.mockResolvedValueOnce(jsonResponse(eventsData([opposition], false, '2100-02-01', '2100-02-28')));
    fireEvent.change(fromInput(), { target: { value: '2100-02-01' } });
    fireEvent.change(toInput(), { target: { value: '2100-02-28' } });
    await waitFor(() => expect(screen.getByText(/精度を確かめていない/u)).toBeTruthy());
  });

  it('最初の結果が範囲の外なら、はじめから注記を出す (9.2)', () => {
    renderList({ initial: ok(eventsData([opposition], false)) });
    expect(screen.getByText(/精度を確かめていない/u)).toBeTruthy();
  });

  it('filters="collapsed" では絞り込みを閉じた details の中に置き、summary で開ける (7.1)', () => {
    const { container } = renderList({ filters: 'collapsed' });
    const details = container.querySelector('details');
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    const summary = details?.querySelector('summary');
    expect(summary?.textContent).toBe('期間と種類で絞り込む');
    expect(details?.contains(fromInput())).toBe(true);
    expect(details?.contains(screen.getAllByRole('checkbox', { hidden: true })[0] as Node)).toBe(true);
  });

  it('filters="open" では details を使わない', () => {
    const { container } = renderList();
    expect(container.querySelector('details')).toBeNull();
  });

  it('headingId を渡すと、一覧の名前にその見出しを使う', () => {
    renderWithI18n(
      <>
        <h2 id="events-heading">天文現象</h2>
        <EventList
          initial={ok(eventsData([opposition]))}
          initialFrom="2027-02-01"
          initialTo="2027-02-28"
          today="2027-02-05"
          filters="open"
          headingId="events-heading"
        />
      </>,
    );
    expect(screen.getByRole('list', { name: '天文現象' })).toBeTruthy();
  });

  it('今日を渡して、行に過去の印と日数を出す (6.5, 6.6)', () => {
    renderList({ today: '2027-02-15' });
    const [first, second] = screen.getAllByRole('listitem') as [HTMLElement, HTMLElement];
    expect(within(first).getByText('過去')).toBeTruthy();
    expect(within(second).getByText('6日後')).toBeTruthy();
  });
});
