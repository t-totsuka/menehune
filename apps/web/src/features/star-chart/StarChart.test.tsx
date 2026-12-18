// 星図の部品（design.md「StarChart」）の単体テスト (1.2, 1.6, 2.2, 2.5, 3.5, 4.3, 4.4, 6.3, 11.3, 13.4, 14.1–14.3)。
// 全天図（SkyView）は受け取った値を属性に出す代わりの部品にし、API は fetch を差し替える
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import type { ChartConditions, ConditionField } from './conditions';
import type { LoadResult, SkyData } from './fetch-sky';
import { StarChart } from './StarChart';
import type { SkyViewProps } from './SkyView';

vi.mock('./SkyView', () => {
  const Stub = ({ sky, limit, placeLabel, dateTime }: SkyViewProps) => (
    <div data-testid="sky-view" data-at={sky.at} data-limit={String(limit)} data-place={placeLabel} data-datetime={dateTime} />
  );
  return { SkyView: Stub, default: Stub };
});

const TOKYO: ChartConditions = {
  at: '2026-11-16T20:00',
  latitude: 35.6895,
  longitude: 139.6917,
  place: { kind: 'preset', code: '13' },
  limit: 5,
};

function skyData(at: string, verified = true): SkyData {
  return {
    at,
    bodies: [{ id: 'moon', altitudeDeg: 20, azimuthDeg: 200 }],
    eqjToHor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    daytime: false,
    observer: { latitude: 35.6895, longitude: 139.6917 },
    accuracy: { verified },
  } as SkyData;
}

const INITIAL_SKY = skyData('2026-11-16T11:00:00Z');

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const errorBody = (code: string, messageKey: string) => ({ error: { code, messageKey } });

const fetchMock = vi.fn<typeof fetch>();

function lastRequest(): Request {
  const [input, init] = fetchMock.mock.lastCall as unknown as [RequestInfo | URL, RequestInit | undefined];
  return new Request(input, init);
}

function renderChart({ conditions = TOKYO, sky = { ok: true, data: INITIAL_SKY }, invalid = [] }: { conditions?: ChartConditions; sky?: LoadResult<SkyData>; invalid?: readonly ConditionField[] } = {}) {
  return renderWithI18n(<StarChart initial={{ conditions, sky, invalid }} />);
}

const urlParams = (): URLSearchParams => new URLSearchParams(window.location.search);
const skyView = (): Promise<HTMLElement> => screen.findByTestId('sky-view');
const dateTimeInput = (): HTMLInputElement => screen.getByLabelText('日時');
const submit = (): HTMLButtonElement => screen.getByRole('button', { name: 'この条件で描く' });

/** 日時を変えて確定する */
function commitDateTime(value: string): void {
  fireEvent.change(dateTimeInput(), { target: { value } });
  fireEvent.click(submit());
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  window.history.replaceState(null, '', '/star-chart');
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('StarChart (1.2, 1.6, 2.2, 2.5, 3.5, 4.3, 4.4, 6.3, 11.3, 13.4, 14.1–14.3)', () => {
  it('入力の区画と全天図の区画をこの順に並べ、全天図に条件と空を渡す (1.2)', async () => {
    renderChart();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['日時と地点', '全天図']);
    const view = await skyView();
    expect(view.getAttribute('data-at')).toBe(INITIAL_SKY.at);
    expect(view.getAttribute('data-limit')).toBe('5');
    expect(view.getAttribute('data-place')).toBe('東京都 新宿区（東京都庁）（北緯 35.69°、東経 139.69°）');
    expect(view.getAttribute('data-datetime')).toBe('2026年11月16日(月) 20:00');
  });

  it('開いたときに、初期の条件を URL に書き込む。ほかのパラメータは残す (1.6, 4.3)', () => {
    window.history.replaceState(null, '', '/star-chart?lang=en&at=bad');
    renderChart();
    expect(window.location.pathname).toBe('/star-chart');
    const params = urlParams();
    expect(params.get('lang')).toBe('en');
    expect(params.get('at')).toBe('2026-11-16T20:00');
    expect(params.get('lat')).toBe('35.6895');
    expect(params.get('lon')).toBe('139.6917');
    expect(params.get('mag')).toBe('5');
    expect(params.get('preset')).toBe('13');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('日時の確定で取り直し、取り直しの間は読み込み中を出し、成功してから空と URL を替える (2.2, 4.3, 13.4)', async () => {
    let respond: (response: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (respond = resolve)));
    renderChart();
    await skyView();
    commitDateTime('2026-11-17T21:30');

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const query = new URL(lastRequest().url).searchParams;
    expect(new URL(lastRequest().url).pathname).toBe('/api/astronomy/sky');
    expect(query.get('at')).toBe('2026-11-17T21:30');
    expect(query.get('lat')).toBe('35.6895');
    expect(query.get('lon')).toBe('139.6917');
    expect(screen.getByRole('status').textContent).toBe('星図を読み込んでいます…');
    expect(urlParams().get('at')).toBe('2026-11-16T20:00');

    await act(async () => respond(jsonResponse(skyData('2026-11-17T12:30:00Z'))));
    expect((await skyView()).getAttribute('data-at')).toBe('2026-11-17T12:30:00Z');
    expect(urlParams().get('at')).toBe('2026-11-17T21:30');
    expect(urlParams().get('preset')).toBe('13');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('プリセットの選択で地点を取り直し、成功後の URL に新しい地点を書く (3.5, 4.3)', async () => {
    fetchMock.mockResolvedValue(jsonResponse(skyData('2026-11-16T11:00:01Z')));
    renderChart();
    fireEvent.change(screen.getByLabelText('都道府県庁所在地'), { target: { value: '01' } });
    await waitFor(() => expect(urlParams().get('preset')).toBe('01'));
    const query = new URL(lastRequest().url).searchParams;
    expect(query.get('lat')).toBe('43.0642');
    expect(query.get('lon')).toBe('141.3469');
    expect(urlParams().get('lat')).toBe('43.0642');
    expect((await skyView()).getAttribute('data-place')).toBe('北海道 札幌市（北海道庁）（北緯 43.06°、東経 141.35°）');
  });

  it('限界等級だけの変更は取り直さず、すぐに全天図と URL を替える (6.3)', async () => {
    renderChart();
    await skyView();
    fireEvent.change(screen.getByLabelText('限界等級'), { target: { value: '6.5' } });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(urlParams().get('mag')).toBe('6.5');
    expect((await skyView()).getAttribute('data-limit')).toBe('6.5');
  });

  it('日時を入れてから限界等級を替えても、入れた日時は残り、確定で新しい日時を取りに行く (2.2, 6.3)', async () => {
    fetchMock.mockResolvedValue(jsonResponse(skyData('2026-11-17T12:30:00Z')));
    renderChart();
    await skyView();
    fireEvent.change(dateTimeInput(), { target: { value: '2026-11-17T21:30' } });
    fireEvent.change(screen.getByLabelText('限界等級'), { target: { value: '6.5' } });
    expect(dateTimeInput().value).toBe('2026-11-17T21:30');
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(submit());
    await waitFor(() => expect(urlParams().get('at')).toBe('2026-11-17T21:30'));
    expect(new URL(lastRequest().url).searchParams.get('at')).toBe('2026-11-17T21:30');
    expect(urlParams().get('mag')).toBe('6.5');
  });

  it('取り直しの途中に限界等級を替えても要求は止めず、成功後の URL に新しい日時と限界等級の両方を書く (6.3)', async () => {
    let signal: AbortSignal | undefined;
    let respond: (response: Response) => void = () => {};
    fetchMock.mockImplementation(
      (input, init) =>
        new Promise<Response>((resolve) => {
          signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
          respond = resolve;
        }),
    );
    renderChart();
    commitDateTime('2026-11-17T21:30');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText('限界等級'), { target: { value: '4' } });
    expect(signal?.aborted).toBe(false);
    expect(urlParams().get('mag')).toBe('4');
    expect(dateTimeInput().value).toBe('2026-11-17T21:30');

    await act(async () => respond(jsonResponse(skyData('2026-11-17T12:30:00Z'))));
    await waitFor(() => expect(urlParams().get('at')).toBe('2026-11-17T21:30'));
    expect(urlParams().get('mag')).toBe('4');
    const view = await skyView();
    expect(view.getAttribute('data-at')).toBe('2026-11-17T12:30:00Z');
    expect(view.getAttribute('data-limit')).toBe('4');
  });

  it('計算できない日時では、文言を出し、前の全天図と URL を残す (2.5, 14.2)', async () => {
    fetchMock.mockResolvedValue(jsonResponse(errorBody('bad_request', 'error.astro-not-computable'), 400));
    renderChart();
    await skyView();
    const before = window.location.search;
    commitDateTime('2026-11-17T21:30');
    expect((await screen.findByRole('alert')).textContent).toBe('この日付は計算できません。別の日付を選んでください。');
    expect(window.location.search).toBe(before);
    expect((await skyView()).getAttribute('data-at')).toBe(INITIAL_SKY.at);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('利用回数の制限（429）では案内を出し、入力は使えるまま。次の成功で案内が消える (14.3)', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(errorBody('rate_limited', 'error.rate-limited'), 429));
    renderChart();
    commitDateTime('2026-11-17T21:30');
    expect((await screen.findByRole('alert')).textContent).toBe('アクセスが集中しています。時間をおいてもう一度お試しください。');
    expect(submit().disabled).toBe(false);

    fetchMock.mockResolvedValueOnce(jsonResponse(skyData('2026-11-17T12:30:00Z')));
    commitDateTime('2026-11-17T21:30');
    await waitFor(() => expect(urlParams().get('at')).toBe('2026-11-17T21:30'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('取り直しの途中の新しい確定は、古い要求を止め、新しい結果だけを使う', async () => {
    const pending: { signal: AbortSignal | undefined; respond: (r: Response) => void }[] = [];
    fetchMock.mockImplementation(
      (input, init) =>
        new Promise<Response>((resolve) => {
          pending.push({ signal: init?.signal ?? (input instanceof Request ? input.signal : undefined), respond: resolve });
        }),
    );
    renderChart();
    commitDateTime('2026-11-17T21:30');
    commitDateTime('2026-11-18T22:00');
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(pending[0]?.signal?.aborted).toBe(true);
    expect(pending[1]?.signal?.aborted).toBe(false);

    await act(async () => pending[1]?.respond(jsonResponse(skyData('2026-11-18T13:00:00Z'))));
    await waitFor(() => expect(urlParams().get('at')).toBe('2026-11-18T22:00'));
    expect((await skyView()).getAttribute('data-at')).toBe('2026-11-18T13:00:00Z');
  });

  it('照合した範囲の外なら、全天図の近くに精度の注記を出す (11.3)', async () => {
    renderChart({ sky: { ok: true, data: skyData('2026-11-16T11:00:00Z', false) } });
    expect(screen.getByText('この年の天体の位置は、精度を確かめていません。')).toBeTruthy();
  });

  it('照合した範囲の中なら、精度の注記を出さない', () => {
    renderChart();
    expect(screen.queryByText('この年の天体の位置は、精度を確かめていません。')).toBeNull();
  });

  it('URL の値を使わなかった項目があれば、入力の区画の上に案内を出す (4.4)', () => {
    renderChart({ invalid: ['at', 'lat'] });
    const note = screen.getByText('URL の値の一部が正しくないため、初期の値で表示しています。');
    const conditionsHeading = screen.getByRole('heading', { name: '日時と地点' });
    expect(note.compareDocumentPosition(conditionsHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('URL の値がすべて正しければ、案内を出さない', () => {
    renderChart();
    expect(screen.queryByText('URL の値の一部が正しくないため、初期の値で表示しています。')).toBeNull();
  });

  it('初期の読み込みの失敗では全天図の代わりに警告を出し、入力は使えるまま。確定に成功すると全天図を出す (14.1)', async () => {
    renderChart({ sky: { ok: false, messageKey: 'error.fetch' } });
    expect(screen.getByRole('alert').textContent).toBe('データを取得できませんでした。時間をおいてもう一度お試しください。');
    expect(screen.queryByTestId('sky-view')).toBeNull();
    expect(submit().disabled).toBe(false);

    fetchMock.mockResolvedValue(jsonResponse(skyData('2026-11-17T12:30:00Z')));
    commitDateTime('2026-11-17T21:30');
    expect((await skyView()).getAttribute('data-at')).toBe('2026-11-17T12:30:00Z');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
