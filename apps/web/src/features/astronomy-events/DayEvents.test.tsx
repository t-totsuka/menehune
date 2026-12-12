import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { DayEvents } from './DayEvents';
import type { EventItemSource } from './EventItem';

const events: readonly EventItemSource[] = [
  { id: 'full-moon:moon:2027-02-20T23:24:00Z', kind: 'moon-phase', type: 'full-moon', at: '2027-02-20T23:24:00Z', date: '2027-02-21', bodies: ['moon'] },
  { id: 'station-retrograde:mars:2027-02-21T05:00:00Z', kind: 'planet-station', type: 'station-retrograde', at: '2027-02-21T05:00:00Z', date: '2027-02-21', bodies: ['mars'] },
];

describe('DayEvents (7.5, 7.6)', () => {
  it('その日の現象を与えられた順に一覧にし、日数と過去の印を出さない (7.5)', () => {
    renderWithI18n(<DayEvents events={events} />);
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0] as HTMLElement).getByText('満月')).toBeTruthy();
    expect(within(items[1] as HTMLElement).getByText('留')).toBeTruthy();
    expect(items[1]?.querySelector('svg')?.getAttribute('data-icon')).toBe('planet-station');
    for (const item of items) {
      expect(item.hasAttribute('data-past')).toBe(false);
      expect(item.textContent).not.toMatch(/過去|日後|今日/u);
    }
  });

  it('0 件なら何も描かない (7.6)', () => {
    const { container } = renderWithI18n(<DayEvents events={[]} />);
    expect(container.innerHTML).toBe('');
  });
});
