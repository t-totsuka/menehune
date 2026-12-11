import { describe, expect, it } from 'vitest';
import { currentNavItem, navItems } from './nav-items';

describe('navItems', () => {
  it('モック集と同じ順で、カレンダー、天文現象、星図、自分の投稿 (7.1)', () => {
    expect(navItems({ isAdmin: false }).map((item) => [item.id, item.href, item.labelKey])).toEqual([
      ['calendar', '/calendar', 'nav.calendar'],
      ['astro-events', '/astro-events', 'nav.astro-events'],
      ['star-chart', '/star-chart', 'nav.star-chart'],
      ['my-posts', '/my-posts', 'nav.my-posts'],
    ]);
  });

  it('管理者なら最後に管理を足す (7.6)', () => {
    expect(navItems({ isAdmin: true }).map((item) => item.id)).toEqual(['calendar', 'astro-events', 'star-chart', 'my-posts', 'admin']);
  });
});

describe('currentNavItem', () => {
  it.each([
    ['/calendar', 'calendar'],
    ['/calendar/2026-12', 'calendar'],
    ['/astro-events', 'astro-events'],
    ['/star-chart/', 'star-chart'],
    ['/my-posts', 'my-posts'],
    ['/admin/reports', 'admin'],
  ])('%s は %s (7.2)', (pathname, id) => {
    expect(currentNavItem(pathname)).toBe(id);
  });

  it.each(['/', '/calendars', '/attribution', '/settings', ''])('%j はメニューの項目にあたらない', (pathname) => {
    expect(currentNavItem(pathname)).toBeUndefined();
  });
});
