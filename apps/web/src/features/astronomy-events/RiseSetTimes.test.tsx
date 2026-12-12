import { formatDate } from '@menehune/i18n';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { RiseSetTimes, type RiseSetSource } from './RiseSetTimes';

// 月の出のない日（2027-01-10、東京の例）
const day: RiseSetSource = {
  timeZone: 'Asia/Tokyo',
  sun: { rise: '2027-01-09T21:51:00Z', set: '2027-01-10T07:52:00Z', aboveHorizonAtStart: false },
  moon: { rise: null, set: '2027-01-10T01:00:00Z', aboveHorizonAtStart: true },
};

function rows(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('dl > div')];
}

describe('RiseSetTimes (7.2, 7.3, 9.4)', () => {
  it('日の出、日の入り、月の出、月の入りの 4 行を dl で出し、起こらない行は「なし（この日は起こりません）」(7.2)', () => {
    const { container } = renderWithI18n(<RiseSetTimes riseSet={day} />);
    const list = rows(container);
    expect(list.map((row) => row.querySelector('dt')?.textContent)).toEqual(['日の出', '日の入り', '月の出', '月の入り']);
    expect(list.map((row) => row.getAttribute('data-item'))).toEqual(['sunrise', 'sunset', 'moonrise', 'moonset']);
    expect(list.map((row) => row.getAttribute('data-body'))).toEqual(['sun', 'sun', 'moon', 'moon']);
    const moonrise = list[2] as HTMLElement;
    expect(moonrise.querySelector('dd')?.textContent).toBe('なし（この日は起こりません）');
    expect(moonrise.hasAttribute('data-none')).toBe(true);
    expect(moonrise.querySelector('time')).toBeNull();
    expect(list.filter((row) => row.hasAttribute('data-none'))).toHaveLength(1);
  });

  it('起こる行は time の datetime と、日本時間の分までの時刻 (7.2, 9.4)', () => {
    const { container } = renderWithI18n(<RiseSetTimes riseSet={day} />);
    const sunrise = rows(container)[0]?.querySelector('time');
    expect(sunrise?.getAttribute('datetime')).toBe(day.sun.rise);
    expect(sunrise?.textContent).toBe('06:51');
    expect(sunrise?.textContent).toBe(formatDate(day.sun.rise as string, 'time', { locale: 'ja' }));
    expect(rows(container)[3]?.querySelector('time')?.textContent).toBe('10:00');
  });

  it('4 つとも起こらない日も 4 行すべてを出す (7.2)', () => {
    const none = { rise: null, set: null, aboveHorizonAtStart: true } as const;
    const { container } = renderWithI18n(<RiseSetTimes riseSet={{ timeZone: 'Asia/Tokyo', sun: none, moon: none }} />);
    const list = rows(container);
    expect(list).toHaveLength(4);
    expect(list.every((row) => row.querySelector('dd')?.textContent === 'なし（この日は起こりません）')).toBe(true);
  });

  it('日本時間以外のタイムゾーンは、共通の書式どおりタイムゾーンを添える', () => {
    const riseSet: RiseSetSource = {
      timeZone: 'America/New_York',
      sun: { rise: '2027-01-10T12:20:00Z', set: '2027-01-10T21:50:00Z', aboveHorizonAtStart: false },
      moon: { rise: null, set: null, aboveHorizonAtStart: false },
    };
    const { container } = renderWithI18n(<RiseSetTimes riseSet={riseSet} />);
    const text = rows(container)[0]?.querySelector('time')?.textContent;
    expect(text).toBe(formatDate('2027-01-10T12:20:00Z', 'time', { locale: 'ja', timeZone: 'America/New_York' }));
    expect(text).toBe('07:20 (GMT-5)');
  });

  it('英語の行の名前と「なし」', () => {
    const { container } = renderWithI18n(<RiseSetTimes riseSet={day} />, { locale: 'en' });
    const list = rows(container);
    expect(list.map((row) => row.querySelector('dt')?.textContent)).toEqual(['Sunrise', 'Sunset', 'Moonrise', 'Moonset']);
    expect(list[2]?.querySelector('dd')?.textContent).toBe('None (does not occur on this day)');
  });

  it('図の指定がないときは図を出さない', () => {
    renderWithI18n(<RiseSetTimes riseSet={day} />);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('図の指定があるときは、時刻の行の前に 0〜24 時の図を出す (7.3)', () => {
    const { container } = renderWithI18n(<RiseSetTimes riseSet={day} chart />);
    const img = screen.getByRole('img');
    const list = container.querySelector('dl') as HTMLElement;
    expect(img.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rows(container)).toHaveLength(4);
  });
});
