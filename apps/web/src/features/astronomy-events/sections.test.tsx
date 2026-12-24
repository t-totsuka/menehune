import { screen, within } from '@testing-library/react';
import { TOKYO_OBSERVER } from '@menehune/astro-core/contract';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventsData, LoadResult, RiseSetData } from './load';

// 置くための部品（design.md「置くための部品」）(7.1–7.6, 9.2, 11.1)。
// 読み込み（load.ts）を差し替えて、読み込みの結果ごとの表示を確かめる。言語は Cookie がないので ja
const seams = vi.hoisted(() => ({
  events: null as LoadResult<EventsData> | null,
  riseSet: null as LoadResult<RiseSetData> | null,
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock('./load', () => ({
  loadEvents: vi.fn(async () => seams.events),
  loadRiseSet: vi.fn(async () => seams.riseSet),
}));

const entry = await import('./index');
const { UpcomingEvents, RiseSetSection, DayEventsSection } = entry;
const { loadEvents, loadRiseSet } = await import('./load');
const { renderWithI18n } = await import('../../test/render');

const UNVERIFIED_TEXT = 'この期間には、国立天文台の資料で精度を確かめていない年が含まれます。時刻が数分以上ずれることがあります。';
const TOKYO_TEXT = '東京を基準にした時刻です。';

const fullMoon = { id: 'full-moon:moon:2027-02-20T23:24:00Z', kind: 'moon-phase', type: 'full-moon', at: '2027-02-20T23:24:00Z', date: '2027-02-21', bodies: ['moon'] } as const;
const station = { id: 'station-retrograde:mars:2027-02-21T05:00:00Z', kind: 'planet-station', type: 'station-retrograde', at: '2027-02-21T05:00:00Z', date: '2027-02-21', bodies: ['mars'] } as const;

function eventsOk(events: EventsData['events'], verified = true, from = '2027-02-21', to = '2027-02-21'): LoadResult<EventsData> {
  return { ok: true, data: { from, to, events, accuracy: { verified } } };
}

function riseSetOk(verified = true, sunSet: string | null = '2027-01-10T07:52:00Z'): LoadResult<RiseSetData> {
  return {
    ok: true,
    data: {
      date: '2027-01-10',
      timeZone: 'Asia/Tokyo',
      sun: { rise: '2027-01-09T21:51:00Z', set: sunSet, aboveHorizonAtStart: false },
      moon: { rise: '2027-01-09T23:19:00Z', set: null, aboveHorizonAtStart: false },
      accuracy: { verified },
    },
  };
}

const failed = (messageKey: 'error.fetch' | 'error.rate-limited' | 'error.server'): LoadResult<never> => ({ ok: false, messageKey });

/** Server の部品を待ってから、言語の Provider で包んで描画する */
async function renderServer(element: Promise<ReactElement | null>) {
  return renderWithI18n(<>{await element}</>);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // 日本時間 2027-02-21 09:00
  vi.setSystemTime(new Date('2027-02-21T00:00:00Z'));
  seams.events = null;
  seams.riseSet = null;
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(loadEvents).mockClear();
  vi.mocked(loadRiseSet).mockClear();
});

describe('入口（index.ts）', () => {
  it('3 つの置くための部品と、eventTitle、LoadError、080 が使う RiseSetTimes、loadRiseSet、AccuracyNote だけを書き出す', () => {
    expect(Object.keys(entry).sort()).toEqual(['AccuracyNote', 'DayEventsSection', 'LoadError', 'RiseSetSection', 'RiseSetTimes', 'UpcomingEvents', 'eventTitle', 'loadRiseSet']);
  });

  it('入口の eventTitle、LoadError、RiseSetTimes、loadRiseSet、AccuracyNote は、機能の中のものと同じ', async () => {
    expect(entry.eventTitle).toBe((await import('./event-text')).eventTitle);
    expect(entry.LoadError).toBe((await import('./LoadError')).LoadError);
    expect(entry.RiseSetTimes).toBe((await import('./RiseSetTimes')).RiseSetTimes);
    expect(entry.loadRiseSet).toBe(loadRiseSet);
    expect(entry.AccuracyNote).toBe((await import('./AccuracyNote')).AccuracyNote);
  });
});

describe('UpcomingEvents (7.1, 9.2, 11.1)', () => {
  it('日本時間の今日から 14 日後までを全種類で読み込み、閉じた絞り込みと一覧と件数を出す (7.1)', async () => {
    seams.events = eventsOk([fullMoon, station], true, '2027-02-21', '2027-03-07');
    await renderServer(UpcomingEvents({}));
    expect(loadEvents).toHaveBeenCalledWith({ from: '2027-02-21', to: '2027-03-07' });
    const details = document.querySelector('details');
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(screen.getByLabelText('開始日')).toHaveProperty('value', '2027-02-21');
    expect(screen.getByLabelText('終了日')).toHaveProperty('value', '2027-03-07');
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(screen.getByRole('status').textContent).toBe('2件の天文現象');
    // 今日を渡しているので、今日の現象に「今日」の印が付く
    expect(items[0]?.textContent).toMatch(/今日/u);
    expect(screen.queryByText(UNVERIFIED_TEXT)).toBeNull();
  });

  it('headingId を一覧の名前に使う', async () => {
    seams.events = eventsOk([fullMoon], true, '2027-02-21', '2027-03-07');
    await renderServer(UpcomingEvents({ headingId: 'top-events' }));
    expect(screen.getByRole('list').getAttribute('aria-labelledby')).toBe('top-events');
  });

  it('照合の範囲の外なら精度の注記を出す (9.2)', async () => {
    seams.events = eventsOk([fullMoon], false, '2027-02-21', '2027-03-07');
    await renderServer(UpcomingEvents({}));
    expect(screen.getByText(UNVERIFIED_TEXT)).toBeTruthy();
  });

  it('読み込みに失敗したら、部品の場所に警告を出す (11.1)', async () => {
    seams.events = failed('error.rate-limited');
    await renderServer(UpcomingEvents({}));
    expect(screen.getByRole('alert').textContent).toMatch(/時間をおいて/u);
    expect(screen.queryByRole('list')).toBeNull();
  });
});

describe('RiseSetSection (7.2–7.4, 9.2, 11.1)', () => {
  it('東京の地点で日付の出没を読み込み、4 行と東京を基準にする注記を出す (7.2, 7.4)', async () => {
    seams.riseSet = riseSetOk();
    await renderServer(RiseSetSection({ date: '2027-01-10' }));
    expect(loadRiseSet).toHaveBeenCalledWith({ date: '2027-01-10', observer: TOKYO_OBSERVER });
    expect(screen.getByText(TOKYO_TEXT)).toBeTruthy();
    const rows = document.querySelectorAll('dl > div');
    expect(rows).toHaveLength(4);
    expect(document.querySelector('[data-item="moonset"]')?.textContent).toMatch(/なし（この日は起こりません）/u);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByText(UNVERIFIED_TEXT)).toBeNull();
  });

  it('date を省くと日本時間の今日を読み込む', async () => {
    seams.riseSet = riseSetOk();
    await renderServer(RiseSetSection({}));
    expect(loadRiseSet).toHaveBeenCalledWith({ date: '2027-02-21', observer: TOKYO_OBSERVER });
  });

  it('chart を指定すると、時刻の行の前に 0〜24 時の図を出す (7.3)', async () => {
    seams.riseSet = riseSetOk();
    await renderServer(RiseSetSection({ date: '2027-01-10', chart: true }));
    const chart = screen.getByRole('img');
    expect(chart.getAttribute('aria-label')).toBeTruthy();
    const list = document.querySelector('dl');
    expect(list).not.toBeNull();
    expect(chart.compareDocumentPosition(list as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('照合の範囲の外なら精度の注記を出す (9.2)', async () => {
    seams.riseSet = riseSetOk(false);
    await renderServer(RiseSetSection({ date: '1800-01-10' }));
    expect(screen.getByText(UNVERIFIED_TEXT)).toBeTruthy();
    expect(screen.getByText(TOKYO_TEXT)).toBeTruthy();
  });

  it('読み込みに失敗したら、部品の場所に警告を出す (11.1)', async () => {
    seams.riseSet = failed('error.fetch');
    await renderServer(RiseSetSection({ date: '2027-01-10' }));
    expect(screen.getByRole('alert').textContent).toBeTruthy();
    expect(document.querySelector('dl')).toBeNull();
  });
});

describe('DayEventsSection (7.5, 7.6, 9.2, 11.1)', () => {
  it('その日 1 日を全種類で読み込み、現象を一覧にする (7.5)', async () => {
    seams.events = eventsOk([fullMoon, station]);
    await renderServer(DayEventsSection({ date: '2027-02-21' }));
    expect(loadEvents).toHaveBeenCalledWith({ from: '2027-02-21', to: '2027-02-21' });
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0] as HTMLElement).getByText('満月')).toBeTruthy();
    expect(screen.queryByText(UNVERIFIED_TEXT)).toBeNull();
  });

  it('0 件なら何も描かない (7.6)', async () => {
    seams.events = eventsOk([]);
    expect(await DayEventsSection({ date: '2027-02-21' })).toBeNull();
    const { container } = await renderServer(DayEventsSection({ date: '2027-02-21' }));
    expect(container.innerHTML).toBe('');
  });

  it('照合の範囲の外で 1 件以上なら精度の注記を出す (9.2)', async () => {
    seams.events = eventsOk([fullMoon], false, '1800-02-21', '1800-02-21');
    await renderServer(DayEventsSection({ date: '1800-02-21' }));
    expect(screen.getByText(UNVERIFIED_TEXT)).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('照合の範囲の外でも 0 件なら注記も含めて何も描かない (7.6, 9.2)', async () => {
    seams.events = eventsOk([], false, '1800-02-21', '1800-02-21');
    const { container } = await renderServer(DayEventsSection({ date: '1800-02-21' }));
    expect(container.innerHTML).toBe('');
  });

  it('読み込みに失敗したら、null ではなく部品の場所に警告を出す (11.1)', async () => {
    seams.events = failed('error.server');
    await renderServer(DayEventsSection({ date: '2027-02-21' }));
    expect(screen.getByRole('alert').textContent).toBeTruthy();
  });

  it('heading を省くと見出しを出さない（これまでの使い方）', async () => {
    seams.events = eventsOk([fullMoon]);
    await renderServer(DayEventsSection({ date: '2027-02-21' }));
    expect(screen.queryByRole('heading')).toBeNull();
  });
});

describe('DayEventsSection の heading (8.3)', () => {
  const heading = <h3>天文現象</h3>;
  const follows = (a: Node, b: Node): boolean => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  it('現象のある日は、見出しを一覧の前に出す', async () => {
    seams.events = eventsOk([fullMoon, station]);
    await renderServer(DayEventsSection({ date: '2027-02-21', heading }));
    const h3 = screen.getByRole('heading', { level: 3, name: '天文現象' });
    expect(follows(h3, screen.getByRole('list'))).toBe(true);
  });

  it('照合の範囲の外では、見出しを注記の前に出す (9.2)', async () => {
    seams.events = eventsOk([fullMoon], false, '1800-02-21', '1800-02-21');
    await renderServer(DayEventsSection({ date: '1800-02-21', heading }));
    const h3 = screen.getByRole('heading', { level: 3, name: '天文現象' });
    expect(follows(h3, screen.getByText(UNVERIFIED_TEXT))).toBe(true);
  });

  it('現象のない日は、見出しごと何も出さない (8.3)', async () => {
    seams.events = eventsOk([]);
    expect(await DayEventsSection({ date: '2027-02-21', heading })).toBeNull();
    const { container } = await renderServer(DayEventsSection({ date: '2027-02-21', heading }));
    expect(container.innerHTML).toBe('');
  });

  it('読み込みに失敗したときも、見出しを警告の前に出す (11.1)', async () => {
    seams.events = failed('error.server');
    await renderServer(DayEventsSection({ date: '2027-02-21', heading }));
    const h3 = screen.getByRole('heading', { level: 3, name: '天文現象' });
    expect(follows(h3, screen.getByRole('alert'))).toBe(true);
  });
});
