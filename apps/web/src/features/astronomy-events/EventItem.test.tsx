import { formatDate, type Locale } from '@menehune/i18n';
import { screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { EventItem, type EventItemSource } from './EventItem';

const opposition: EventItemSource = {
  id: 'opposition:jupiter:2027-02-11T03:25:00Z',
  kind: 'planet-opposition',
  type: 'opposition',
  at: '2027-02-11T03:25:00Z',
  date: '2027-02-11',
  bodies: ['jupiter'],
};

// UTC では 11 日、日本時間では 12 日の現象（日数は日本時間の日付で数える）
const approach: EventItemSource = {
  id: 'close-approach:moon-mars:2027-02-11T20:10:00Z',
  kind: 'close-approach',
  type: 'close-approach',
  at: '2027-02-11T20:10:00Z',
  date: '2027-02-12',
  bodies: ['moon', 'mars'],
};

/** EventItem は li を返すので ol の中に描く */
function renderItem(ui: ReactElement, locale: Locale = 'ja'): HTMLElement {
  renderWithI18n(<ol>{ui}</ol>, { locale });
  return screen.getByRole('listitem');
}

const follows = (a: Node, b: Node): boolean => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe('EventItem (6.2, 6.5, 6.6)', () => {
  it('日時（分まで、time の datetime）、種類の名前、現象の名前を出す (6.2)', () => {
    const item = renderItem(<EventItem event={opposition} today="2027-02-01" />);
    const time = item.querySelector('time');
    expect(time?.getAttribute('datetime')).toBe(opposition.at);
    expect(time?.textContent).toBe(formatDate(opposition.at, 'datetime', { locale: 'ja' }));
    expect(within(item).getByText('衝')).toBeTruthy();
    expect(within(item).getByText('木星が衝')).toBeTruthy();
    expect(item.getAttribute('data-kind')).toBe('planet-opposition');
    expect(item.getAttribute('data-tone')).toBe('planet');
  });

  it('種類のアイコンは種類の名前の前に置く装飾で、読み上げない', () => {
    const item = renderItem(<EventItem event={opposition} today="2027-02-01" />);
    const icon = item.querySelector('svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.getAttribute('data-icon')).toBe('planet-opposition');
    expect(icon?.parentElement?.textContent).toBe('衝');
  });

  it('現象の名前は eventTitle で天体の名前を順に差し込み、月を含む行は moon の区分 (6.2)', () => {
    const item = renderItem(<EventItem event={approach} today="2027-02-01" />);
    expect(within(item).getByText('月と火星が接近')).toBeTruthy();
    expect(within(item).getByText('接近')).toBeTruthy();
    expect(item.getAttribute('data-tone')).toBe('moon');
  });

  it('今日以降は日時の後ろに日数を出し、過去の印を付けない (6.6)', () => {
    const item = renderItem(<EventItem event={opposition} today="2027-02-06" />);
    const days = within(item).getByText('5日後');
    expect(follows(item.querySelector('time') as Node, days)).toBe(true);
    expect(within(item).queryByText('過去')).toBeNull();
    expect(item.hasAttribute('data-past')).toBe(false);
  });

  it('日数は日本時間の日付で数える：同じ日は「今日」（時刻を見ない）(6.6)', () => {
    const item = renderItem(<EventItem event={approach} today="2027-02-12" />);
    expect(within(item).getByText('今日')).toBeTruthy();
    expect(item.hasAttribute('data-past')).toBe(false);
  });

  it('翌日は「1日後」(6.6)', () => {
    const item = renderItem(<EventItem event={approach} today="2027-02-11" />);
    expect(within(item).getByText('1日後')).toBeTruthy();
  });

  it('今日より前は日時の前に文字の「過去」の印を付け、日数を出さない (6.5)', () => {
    const item = renderItem(<EventItem event={opposition} today="2027-02-12" />);
    const past = within(item).getByText('過去');
    expect(follows(past, item.querySelector('time') as Node)).toBe(true);
    expect(item.hasAttribute('data-past')).toBe(true);
    expect(item.textContent).not.toMatch(/日後|今日/u);
  });

  it('英語では Past と in n days、現象の名前も英語 (6.9)', () => {
    const past = renderItem(<EventItem event={opposition} today="2027-02-12" />, 'en');
    expect(within(past).getByText('Past')).toBeTruthy();
    expect(within(past).getByText('Jupiter at Opposition')).toBeTruthy();
    expect(within(past).getByText('Opposition')).toBeTruthy();
  });

  it('英語の日数', () => {
    const item = renderItem(<EventItem event={opposition} today="2027-02-08" />, 'en');
    expect(within(item).getByText('in 3 days')).toBeTruthy();
  });

  it('today を渡さないと、過去の印も日数も出さない（その日の天文現象の形）(7.5)', () => {
    const item = renderItem(<EventItem event={opposition} />);
    expect(item.hasAttribute('data-past')).toBe(false);
    expect(item.textContent).not.toMatch(/過去|日後|今日/u);
    expect(within(item).getByText('木星が衝')).toBeTruthy();
  });
});
