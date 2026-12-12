import { formatDate } from '@menehune/i18n';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { aboveHorizonIntervals, RiseSetChart } from './RiseSetChart';
import type { RiseSetSource } from './RiseSetTimes';

const TOKYO = 'Asia/Tokyo';

// 2027-01-10（日本時間）の東京の例：日の出 6:51、日の入り 16:52。
// 月は日の始まりに地平線の上にあり、10:00 に沈み、この日は昇らない（出のない日）
const day: RiseSetSource = {
  timeZone: TOKYO,
  sun: { rise: '2027-01-09T21:51:00Z', set: '2027-01-10T07:52:00Z', aboveHorizonAtStart: false },
  moon: { rise: null, set: '2027-01-10T01:00:00Z', aboveHorizonAtStart: true },
};

/** 日本時間の時刻（HH:mm）の UTC の ISO（2027-01-10 の日） */
const jst = (hhmm: string): string => new Date(`2027-01-10T${hhmm}:00+09:00`).toISOString();

describe('aboveHorizonIntervals（地平線の上にある区間。0 時からの分）(7.3)', () => {
  it('出てから入る日は [出, 入り]', () => {
    expect(aboveHorizonIntervals({ rise: jst('06:51'), set: jst('16:52'), aboveHorizonAtStart: false }, TOKYO)).toEqual([[411, 1012]]);
  });

  it('日の始まりに上にあり、入ってから出る日は [0, 入り] と [出, 24 時] の 2 つ', () => {
    expect(aboveHorizonIntervals({ rise: jst('22:00'), set: jst('10:00'), aboveHorizonAtStart: true }, TOKYO)).toEqual([
      [0, 600],
      [1320, 1440],
    ]);
  });

  it('日の始まりに上にあり、入って出ない日（出のない日）は [0, 入り]', () => {
    expect(aboveHorizonIntervals({ rise: null, set: jst('10:00'), aboveHorizonAtStart: true }, TOKYO)).toEqual([[0, 600]]);
  });

  it('出て入らない日は [出, 24 時]', () => {
    expect(aboveHorizonIntervals({ rise: jst('13:05'), set: null, aboveHorizonAtStart: false }, TOKYO)).toEqual([[785, 1440]]);
  });

  it('出も入りもなく、日の始まりに上にある日（一日中上にある）は [0, 24 時]', () => {
    expect(aboveHorizonIntervals({ rise: null, set: null, aboveHorizonAtStart: true }, TOKYO)).toEqual([[0, 1440]]);
  });

  it('出も入りもなく、日の始まりに下にある日（一日中下にある）は区間なし', () => {
    expect(aboveHorizonIntervals({ rise: null, set: null, aboveHorizonAtStart: false }, TOKYO)).toEqual([]);
  });

  it('0 時ちょうどに入る日は長さ 0 の区間を出さない', () => {
    expect(aboveHorizonIntervals({ rise: jst('12:00'), set: jst('00:00'), aboveHorizonAtStart: true }, TOKYO)).toEqual([[720, 1440]]);
  });

  it('分はデータのタイムゾーンの壁時計で数える（ニューヨークの 6:30 は 390 分）', () => {
    const rise = new Date('2027-01-10T06:30:00-05:00').toISOString();
    const set = new Date('2027-01-10T18:00:00-05:00').toISOString();
    expect(aboveHorizonIntervals({ rise, set, aboveHorizonAtStart: false }, 'America/New_York')).toEqual([[390, 1080]]);
  });
});

describe('RiseSetChart (7.3, 9.4)', () => {
  it('role="img" で、4 つの時刻を文字で並べた読み上げの文を持つ (7.3)', () => {
    renderWithI18n(<RiseSetChart riseSet={day} />);
    const time = (at: string): string => formatDate(at, 'time', { locale: 'ja' });
    const items = [
      `日の出 ${time(day.sun.rise as string)}`,
      `日の入り ${time(day.sun.set as string)}`,
      '月の出 なし（この日は起こりません）',
      `月の入り ${time(day.moon.set as string)}`,
    ].join('、');
    const img = screen.getByRole('img');
    expect(img.getAttribute('aria-label')).toBe(`太陽と月が地平線の上にある時間を、0 時から 24 時までの帯で示した図。${items}`);
    expect(img.getAttribute('aria-label')).toContain('日の出 06:51');
  });

  it('時刻は分まで（秒を出さない）(9.4)', () => {
    renderWithI18n(<RiseSetChart riseSet={day} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).not.toMatch(/\d+:\d{2}:\d{2}/u);
  });

  it('太陽と月の行を文字の名前で分け、地平線の上にある区間を帯で描く（月は日の始まりから入りまで）', () => {
    const { container } = renderWithI18n(<RiseSetChart riseSet={day} />);
    const labels = [...container.querySelectorAll('[data-chart-label]')].map((node) => node.textContent);
    expect(labels).toEqual(['太陽', '月']);
    const spans = [...container.querySelectorAll('[data-body]')].map((node) => [
      node.getAttribute('data-body'),
      node.getAttribute('data-from'),
      node.getAttribute('data-to'),
    ]);
    expect(spans).toEqual([
      ['sun', '411', '1012'],
      ['moon', '0', '600'],
    ]);
  });

  it('0、6、12、18、24 時の目盛りの文字を出す', () => {
    const { container } = renderWithI18n(<RiseSetChart riseSet={day} />);
    const hours = [...container.querySelectorAll('[data-hour]')].map((node) => node.textContent);
    expect(hours).toEqual(['0', '6', '12', '18', '24']);
  });

  it('一日中下にある天体は帯を描かない', () => {
    const { container } = renderWithI18n(
      <RiseSetChart riseSet={{ ...day, moon: { rise: null, set: null, aboveHorizonAtStart: false } }} />,
    );
    expect(container.querySelectorAll('[data-body="moon"]')).toHaveLength(0);
  });

  it('英語の読み上げの文と名前', () => {
    const { container } = renderWithI18n(<RiseSetChart riseSet={day} />, { locale: 'en' });
    const label = screen.getByRole('img').getAttribute('aria-label') ?? '';
    expect(label.startsWith('Chart of when the Sun and the Moon are above the horizon, from 0:00 to 24:00. ')).toBe(true);
    expect(label).toContain('Moonrise None (does not occur on this day)');
    expect([...container.querySelectorAll('[data-chart-label]')].map((node) => node.textContent)).toEqual(['Sun', 'Moon']);
  });
});
